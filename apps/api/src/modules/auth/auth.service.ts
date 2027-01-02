import { AccountStatus, Prisma, UserRole, type PrismaClient } from "@prisma/client";
import { env } from "../../config/env";
import { type AccountDeletionNotificationDelivery, UnconfiguredAccountDeletionNotificationDelivery } from "./account-deletion-notification.delivery";
import { hashPassword, verifyPassword } from "./password.service";
import { type PasswordResetDelivery, UnconfiguredPasswordResetDelivery } from "./password-reset.delivery";
import { createSessionToken, hashToken } from "./session-token.service";

type RegistrationInput = {
  fullName: string;
  username: string;
  email: string;
  password: string;
};

export type AuthenticatedSession = {
  sessionId: string;
  userId: string;
  username: string;
  role: UserRole;
  expiresAt: Date;
};

export type ActiveSession = {
  id: string;
  createdAt: Date;
  lastSeenAt: Date;
  expiresAt: Date;
  userAgent: string | null;
  current: boolean;
};

export type SessionRevocationEvent =
  | { kind: "session"; sessionId: string }
  | { kind: "user"; userId: string };

type SessionRevocationListener = (event: SessionRevocationEvent) => void;

export class DuplicateIdentityError extends Error {}
export class InvalidCurrentPasswordError extends Error {}
export class InvalidPasswordResetTokenError extends Error {}
export class UsernameReservedError extends Error {}
export class AccountNotActiveError extends Error {}
export class PasswordResetInvalidationError extends Error {
  constructor() {
    super("Password reset token invalidation could not be confirmed");
  }
}

const PASSWORD_RESET_INVALIDATION_ATTEMPTS = 3;
export const ACCOUNT_DELETION_WAIT_DAYS = 14;
export const USERNAME_RESERVATION_DAYS = 90;

let dummyPasswordHash: Promise<string> | undefined;

function getDummyPasswordHash() {
  dummyPasswordHash ??= hashPassword("SecureChat invalid credential timing sentinel");
  return dummyPasswordHash;
}

export function normalizeIdentifier(value: string): string {
  return value.normalize("NFKC").trim().toLowerCase();
}

function prismaBytes(value: Buffer): Uint8Array<ArrayBuffer> {
  const copy = new Uint8Array(new ArrayBuffer(value.byteLength));
  copy.set(value);
  return copy;
}

export class AuthService {
  private readonly sessionRevocationListeners = new Set<SessionRevocationListener>();

  constructor(
    private readonly db: PrismaClient,
    private readonly passwordResetDelivery: PasswordResetDelivery = new UnconfiguredPasswordResetDelivery(),
    private readonly accountDeletionNotificationDelivery: AccountDeletionNotificationDelivery = new UnconfiguredAccountDeletionNotificationDelivery(),
  ) {}

  onSessionRevoked(listener: SessionRevocationListener): () => void {
    this.sessionRevocationListeners.add(listener);
    return () => this.sessionRevocationListeners.delete(listener);
  }

  private notifySessionRevoked(event: SessionRevocationEvent) {
    for (const listener of this.sessionRevocationListeners) listener(event);
  }

  disconnectUserSessions(userId: string) {
    this.notifySessionRevoked({ kind: "user", userId });
  }

  disconnectSession(sessionId: string) {
    this.notifySessionRevoked({ kind: "session", sessionId });
  }

  async register(input: RegistrationInput) {
    const usernameNormalized = normalizeIdentifier(input.username);
    const emailNormalized = normalizeIdentifier(input.email);
    const passwordHash = await hashPassword(input.password);

    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        return await this.db.$transaction(async (tx) => {
          const reservation = await tx.usernameReservation.findUnique({ where: { usernameNormalized } });
          if (reservation) {
            if (reservation.expiresAt > new Date()) throw new UsernameReservedError();
            await tx.usernameReservation.delete({ where: { usernameNormalized } });
          }

          return tx.user.create({
            data: {
              fullName: input.fullName.trim(),
              username: input.username.trim(),
              usernameNormalized,
              email: input.email.trim(),
              emailNormalized,
              passwordHash,
              profile: { create: {} },
              privacy: { create: {} },
            },
            select: { id: true, fullName: true, username: true, email: true, createdAt: true },
          });
        }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
      } catch (error) {
        if (error instanceof UsernameReservedError) throw error;
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
          throw new DuplicateIdentityError();
        }
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034" && attempt < 2) continue;
        throw error;
      }
    }

    throw new Error("Unable to register account");
  }

  async authenticate(identifier: string, password: string) {
    const identifierNormalized = normalizeIdentifier(identifier);
    const user = await this.db.user.findFirst({
      where: {
        OR: [
          { emailNormalized: identifierNormalized },
          { usernameNormalized: identifierNormalized },
        ],
      },
    });
    const passwordMatches = user
      ? await verifyPassword(user.passwordHash, password)
      : await verifyPassword(await getDummyPasswordHash(), password);

    if (!user || !passwordMatches || user.accountStatus !== AccountStatus.ACTIVE) return null;
    return user;
  }

  async createSession(userId: string, userAgent?: string): Promise<{ token: string; expiresAt: Date }> {
    const user = await this.db.user.findUnique({ where: { id: userId }, select: { accountStatus: true } });
    if (!user || user.accountStatus !== AccountStatus.ACTIVE) throw new AccountNotActiveError();
    const expiresAt = new Date(Date.now() + env.SESSION_TTL_HOURS * 60 * 60 * 1000);

    for (let attempt = 0; attempt < 3; attempt += 1) {
      const { token, tokenHash } = createSessionToken();
      try {
        await this.db.session.create({
          data: { userId, tokenHash: prismaBytes(tokenHash), expiresAt, userAgent: userAgent?.slice(0, 512) },
        });
        return { token, expiresAt };
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") continue;
        throw error;
      }
    }

    throw new Error("Unable to create session");
  }

  async validateSession(token: string): Promise<AuthenticatedSession | null> {
    const session = await this.db.session.findUnique({
      where: { tokenHash: prismaBytes(hashToken(token)) },
      include: { user: { select: { id: true, username: true, role: true, accountStatus: true } } },
    });

    if (!session || session.revokedAt || session.expiresAt <= new Date() || session.user.accountStatus !== AccountStatus.ACTIVE) return null;

    return this.toAuthenticatedSession(session);
  }

  async validateSessionById(sessionId: string): Promise<AuthenticatedSession | null> {
    const session = await this.db.session.findUnique({
      where: { id: sessionId },
      include: { user: { select: { id: true, username: true, role: true, accountStatus: true } } },
    });
    if (!session || session.revokedAt || session.expiresAt <= new Date() || session.user.accountStatus !== AccountStatus.ACTIVE) return null;

    return this.toAuthenticatedSession(session);
  }

  private async toAuthenticatedSession(session: {
    id: string;
    userId: string;
    expiresAt: Date;
    lastSeenAt: Date;
    user: { id: string; username: string; role?: UserRole };
  }): Promise<AuthenticatedSession> {
    if (session.lastSeenAt.getTime() < Date.now() - 5 * 60 * 1000) {
      await this.db.session.update({ where: { id: session.id }, data: { lastSeenAt: new Date() } });
    }

    return {
      sessionId: session.id,
      userId: session.user.id,
      username: session.user.username,
      role: session.user.role ?? UserRole.USER,
      expiresAt: session.expiresAt,
    };
  }

  async revokeSession(token: string) {
    const session = await this.db.session.findUnique({
      where: { tokenHash: prismaBytes(hashToken(token)) },
      select: { id: true },
    });
    if (!session) return false;
    const result = await this.db.session.updateMany({
      where: { id: session.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (result.count > 0) this.notifySessionRevoked({ kind: "session", sessionId: session.id });
    return result.count === 1;
  }

  async listActiveSessions(userId: string, currentSessionId: string): Promise<ActiveSession[]> {
    const sessions = await this.db.session.findMany({
      where: { userId, revokedAt: null, expiresAt: { gt: new Date() } },
      select: { id: true, createdAt: true, lastSeenAt: true, expiresAt: true, userAgent: true },
      orderBy: { createdAt: "desc" },
    });
    return sessions.map((session) => ({ ...session, current: session.id === currentSessionId }));
  }

  async revokeUserSession(userId: string, sessionId: string): Promise<boolean> {
    const result = await this.db.session.updateMany({
      where: { id: sessionId, userId, revokedAt: null, expiresAt: { gt: new Date() } },
      data: { revokedAt: new Date() },
    });
    if (result.count === 1) this.notifySessionRevoked({ kind: "session", sessionId });
    return result.count === 1;
  }

  async changePassword(userId: string, currentPassword: string, newPassword: string): Promise<void> {
    const user = await this.db.user.findUnique({ where: { id: userId }, select: { passwordHash: true, accountStatus: true } });
    if (!user || user.accountStatus !== AccountStatus.ACTIVE || !(await verifyPassword(user.passwordHash, currentPassword))) {
      throw new InvalidCurrentPasswordError();
    }

    const passwordHash = await hashPassword(newPassword);
    const now = new Date();
    const updated = await this.db.$transaction(async (tx) => {
      const passwordUpdate = await tx.user.updateMany({
        where: { id: userId, passwordHash: user.passwordHash, accountStatus: AccountStatus.ACTIVE },
        data: { passwordHash },
      });
      if (passwordUpdate.count !== 1) return false;

      await tx.session.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: now } });
      return true;
    });

    if (!updated) throw new InvalidCurrentPasswordError();
    this.notifySessionRevoked({ kind: "user", userId });
  }

  async requestPasswordReset(email: string): Promise<void> {
    const user = await this.db.user.findUnique({
      where: { emailNormalized: normalizeIdentifier(email) },
      select: { id: true, email: true, accountStatus: true },
    });
    if (!user || user.accountStatus !== AccountStatus.ACTIVE) return;

    for (let attempt = 0; attempt < 3; attempt += 1) {
      const { token, tokenHash } = createSessionToken();
      const now = new Date();
      const expiresAt = new Date(now.getTime() + env.PASSWORD_RESET_TTL_MINUTES * 60 * 1000);

      try {
        const reset = await this.db.$transaction(async (tx) => {
          await tx.passwordResetToken.updateMany({
            where: { userId: user.id, consumedAt: null },
            data: { consumedAt: now },
          });
          return tx.passwordResetToken.create({
            data: { userId: user.id, tokenHash: prismaBytes(tokenHash), expiresAt },
            select: { id: true },
          });
        }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

        try {
          await this.passwordResetDelivery.deliver({ email: user.email, token, expiresAt });
        } catch (error) {
          console.error("Password-reset email delivery failed:", {
            name: error instanceof Error ? error.name : "UnknownError",
            code: error && typeof error === "object" && "code" in error
              ? String(error.code)
              : undefined,
          });
          // A token without a delivered secret must never remain usable.
          await this.consumeUndeliveredPasswordResetToken(reset.id);
        }
        return;
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034" && attempt < 2) continue;
        throw error;
      }
    }
  }

  async requestAccountDeletion(userId: string, currentPassword: string): Promise<boolean> {
    const user = await this.db.user.findUnique({
      where: { id: userId },
      select: { passwordHash: true, accountStatus: true, email: true },
    });
    if (!user || user.accountStatus !== AccountStatus.ACTIVE || !(await verifyPassword(user.passwordHash, currentPassword))) {
      throw new InvalidCurrentPasswordError();
    }

    const requestedAt = new Date();
    const deletionDueAt = new Date(requestedAt.getTime() + ACCOUNT_DELETION_WAIT_DAYS * 24 * 60 * 60 * 1000);
    const requested = await this.db.$transaction(async (tx) => {
      const account = await tx.user.updateMany({
        where: { id: userId, accountStatus: AccountStatus.ACTIVE, passwordHash: user.passwordHash },
        data: { accountStatus: AccountStatus.PENDING_DELETION, deletionRequestedAt: requestedAt, deletionDueAt, deletionFinalizationStartedAt: null, deletionFinalizationClaimId: null },
      });
      if (account.count !== 1) return false;

      await tx.session.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: requestedAt } });
      await tx.passwordResetToken.updateMany({ where: { userId, consumedAt: null }, data: { consumedAt: requestedAt } });
      return true;
    });
    if (requested) {
      this.notifySessionRevoked({ kind: "user", userId });
      await this.deliverAccountDeletionNotification(() =>
        this.accountDeletionNotificationDelivery.deliverDeletionRequested({ email: user.email, deletionDueAt }),
      );
    }
    return requested;
  }

  async cancelAccountDeletion(email: string, password: string): Promise<boolean> {
    const user = await this.db.user.findUnique({
      where: { emailNormalized: normalizeIdentifier(email) },
      select: { id: true, email: true, passwordHash: true, accountStatus: true, deletionDueAt: true },
    });
    const passwordMatches = user
      ? await verifyPassword(user.passwordHash, password)
      : await verifyPassword(await getDummyPasswordHash(), password);
    if (!user || !passwordMatches || user.accountStatus !== AccountStatus.PENDING_DELETION || !user.deletionDueAt || user.deletionDueAt <= new Date()) {
      return false;
    }

    const reactivated = await this.db.user.updateMany({
      where: {
        id: user.id,
        accountStatus: AccountStatus.PENDING_DELETION,
        deletionDueAt: { gt: new Date() },
      },
      data: { accountStatus: AccountStatus.ACTIVE, deletionRequestedAt: null, deletionDueAt: null, deletionFinalizationStartedAt: null, deletionFinalizationClaimId: null },
    });
    if (reactivated.count === 1) {
      await this.deliverAccountDeletionNotification(() => this.accountDeletionNotificationDelivery.deliverDeletionCancelled({ email: user.email }));
      return true;
    }
    return false;
  }

  private async deliverAccountDeletionNotification(deliver: () => Promise<void>): Promise<void> {
    try {
      await deliver();
    } catch {
      // State changes are already committed. Do not disclose account details
      // or claim delivery succeeded when the mail provider rejects a message.
      console.error("SECURITY: account deletion notification delivery failed");
    }
  }

  private async consumeUndeliveredPasswordResetToken(resetId: string): Promise<void> {
    for (let attempt = 0; attempt < PASSWORD_RESET_INVALIDATION_ATTEMPTS; attempt += 1) {
      try {
        const invalidated = await this.db.passwordResetToken.updateMany({
          where: { id: resetId, consumedAt: null },
          data: { consumedAt: new Date() },
        });
        if (invalidated.count === 1) return;
        console.error("Password-reset token invalidation matched no rows:", {
          attempt: attempt + 1,
          count: invalidated.count,
        });
      } catch (error) {
        console.error("Password-reset token invalidation attempt failed:", {
          attempt: attempt + 1,
          name: error instanceof Error ? error.name : "UnknownError",
          code: error && typeof error === "object" && "code" in error
            ? String(error.code)
            : undefined,
        });
      }
    }

    throw new PasswordResetInvalidationError();
  }

  async confirmPasswordReset(token: string, newPassword: string): Promise<void> {
    const passwordHash = await hashPassword(newPassword);
    const now = new Date();
    const resetUserId = await this.db.$transaction(async (tx) => {
      const record = await tx.passwordResetToken.findFirst({
        where: {
          tokenHash: prismaBytes(hashToken(token)),
          consumedAt: null,
          expiresAt: { gt: now },
          user: { is: { accountStatus: AccountStatus.ACTIVE } },
        },
        select: { id: true, userId: true },
      });
      if (!record) return null;

      const consumed = await tx.passwordResetToken.updateMany({
        where: { id: record.id, consumedAt: null, expiresAt: { gt: now } },
        data: { consumedAt: now },
      });
      if (consumed.count !== 1) return null;

      await tx.user.update({ where: { id: record.userId }, data: { passwordHash } });
      await tx.session.updateMany({ where: { userId: record.userId, revokedAt: null }, data: { revokedAt: now } });
      return record.userId;
    });

    if (!resetUserId) throw new InvalidPasswordResetTokenError();
    this.notifySessionRevoked({ kind: "user", userId: resetUserId });
  }
}
