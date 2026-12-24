import { Prisma, type PrismaClient } from "@prisma/client";
import { env } from "../../config/env";
import { hashPassword, verifyPassword } from "./password.service";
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

export class DuplicateIdentityError extends Error {}
export class InvalidCurrentPasswordError extends Error {}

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
  constructor(private readonly db: PrismaClient) {}

  async register(input: RegistrationInput) {
    const usernameNormalized = normalizeIdentifier(input.username);
    const emailNormalized = normalizeIdentifier(input.email);
    const passwordHash = await hashPassword(input.password);

    try {
      return await this.db.user.create({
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
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new DuplicateIdentityError();
      }
      throw error;
    }
  }

  async authenticate(email: string, password: string) {
    const user = await this.db.user.findUnique({ where: { emailNormalized: normalizeIdentifier(email) } });
    const passwordMatches = user
      ? await verifyPassword(user.passwordHash, password)
      : await verifyPassword(await getDummyPasswordHash(), password);

    if (!user || !passwordMatches) return null;
    return user;
  }

  async createSession(userId: string, userAgent?: string): Promise<{ token: string; expiresAt: Date }> {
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
      include: { user: { select: { id: true, username: true } } },
    });

    if (!session || session.revokedAt || session.expiresAt <= new Date()) return null;

    if (session.lastSeenAt.getTime() < Date.now() - 5 * 60 * 1000) {
      await this.db.session.update({ where: { id: session.id }, data: { lastSeenAt: new Date() } });
    }

    return {
      sessionId: session.id,
      userId: session.user.id,
      username: session.user.username,
      expiresAt: session.expiresAt,
    };
  }

  async revokeSession(token: string) {
    const result = await this.db.session.updateMany({
      where: { tokenHash: prismaBytes(hashToken(token)), revokedAt: null },
      data: { revokedAt: new Date() },
    });
    return result.count > 0;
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
    return result.count === 1;
  }

  async changePassword(userId: string, currentPassword: string, newPassword: string): Promise<void> {
    const user = await this.db.user.findUnique({ where: { id: userId }, select: { passwordHash: true } });
    if (!user || !(await verifyPassword(user.passwordHash, currentPassword))) {
      throw new InvalidCurrentPasswordError();
    }

    const passwordHash = await hashPassword(newPassword);
    const now = new Date();
    const updated = await this.db.$transaction(async (tx) => {
      const passwordUpdate = await tx.user.updateMany({
        where: { id: userId, passwordHash: user.passwordHash },
        data: { passwordHash },
      });
      if (passwordUpdate.count !== 1) return false;

      await tx.session.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: now } });
      return true;
    });

    if (!updated) throw new InvalidCurrentPasswordError();
  }
}
