import type { PrismaClient } from "@prisma/client";
import { once } from "node:events";
import express, { type Express, type Router } from "express";
import nodemailer from "nodemailer";
import { afterAll, describe, expect, test, vi } from "vitest";
import { createApp } from "../src/app";
import { AccountNotActiveError, DuplicateIdentityError, InvalidCurrentPasswordError, InvalidPasswordResetTokenError, PasswordResetInvalidationError, UsernameReservedError, AuthService } from "../src/modules/auth/auth.service";
import { hashPassword, verifyPassword } from "../src/modules/auth/password.service";
import { createSessionToken, hashToken } from "../src/modules/auth/session-token.service";
import { buildPasswordResetUrl, createGmailSmtpTransport, GmailPasswordResetDelivery } from "../src/modules/auth/gmail-password-reset.delivery";
import { env, parseEnv } from "../src/config/env";
import { loginSchema, passwordChangeSchema, passwordResetConfirmSchema, registerSchema } from "../src/modules/auth/auth.schema";
import { privacyRouter } from "../src/modules/privacy/privacy.routes";
import { avatarRouter } from "../src/modules/users/avatar.routes";
import { searchRouter } from "../src/modules/users/search.routes";
import { usersRouter } from "../src/modules/users/users.routes";

type Stub = {
  register: ReturnType<typeof vi.fn>;
  authenticate: ReturnType<typeof vi.fn>;
  createSession: ReturnType<typeof vi.fn>;
  validateSession: ReturnType<typeof vi.fn>;
  revokeSession: ReturnType<typeof vi.fn>;
  listActiveSessions: ReturnType<typeof vi.fn>;
  revokeUserSession: ReturnType<typeof vi.fn>;
  changePassword: ReturnType<typeof vi.fn>;
  requestPasswordReset: ReturnType<typeof vi.fn>;
  confirmPasswordReset: ReturnType<typeof vi.fn>;
  requestAccountDeletion: ReturnType<typeof vi.fn>;
  cancelAccountDeletion: ReturnType<typeof vi.fn>;
};

function authStub(): Stub {
  return {
    register: vi.fn(),
    authenticate: vi.fn(),
    createSession: vi.fn(),
    validateSession: vi.fn(),
    revokeSession: vi.fn(),
    listActiveSessions: vi.fn(),
    revokeUserSession: vi.fn(),
    changePassword: vi.fn(),
    requestPasswordReset: vi.fn(),
    confirmPasswordReset: vi.fn(),
    requestAccountDeletion: vi.fn(),
    cancelAccountDeletion: vi.fn(),
  };
}

async function withServer<T>(app: Express, action: (baseUrl: string) => Promise<T>) {
  const server = app.listen(0);
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Test server did not bind to a TCP port");

  try {
    return await action(`http://127.0.0.1:${address.port}`);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
  }
}

async function withRouter<T>(router: Router, action: (baseUrl: string) => Promise<T>) {
  const app = express();
  app.use(express.json());
  app.use(router);
  return withServer(app, action);
}

function request(baseUrl: string, path: string, init: RequestInit = {}) {
  return fetch(`${baseUrl}${path}`, {
    ...init,
    headers: { Origin: env.APP_ORIGIN, "Content-Type": "application/json", ...init.headers },
  });
}

describe("password and session primitives", () => {
  test("uses Argon2id hashes and never retains a plaintext password", async () => {
    const hash = await hashPassword("correct horse battery staple");
    expect(hash).toMatch(/^\$argon2id\$/);
    expect(hash).not.toContain("correct horse battery staple");
    await expect(verifyPassword(hash, "correct horse battery staple")).resolves.toBe(true);
    await expect(verifyPassword(hash, "wrong password")).resolves.toBe(false);
  });

  test("creates a 32-byte opaque token and deterministic SHA-256 digest", () => {
    const { token, tokenHash } = createSessionToken();
    expect(Buffer.from(token, "base64url")).toHaveLength(32);
    expect(tokenHash).toHaveLength(32);
    expect(hashToken(token).equals(tokenHash)).toBe(true);
  });
});

describe("authentication validation", () => {
  test("accepts email and username login identifiers, including the legacy email payload", () => {
    expect(loginSchema.safeParse({ identifier: "Alice_1", password: "password" }).data).toEqual({ identifier: "Alice_1", password: "password" });
    expect(loginSchema.safeParse({ identifier: "alice@example.com", password: "password" }).data).toEqual({ identifier: "alice@example.com", password: "password" });
    expect(loginSchema.safeParse({ email: "alice@example.com", password: "password" }).data).toEqual({ identifier: "alice@example.com", password: "password" });
    expect(loginSchema.safeParse({ identifier: "not a valid identifier", password: "password" }).success).toBe(false);
  });

  test("enforces an eight-character minimum for registration, password changes, and resets", () => {
    const token = createSessionToken().token;
    const registration = { fullName: "Alice", username: "alice", email: "alice@example.com", acceptedDataCollectionNotice: true };

    expect(registerSchema.safeParse({ ...registration, password: "password" }).success).toBe(true);
    expect(registerSchema.safeParse({ ...registration, password: "seven77" }).success).toBe(false);
    expect(passwordChangeSchema.safeParse({ currentPassword: "old-password", newPassword: "password" }).success).toBe(true);
    expect(passwordChangeSchema.safeParse({ currentPassword: "old-password", newPassword: "seven77" }).success).toBe(false);
    expect(passwordResetConfirmSchema.safeParse({ token, newPassword: "password" }).success).toBe(true);
    expect(passwordResetConfirmSchema.safeParse({ token, newPassword: "seven77" }).success).toBe(false);
  });
});

describe("Gmail password-reset delivery", () => {
  const config = {
    smtpUser: "securechat.sender@gmail.com",
    smtpAppPassword: "a".repeat(16),
    fromAddress: "securechat.sender@gmail.com",
    passwordResetUrl: "https://securechat.example/reset-password?source=email&token=old-token",
  };

  test("builds a reset URL with URL APIs and replaces an existing token parameter", () => {
    const resetUrl = new URL(buildPasswordResetUrl(config.passwordResetUrl, "reset-token_-"));
    expect(resetUrl.origin).toBe("https://securechat.example");
    expect(resetUrl.pathname).toBe("/reset-password");
    expect(resetUrl.searchParams.get("source")).toBe("email");
    expect(resetUrl.searchParams.get("token")).toBe("reset-token_-");
  });

  test("uses Gmail SMTPS and sends only reset-email content to the transport", async () => {
    const sendMail = vi.fn().mockResolvedValue({ messageId: "message-1" });
    const delivery = new GmailPasswordResetDelivery(config, { sendMail } as never);
    const token = "reset-token_-";
    await delivery.deliver({ email: "alice@example.com", token, expiresAt: new Date("2027-01-01T00:00:00.000Z") });

    expect(sendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        from: config.fromAddress,
        to: "alice@example.com",
        subject: "Reset your SecureChat password",
        text: expect.stringContaining("https://securechat.example/reset-password?source=email&token=reset-token_-"),
      }),
    );
    const [sendMailCall] = sendMail.mock.calls;
    expect(sendMailCall).toBeDefined();
    if (!sendMailCall) throw new Error("Expected reset email to be sent");
    const message = sendMailCall[0];
    expect(JSON.stringify(message)).not.toContain(config.smtpAppPassword);
    expect(message).not.toHaveProperty("auth");
  });

  test("configures Gmail SMTP with implicit TLS on port 465", () => {
    const createTransport = vi.spyOn(nodemailer, "createTransport");
    createGmailSmtpTransport(config);
    expect(createTransport).toHaveBeenCalledWith({
      host: "smtp.gmail.com",
      port: 465,
      secure: true,
      auth: { user: config.smtpUser, pass: config.smtpAppPassword },
    });
    createTransport.mockRestore();
  });

  test("propagates SMTP failures so AuthService can consume the issued token", async () => {
    const delivery = new GmailPasswordResetDelivery(config, {
      sendMail: vi.fn().mockRejectedValue(new Error("SMTP unavailable")),
    } as never);
    await expect(delivery.deliver({ email: "alice@example.com", token: "reset-token_-", expiresAt: new Date() })).rejects.toThrow("SMTP unavailable");
  });

  test("sends deletion and cancellation notifications without credentials or authentication secrets", async () => {
    const sendMail = vi.fn().mockResolvedValue({ messageId: "message-1" });
    const delivery = new GmailPasswordResetDelivery(config, { sendMail } as never);
    await delivery.deliverDeletionRequested({ email: "alice@example.com", deletionDueAt: new Date("2027-01-15T00:00:00.000Z") });
    await delivery.deliverDeletionCancelled({ email: "alice@example.com" });

    expect(sendMail).toHaveBeenNthCalledWith(1, expect.objectContaining({
      to: "alice@example.com",
      subject: "Your SecureChat account deletion request",
      text: expect.stringContaining("15 Jan 2027"),
    }));
    expect(sendMail).toHaveBeenNthCalledWith(2, expect.objectContaining({
      to: "alice@example.com",
      subject: "Your SecureChat account deletion was cancelled",
    }));
    expect(JSON.stringify(sendMail.mock.calls)).not.toContain(config.smtpAppPassword);
  });
});

describe("Gmail environment validation", () => {
  const productionEnvironment: NodeJS.ProcessEnv = {
    NODE_ENV: "production",
    PORT: "4000",
    DATABASE_URL: "postgresql://securechat:password@localhost:5432/securechat",
    APP_ORIGIN: "https://securechat.example",
    SESSION_COOKIE_NAME: "securechat_session",
    SESSION_TTL_HOURS: "168",
    PASSWORD_RESET_TTL_MINUTES: "30",
    TRUST_PROXY: "1",
    GMAIL_SMTP_USER: "SecureChat.Sender@Gmail.com",
    GMAIL_SMTP_APP_PASSWORD: "a".repeat(16),
    GMAIL_FROM_ADDRESS: "securechat.sender@gmail.com",
    PASSWORD_RESET_URL: "https://securechat.example/reset-password",
  };

  test("accepts normalized-equal Gmail sender identities", () => {
    expect(parseEnv(productionEnvironment).GMAIL_FROM_ADDRESS).toBe("securechat.sender@gmail.com");
  });

  test("rejects a Gmail sender address that differs from the SMTP user", () => {
    expect(() => parseEnv({ ...productionEnvironment, GMAIL_FROM_ADDRESS: "other-sender@gmail.com" })).toThrow(
      "GMAIL_FROM_ADDRESS must match GMAIL_SMTP_USER",
    );
  });

  test("rejects incomplete Gmail configuration in production", () => {
    expect(() => parseEnv({ ...productionEnvironment, GMAIL_SMTP_APP_PASSWORD: undefined })).toThrow(
      "GMAIL_SMTP_APP_PASSWORD is required when Gmail password-reset delivery is configured",
    );
  });
});

describe("AuthService", () => {
  test("normalizes identities, hashes passwords, and creates profile/privacy defaults", async () => {
    const create = vi.fn(async ({ data }) => ({
      id: "user-1",
      fullName: data.fullName,
      username: data.username,
      email: data.email,
      createdAt: new Date(),
    }));
    const transaction = vi.fn(async (operation) => operation({
      usernameReservation: { findUnique: vi.fn().mockResolvedValue(null), delete: vi.fn() },
      user: { create },
    }));
    const service = new AuthService({ $transaction: transaction } as unknown as PrismaClient);

    await service.register({
      fullName: "  Alice Example  ",
      username: "Alice_1",
      email: " Alice@Example.COM ",
      password: "correct horse battery staple",
    });

    const [createCall] = create.mock.calls;
    expect(createCall).toBeDefined();
    if (!createCall) throw new Error("Expected registration to create a user");
    const data = createCall[0].data;
    expect(data.usernameNormalized).toBe("alice_1");
    expect(data.emailNormalized).toBe("alice@example.com");
    expect(data.passwordHash).toMatch(/^\$argon2id\$/);
    expect(data.passwordHash).not.toContain("correct horse battery staple");
    expect(data.profile).toEqual({ create: {} });
    expect(data.privacy).toEqual({ create: {} });
    expect(transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: "Serializable" });
  });

  test("rejects an unexpired username reservation before creating an account", async () => {
    const create = vi.fn();
    const service = new AuthService({
      $transaction: vi.fn(async (operation) => operation({
        usernameReservation: {
          findUnique: vi.fn().mockResolvedValue({ expiresAt: new Date(Date.now() + 60_000) }),
          delete: vi.fn(),
        },
        user: { create },
      })),
    } as unknown as PrismaClient);

    await expect(service.register({
      fullName: "Alice Example",
      username: "Alice_1",
      email: "alice@example.com",
      password: "correct horse battery staple",
    })).rejects.toBeInstanceOf(UsernameReservedError);
    expect(create).not.toHaveBeenCalled();
  });

  test("rejects revoked and expired sessions and accepts an active session", async () => {
    const token = createSessionToken().token;
    const findUnique = vi.fn();
    const update = vi.fn();
    const service = new AuthService({ session: { findUnique, update } } as unknown as PrismaClient);

    findUnique.mockResolvedValueOnce({
      id: "session-1",
      revokedAt: null,
      expiresAt: new Date(Date.now() + 60_000),
      lastSeenAt: new Date(),
      user: { id: "user-1", username: "alice", accountStatus: "ACTIVE" },
    });
    await expect(service.validateSession(token)).resolves.toMatchObject({ sessionId: "session-1", userId: "user-1" });

    findUnique.mockResolvedValueOnce({ revokedAt: new Date(), expiresAt: new Date(Date.now() + 60_000) });
    await expect(service.validateSession(token)).resolves.toBeNull();

    findUnique.mockResolvedValueOnce({ revokedAt: null, expiresAt: new Date(Date.now() - 1) });
    await expect(service.validateSession(token)).resolves.toBeNull();
  });

  test("authenticates the matching account by email or username without mixing identities", async () => {
    const aliceHash = await hashPassword("alice-password");
    const bobHash = await hashPassword("bob-password");
    const findFirst = vi.fn(({ where }) => {
      const normalized = where.OR[0].emailNormalized;
      if (normalized === "alice@example.com") return { id: "alice", passwordHash: aliceHash, accountStatus: "ACTIVE" };
      if (normalized === "bob_user") return { id: "bob", passwordHash: bobHash, accountStatus: "ACTIVE" };
      return null;
    });
    const service = new AuthService({ user: { findFirst } } as unknown as PrismaClient);

    await expect(service.authenticate(" Alice@Example.com ", "alice-password")).resolves.toMatchObject({ id: "alice" });
    await expect(service.authenticate("Bob_User", "bob-password")).resolves.toMatchObject({ id: "bob" });
    await expect(service.authenticate("alice@example.com", "bob-password")).resolves.toBeNull();
    await expect(service.authenticate("unknown_user", "alice-password")).resolves.toBeNull();
    expect(findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { OR: [{ emailNormalized: "bob_user" }, { usernameNormalized: "bob_user" }] },
    }));
  });

  test("scopes session revocation to the authenticated user", async () => {
    const updateMany = vi.fn().mockResolvedValue({ count: 1 });
    const service = new AuthService({ session: { updateMany } } as unknown as PrismaClient);

    await expect(service.revokeUserSession("user-1", "session-1")).resolves.toBe(true);
    expect(updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: "session-1", userId: "user-1", revokedAt: null }),
      }),
    );
  });

  test("changes the password and revokes all active sessions transactionally", async () => {
    const oldHash = await hashPassword("correct horse battery staple");
    const updateUser = vi.fn().mockResolvedValue({ count: 1 });
    const revokeSessions = vi.fn().mockResolvedValue({ count: 2 });
    const transaction = vi.fn(async (operation) => operation({ user: { updateMany: updateUser }, session: { updateMany: revokeSessions } }));
    const service = new AuthService({
      user: { findUnique: vi.fn().mockResolvedValue({ passwordHash: oldHash, accountStatus: "ACTIVE" }) },
      $transaction: transaction,
    } as unknown as PrismaClient);

    await service.changePassword("user-1", "correct horse battery staple", "new correct horse battery staple");
    expect(updateUser).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ id: "user-1", passwordHash: oldHash, accountStatus: "ACTIVE" }) }));
    expect(revokeSessions).toHaveBeenCalledWith(expect.objectContaining({ where: { userId: "user-1", revokedAt: null } }));
  });

  test("stores only a reset-token hash and passes the raw token only to the delivery adapter", async () => {
    const updateMany = vi.fn().mockResolvedValue({ count: 0 });
    const create = vi.fn().mockResolvedValue({ id: "reset-1" });
    const transaction = vi.fn(async (operation) => operation({ passwordResetToken: { updateMany, create } }));
    const deliver = vi.fn().mockResolvedValue(undefined);
    const service = new AuthService(
      { user: { findUnique: vi.fn().mockResolvedValue({ id: "user-1", email: "alice@example.com", accountStatus: "ACTIVE" }) }, $transaction: transaction } as unknown as PrismaClient,
      { deliver },
    );

    await service.requestPasswordReset("alice@example.com");
    const [deliverCall] = deliver.mock.calls;
    expect(deliverCall).toBeDefined();
    if (!deliverCall) throw new Error("Expected password reset token to be delivered");
    const [createCall] = create.mock.calls;
    expect(createCall).toBeDefined();
    if (!createCall) throw new Error("Expected password reset token to be stored");
    const token = deliverCall[0].token as string;
    const stored = createCall[0].data.tokenHash as Uint8Array;
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(Buffer.from(stored).equals(hashToken(token))).toBe(true);
    expect(JSON.stringify(createCall[0])).not.toContain(token);
    expect(transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: "Serializable" });
  });

  test("does not create or deliver reset tokens for nonexistent accounts", async () => {
    const transaction = vi.fn();
    const deliver = vi.fn();
    const service = new AuthService(
      { user: { findUnique: vi.fn().mockResolvedValue(null) }, $transaction: transaction } as unknown as PrismaClient,
      { deliver },
    );

    await service.requestPasswordReset("nobody@example.com");
    expect(transaction).not.toHaveBeenCalled();
    expect(deliver).not.toHaveBeenCalled();
  });

  test("consumes a reset token when delivery fails", async () => {
    const create = vi.fn().mockResolvedValue({ id: "reset-1" });
    const invalidate = vi.fn().mockResolvedValue({ count: 1 });
    const service = new AuthService(
      {
        user: { findUnique: vi.fn().mockResolvedValue({ id: "user-1", email: "alice@example.com", accountStatus: "ACTIVE" }) },
        $transaction: vi.fn(async (operation) => operation({ passwordResetToken: { updateMany: vi.fn(), create } })),
        passwordResetToken: { updateMany: invalidate },
      } as unknown as PrismaClient,
      { deliver: vi.fn().mockRejectedValue(new Error("delivery unavailable")) },
    );

    await service.requestPasswordReset("alice@example.com");
    expect(invalidate).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "reset-1", consumedAt: null } }));
  });

  test("retries reset-token invalidation after a transient database failure", async () => {
    const invalidate = vi.fn().mockRejectedValueOnce(new Error("database temporarily unavailable")).mockResolvedValueOnce({ count: 1 });
    const service = new AuthService(
      {
        user: { findUnique: vi.fn().mockResolvedValue({ id: "user-1", email: "alice@example.com", accountStatus: "ACTIVE" }) },
        $transaction: vi.fn(async (operation) => operation({ passwordResetToken: { updateMany: vi.fn(), create: vi.fn().mockResolvedValue({ id: "reset-1" }) } })),
        passwordResetToken: { updateMany: invalidate },
      } as unknown as PrismaClient,
      { deliver: vi.fn().mockRejectedValue(new Error("SMTP unavailable")) },
    );

    await expect(service.requestPasswordReset("alice@example.com")).resolves.toBeUndefined();
    expect(invalidate).toHaveBeenCalledTimes(2);
  });

  test("raises a security-critical error if reset-token invalidation cannot be confirmed", async () => {
    const invalidate = vi.fn().mockRejectedValue(new Error("database unavailable"));
    const service = new AuthService(
      {
        user: { findUnique: vi.fn().mockResolvedValue({ id: "user-1", email: "alice@example.com", accountStatus: "ACTIVE" }) },
        $transaction: vi.fn(async (operation) => operation({ passwordResetToken: { updateMany: vi.fn(), create: vi.fn().mockResolvedValue({ id: "reset-1" }) } })),
        passwordResetToken: { updateMany: invalidate },
      } as unknown as PrismaClient,
      { deliver: vi.fn().mockRejectedValue(new Error("SMTP unavailable")) },
    );

    await expect(service.requestPasswordReset("alice@example.com")).rejects.toBeInstanceOf(PasswordResetInvalidationError);
    expect(invalidate).toHaveBeenCalledTimes(3);
  });

  test("deactivates an account, revokes sessions, and consumes reset tokens after password reauthentication", async () => {
    const passwordHash = await hashPassword("correct horse battery staple");
    const updateAccount = vi.fn().mockResolvedValue({ count: 1 });
    const revokeSessions = vi.fn().mockResolvedValue({ count: 2 });
    const consumeResets = vi.fn().mockResolvedValue({ count: 1 });
    const deliverDeletionRequested = vi.fn().mockResolvedValue(undefined);
    const service = new AuthService({
      user: { findUnique: vi.fn().mockResolvedValue({ passwordHash, accountStatus: "ACTIVE", email: "alice@example.com" }) },
      $transaction: vi.fn(async (operation) => operation({
        user: { updateMany: updateAccount },
        session: { updateMany: revokeSessions },
        passwordResetToken: { updateMany: consumeResets },
      })),
    } as unknown as PrismaClient, undefined, {
      deliverDeletionRequested,
      deliverDeletionCancelled: vi.fn(),
    });

    await expect(service.requestAccountDeletion("user-1", "correct horse battery staple")).resolves.toBe(true);
    expect(updateAccount).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: "user-1", accountStatus: "ACTIVE" }),
      data: expect.objectContaining({ accountStatus: "PENDING_DELETION" }),
    }));
    expect(revokeSessions).toHaveBeenCalledWith(expect.objectContaining({ where: { userId: "user-1", revokedAt: null } }));
    expect(consumeResets).toHaveBeenCalledWith(expect.objectContaining({ where: { userId: "user-1", consumedAt: null } }));
    expect(deliverDeletionRequested).toHaveBeenCalledWith(expect.objectContaining({ email: "alice@example.com", deletionDueAt: expect.any(Date) }));
  });

  test("keeps a committed deletion request when its notification delivery fails", async () => {
    const passwordHash = await hashPassword("correct horse battery staple");
    const updateAccount = vi.fn().mockResolvedValue({ count: 1 });
    const securityLog = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const service = new AuthService({
      user: { findUnique: vi.fn().mockResolvedValue({ passwordHash, accountStatus: "ACTIVE", email: "alice@example.com" }) },
      $transaction: vi.fn(async (operation) => operation({
        user: { updateMany: updateAccount },
        session: { updateMany: vi.fn() },
        passwordResetToken: { updateMany: vi.fn() },
      })),
    } as unknown as PrismaClient, undefined, {
      deliverDeletionRequested: vi.fn().mockRejectedValue(new Error("SMTP unavailable")),
      deliverDeletionCancelled: vi.fn(),
    });

    try {
      await expect(service.requestAccountDeletion("user-1", "correct horse battery staple")).resolves.toBe(true);
      expect(updateAccount).toHaveBeenCalledOnce();
      expect(securityLog).toHaveBeenCalledWith("SECURITY: account deletion notification delivery failed");
    } finally {
      securityLog.mockRestore();
    }
  });

  test("rejects pending-deletion accounts across authentication and reset issuance", async () => {
    const passwordHash = await hashPassword("correct horse battery staple");
    const findFirst = vi.fn()
      .mockResolvedValueOnce({ passwordHash, accountStatus: "PENDING_DELETION" })
      .mockResolvedValueOnce({ passwordHash, accountStatus: "PENDING_DELETION" });
    const findUnique = vi.fn()
      .mockResolvedValueOnce({ accountStatus: "PENDING_DELETION" })
      .mockResolvedValueOnce({ id: "user-1", email: "alice@example.com", accountStatus: "PENDING_DELETION" });
    const transaction = vi.fn();
    const deliver = vi.fn();
    const service = new AuthService({ user: { findFirst, findUnique }, $transaction: transaction } as unknown as PrismaClient, { deliver });

    await expect(service.authenticate("alice@example.com", "correct horse battery staple")).resolves.toBeNull();
    await expect(service.authenticate("alice", "correct horse battery staple")).resolves.toBeNull();
    await expect(service.createSession("user-1")).rejects.toBeInstanceOf(AccountNotActiveError);
    await service.requestPasswordReset("alice@example.com");
    expect(transaction).not.toHaveBeenCalled();
    expect(deliver).not.toHaveBeenCalled();
  });

  test("reactivates only an eligible pending account without restoring sessions or reset tokens", async () => {
    const passwordHash = await hashPassword("correct horse battery staple");
    const updateMany = vi.fn().mockResolvedValue({ count: 1 });
    const deliverDeletionCancelled = vi.fn().mockResolvedValue(undefined);
    const service = new AuthService({
      user: {
        findUnique: vi.fn().mockResolvedValue({
          id: "user-1",
          email: "alice@example.com",
          passwordHash,
          accountStatus: "PENDING_DELETION",
          deletionDueAt: new Date(Date.now() + 60_000),
        }),
        updateMany,
      },
    } as unknown as PrismaClient, undefined, {
      deliverDeletionRequested: vi.fn(),
      deliverDeletionCancelled,
    });

    await expect(service.cancelAccountDeletion("alice@example.com", "correct horse battery staple")).resolves.toBe(true);
    expect(updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: "user-1", accountStatus: "PENDING_DELETION" }),
      data: expect.objectContaining({ accountStatus: "ACTIVE", deletionRequestedAt: null, deletionDueAt: null }),
    }));
    expect(deliverDeletionCancelled).toHaveBeenCalledWith({ email: "alice@example.com" });
  });

  test("rejects expired, consumed, and concurrent reset-token confirmation", async () => {
    const token = createSessionToken().token;
    const expiredService = new AuthService({
      $transaction: vi.fn(async (operation) => operation({ passwordResetToken: { findFirst: vi.fn().mockResolvedValue(null) } })),
    } as unknown as PrismaClient);
    await expect(expiredService.confirmPasswordReset(token, "new correct horse battery staple")).rejects.toBeInstanceOf(InvalidPasswordResetTokenError);

    let consumed = false;
    const updatePassword = vi.fn().mockResolvedValue({});
    const revokeSessions = vi.fn().mockResolvedValue({ count: 1 });
    const concurrentService = new AuthService({
      $transaction: vi.fn(async (operation) => operation({
        passwordResetToken: {
          findFirst: vi.fn().mockResolvedValue({ id: "reset-1", userId: "user-1" }),
          updateMany: vi.fn().mockImplementation(async () => {
            if (consumed) return { count: 0 };
            consumed = true;
            return { count: 1 };
          }),
        },
        user: { update: updatePassword },
        session: { updateMany: revokeSessions },
      })),
    } as unknown as PrismaClient);

    const results = await Promise.allSettled([
      concurrentService.confirmPasswordReset(token, "new correct horse battery staple"),
      concurrentService.confirmPasswordReset(token, "new correct horse battery staple"),
    ]);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(results.filter((result) => result.status === "rejected")).toHaveLength(1);
    expect(updatePassword).toHaveBeenCalledTimes(1);
    expect(revokeSessions).toHaveBeenCalledTimes(1);
  });
});

describe("auth HTTP routes", () => {
  test("publishes a registration data-collection notice", async () => {
    await withServer(createApp(authStub() as unknown as AuthService), async (baseUrl) => {
      const response = await fetch(`${baseUrl}/api/auth/registration-notice`);
      expect(response.status).toBe(200);
      await expect(response.json()).resolves.toMatchObject({ version: expect.any(String), summary: expect.stringContaining("password hash") });
    });
  });

  test("requires the notice acknowledgement and a same-origin request for registration", async () => {
    const auth = authStub();
    await withServer(createApp(auth as unknown as AuthService), async (baseUrl) => {
      const missingAcknowledgement = await request(baseUrl, "/api/auth/register", {
        method: "POST",
        body: JSON.stringify({ fullName: "Alice", username: "alice", email: "alice@example.com", password: "correct horse battery staple" }),
      });
      expect(missingAcknowledgement.status).toBe(400);

      const wrongOrigin = await fetch(`${baseUrl}/api/auth/register`, {
        method: "POST",
        headers: { Origin: "https://attacker.example", "Content-Type": "application/json" },
        body: JSON.stringify({ fullName: "Alice", username: "alice", email: "alice@example.com", password: "correct horse battery staple", acceptedDataCollectionNotice: true }),
      });
      expect(wrongOrigin.status).toBe(403);
      expect(auth.register).not.toHaveBeenCalled();
    });
  });

  test("returns a conflict for duplicate registration without creating a session", async () => {
    const auth = authStub();
    auth.register.mockRejectedValue(new DuplicateIdentityError());
    await withServer(createApp(auth as unknown as AuthService), async (baseUrl) => {
      const response = await request(baseUrl, "/api/auth/register", {
        method: "POST",
        body: JSON.stringify({ fullName: "Alice", username: "alice", email: "alice@example.com", password: "correct horse battery staple", acceptedDataCollectionNotice: true }),
      });
      expect(response.status).toBe(409);
      expect(response.headers.get("set-cookie")).toBeNull();
    });
  });

  test("uses generic login failures and keeps session tokens out of response bodies", async () => {
    const auth = authStub();
    auth.authenticate.mockResolvedValueOnce(null).mockResolvedValue({ id: "user-1", fullName: "Alice", username: "alice" });
    auth.createSession.mockResolvedValue({ token: "raw-session-token", expiresAt: new Date(Date.now() + 60_000) });
    await withServer(createApp(auth as unknown as AuthService), async (baseUrl) => {
      const invalid = await request(baseUrl, "/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ email: "alice@example.com", password: "wrong password" }),
      });
      expect(invalid.status).toBe(401);
      await expect(invalid.json()).resolves.toEqual({ error: "Invalid email or password" });

      const valid = await request(baseUrl, "/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ identifier: "alice", password: "correct horse battery staple" }),
      });
      expect(valid.status).toBe(200);
      const body = await valid.text();
      expect(body).not.toContain("raw-session-token");
      expect(JSON.parse(body).user).not.toHaveProperty("role");
      expect(valid.headers.get("set-cookie")).toContain("HttpOnly");
      expect(valid.headers.get("set-cookie")).toContain("SameSite=Lax");
      expect(auth.authenticate).toHaveBeenNthCalledWith(1, "alice@example.com", "wrong password");
      expect(auth.authenticate).toHaveBeenNthCalledWith(2, "alice", "correct horse battery staple");

      const legacyEmail = await request(baseUrl, "/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ email: "alice@example.com", password: "correct horse battery staple" }),
      });
      expect(legacyEmail.status).toBe(200);
      expect(auth.authenticate).toHaveBeenNthCalledWith(3, "alice@example.com", "correct horse battery staple");
    });
  });

  test("uses the eight-character password boundary for registration, password changes, and resets", async () => {
    const auth = authStub();
    auth.register.mockResolvedValue({ id: "user-1" });
    auth.validateSession.mockResolvedValue({ sessionId: "session-1", userId: "user-1", username: "alice", expiresAt: new Date(Date.now() + 60_000) });
    const token = createSessionToken().token;
    await withServer(createApp(auth as unknown as AuthService), async (baseUrl) => {
      const registration = { fullName: "Alice", username: "alice", email: "alice@example.com", acceptedDataCollectionNotice: true };
      expect((await request(baseUrl, "/api/auth/register", { method: "POST", body: JSON.stringify({ ...registration, password: "password" }) })).status).toBe(201);
      expect((await request(baseUrl, "/api/auth/register", { method: "POST", body: JSON.stringify({ ...registration, password: "seven77" }) })).status).toBe(400);

      expect((await request(baseUrl, "/api/auth/password/change", {
        method: "POST",
        headers: { Cookie: `${env.SESSION_COOKIE_NAME}=token` },
        body: JSON.stringify({ currentPassword: "old-password", newPassword: "password" }),
      })).status).toBe(204);
      expect((await request(baseUrl, "/api/auth/password/change", {
        method: "POST",
        headers: { Cookie: `${env.SESSION_COOKIE_NAME}=token` },
        body: JSON.stringify({ currentPassword: "old-password", newPassword: "seven77" }),
      })).status).toBe(400);

      expect((await request(baseUrl, "/api/auth/password-reset/confirm", {
        method: "POST",
        body: JSON.stringify({ token, newPassword: "password" }),
      })).status).toBe(204);
      expect((await request(baseUrl, "/api/auth/password-reset/confirm", {
        method: "POST",
        body: JSON.stringify({ token, newPassword: "seven77" }),
      })).status).toBe(400);
    });
  });

  test("denies unauthenticated requests and revokes/clears the current session on logout", async () => {
    const auth = authStub();
    auth.validateSession.mockResolvedValue({ sessionId: "session-1", userId: "user-1", username: "alice", expiresAt: new Date(Date.now() + 60_000) });
    auth.revokeSession.mockResolvedValue(true);
    await withServer(createApp(auth as unknown as AuthService), async (baseUrl) => {
      const unauthorized = await fetch(`${baseUrl}/api/auth/session`);
      expect(unauthorized.status).toBe(401);

      const userSession = await fetch(`${baseUrl}/api/auth/session`, {
        headers: { Cookie: `${env.SESSION_COOKIE_NAME}=encoded-token` },
      });
      expect(userSession.status).toBe(200);
      await expect(userSession.json()).resolves.toMatchObject({
        session: { sessionId: "session-1", userId: "user-1", username: "alice" },
      });

      auth.validateSession.mockResolvedValueOnce({ sessionId: "session-1", userId: "user-1", username: "alice", role: "USER", expiresAt: new Date(Date.now() + 60_000) });
      const explicitUserRoleSession = await fetch(`${baseUrl}/api/auth/session`, {
        headers: { Cookie: `${env.SESSION_COOKIE_NAME}=encoded-token` },
      });
      expect((await explicitUserRoleSession.json()).session).not.toHaveProperty("role");

      const logout = await request(baseUrl, "/api/auth/logout", {
        method: "POST",
        headers: { Cookie: `${env.SESSION_COOKIE_NAME}=encoded-token` },
      });
      expect(logout.status).toBe(204);
      expect(auth.revokeSession).toHaveBeenCalledWith("encoded-token");
      expect(logout.headers.get("set-cookie")).toContain("Expires=Thu, 01 Jan 1970");
    });
  });

  test("does not double-decode a valid percent-encoded session cookie on logout", async () => {
    const auth = authStub();
    auth.validateSession.mockResolvedValue({ sessionId: "session-1", userId: "user-1", username: "alice", expiresAt: new Date(Date.now() + 60_000) });
    auth.revokeSession.mockResolvedValue(true);
    await withServer(createApp(auth as unknown as AuthService), async (baseUrl) => {
      const logout = await request(baseUrl, "/api/auth/logout", {
        method: "POST",
        headers: { Cookie: `${env.SESSION_COOKIE_NAME}=%2525` },
      });
      expect(logout.status).toBe(204);
      expect(auth.revokeSession).toHaveBeenCalledWith("%25");
    });
  });

  test("rate limits repeated email and username login attempts", async () => {
    for (const payload of [
      JSON.stringify({ identifier: "alice@example.com", password: "wrong password" }),
      JSON.stringify({ identifier: "alice", password: "wrong password" }),
    ]) {
      const auth = authStub();
      auth.authenticate.mockResolvedValue(null);
      await withServer(createApp(auth as unknown as AuthService), async (baseUrl) => {
        for (let attempt = 0; attempt < 5; attempt += 1) {
          expect((await request(baseUrl, "/api/auth/login", { method: "POST", body: payload })).status).toBe(401);
        }
        expect((await request(baseUrl, "/api/auth/login", { method: "POST", body: payload })).status).toBe(429);
      });
    }
  });

  test("lists safe active-session metadata and marks the current session", async () => {
    const auth = authStub();
    const currentSessionId = `c${"a".repeat(24)}`;
    auth.validateSession.mockResolvedValue({ sessionId: currentSessionId, userId: "user-1", username: "alice", expiresAt: new Date(Date.now() + 60_000) });
    auth.listActiveSessions.mockResolvedValue([
      { id: currentSessionId, createdAt: new Date(), lastSeenAt: new Date(), expiresAt: new Date(Date.now() + 60_000), userAgent: "Test browser", current: true },
    ]);
    await withServer(createApp(auth as unknown as AuthService), async (baseUrl) => {
      const response = await fetch(`${baseUrl}/api/sessions`, { headers: { Cookie: `${env.SESSION_COOKIE_NAME}=token` } });
      expect(response.status).toBe(200);
      const body = await response.text();
      expect(body).toContain('"current":true');
      expect(body).not.toContain("tokenHash");
      expect(body).not.toContain('"token"');
      expect(auth.listActiveSessions).toHaveBeenCalledWith("user-1", currentSessionId);
    });
  });

  test("prevents cross-user session revocation and clears the cookie when revoking the current session", async () => {
    const auth = authStub();
    const currentSessionId = `c${"b".repeat(24)}`;
    auth.validateSession.mockResolvedValue({ sessionId: currentSessionId, userId: "user-1", username: "alice", expiresAt: new Date(Date.now() + 60_000) });
    auth.revokeUserSession.mockResolvedValue(false);
    await withServer(createApp(auth as unknown as AuthService), async (baseUrl) => {
      const otherSessionId = `c${"d".repeat(24)}`;
      const other = await request(baseUrl, `/api/sessions/${otherSessionId}`, {
        method: "DELETE",
        headers: { Cookie: `${env.SESSION_COOKIE_NAME}=token` },
      });
      expect(other.status).toBe(204);
      expect(auth.revokeUserSession).toHaveBeenCalledWith("user-1", otherSessionId);
      expect(other.headers.get("set-cookie")).toBeNull();

      const current = await request(baseUrl, `/api/sessions/${currentSessionId}`, {
        method: "DELETE",
        headers: { Cookie: `${env.SESSION_COOKIE_NAME}=token` },
      });
      expect(current.status).toBe(204);
      expect(current.headers.get("set-cookie")).toContain("Expires=Thu, 01 Jan 1970");
    });
  });

  test("requires the current password and ends all sessions after a password change", async () => {
    const auth = authStub();
    auth.validateSession.mockResolvedValue({ sessionId: "session-1", userId: "user-1", username: "alice", expiresAt: new Date(Date.now() + 60_000) });
    auth.changePassword.mockRejectedValueOnce(new InvalidCurrentPasswordError()).mockResolvedValueOnce(undefined);
    await withServer(createApp(auth as unknown as AuthService), async (baseUrl) => {
      const wrongCurrent = await request(baseUrl, "/api/auth/password/change", {
        method: "POST",
        headers: { Cookie: `${env.SESSION_COOKIE_NAME}=token` },
        body: JSON.stringify({ currentPassword: "wrong password", newPassword: "new correct horse battery staple" }),
      });
      expect(wrongCurrent.status).toBe(401);

      const success = await request(baseUrl, "/api/auth/password/change", {
        method: "POST",
        headers: { Cookie: `${env.SESSION_COOKIE_NAME}=token` },
        body: JSON.stringify({ currentPassword: "correct horse battery staple", newPassword: "new correct horse battery staple" }),
      });
      expect(success.status).toBe(204);
      expect(auth.changePassword).toHaveBeenCalledWith("user-1", "correct horse battery staple", "new correct horse battery staple");
      expect(success.headers.get("set-cookie")).toContain("Expires=Thu, 01 Jan 1970");
    });
  });

  test("requires an authenticated current-password confirmation to request account deletion and clears the cookie", async () => {
    const auth = authStub();
    auth.validateSession.mockResolvedValue({ sessionId: "session-1", userId: "user-1", username: "alice", expiresAt: new Date(Date.now() + 60_000) });
    auth.requestAccountDeletion.mockResolvedValue(true);
    await withServer(createApp(auth as unknown as AuthService), async (baseUrl) => {
      const unauthenticated = await request(baseUrl, "/api/auth/account-deletion/request", {
        method: "POST",
        body: JSON.stringify({ currentPassword: "correct horse battery staple" }),
      });
      expect(unauthenticated.status).toBe(401);

      const response = await request(baseUrl, "/api/auth/account-deletion/request", {
        method: "POST",
        headers: { Cookie: `${env.SESSION_COOKIE_NAME}=token` },
        body: JSON.stringify({ currentPassword: "correct horse battery staple" }),
      });
      expect(response.status).toBe(204);
      expect(auth.requestAccountDeletion).toHaveBeenCalledWith("user-1", "correct horse battery staple");
      expect(response.headers.get("set-cookie")).toContain("Expires=Thu, 01 Jan 1970");
    });
  });

  test("cancels deletion through the dedicated credential flow without creating a session", async () => {
    const auth = authStub();
    auth.cancelAccountDeletion.mockResolvedValue(true);
    await withServer(createApp(auth as unknown as AuthService), async (baseUrl) => {
      const response = await request(baseUrl, "/api/auth/account-deletion/cancel", {
        method: "POST",
        body: JSON.stringify({ email: "alice@example.com", password: "correct horse battery staple", confirmCancellation: true }),
      });
      expect(response.status).toBe(202);
      expect(auth.cancelAccountDeletion).toHaveBeenCalledWith("alice@example.com", "correct horse battery staple");
      expect(response.headers.get("set-cookie")).toBeNull();
    });
  });

  test("returns an identical generic reset-request response for existing and nonexistent emails", async () => {
    const auth = authStub();
    await withServer(createApp(auth as unknown as AuthService), async (baseUrl) => {
      const existing = await request(baseUrl, "/api/auth/password-reset/request", {
        method: "POST",
        body: JSON.stringify({ email: "alice@example.com" }),
      });
      const nonexistent = await request(baseUrl, "/api/auth/password-reset/request", {
        method: "POST",
        body: JSON.stringify({ email: "nobody@example.com" }),
      });
      expect(existing.status).toBe(202);
      expect(nonexistent.status).toBe(202);
      await expect(existing.json()).resolves.toEqual(await nonexistent.json());
      expect(auth.requestPasswordReset).toHaveBeenCalledTimes(2);
    });
  });

  test("keeps reset requests enumeration-safe when token invalidation cannot be confirmed", async () => {
    const auth = authStub();
    auth.requestPasswordReset.mockRejectedValue(new PasswordResetInvalidationError());
    const securityLog = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      await withServer(createApp(auth as unknown as AuthService), async (baseUrl) => {
        const response = await request(baseUrl, "/api/auth/password-reset/request", {
          method: "POST",
          body: JSON.stringify({ email: "alice@example.com" }),
        });
        expect(response.status).toBe(202);
        await expect(response.json()).resolves.toEqual({
          message: "If an account matches this email, password-reset instructions will be sent if delivery is available.",
        });
      });
      expect(securityLog).toHaveBeenCalledWith("SECURITY: password-reset token invalidation could not be confirmed");
    } finally {
      securityLog.mockRestore();
    }
  });

  test("rejects invalid/reused reset tokens without exposing account details and clears sessions after success", async () => {
    const auth = authStub();
    auth.confirmPasswordReset.mockRejectedValueOnce(new InvalidPasswordResetTokenError()).mockResolvedValueOnce(undefined);
    const token = createSessionToken().token;
    await withServer(createApp(auth as unknown as AuthService), async (baseUrl) => {
      const invalid = await request(baseUrl, "/api/auth/password-reset/confirm", {
        method: "POST",
        body: JSON.stringify({ token, newPassword: "new correct horse battery staple" }),
      });
      expect(invalid.status).toBe(400);
      await expect(invalid.json()).resolves.toEqual({ error: "Invalid or expired password reset token" });

      const success = await request(baseUrl, "/api/auth/password-reset/confirm", {
        method: "POST",
        body: JSON.stringify({ token, newPassword: "new correct horse battery staple" }),
      });
      expect(success.status).toBe(204);
      expect(success.headers.get("set-cookie")).toContain("Expires=Thu, 01 Jan 1970");
      expect(auth.confirmPasswordReset).toHaveBeenCalledWith(token, "new correct horse battery staple");
    });
  });

  test("rate limits reset requests", async () => {
    const auth = authStub();
    await withServer(createApp(auth as unknown as AuthService), async (baseUrl) => {
      const payload = JSON.stringify({ email: "alice@example.com" });
      for (let attempt = 0; attempt < 5; attempt += 1) {
        expect((await request(baseUrl, "/api/auth/password-reset/request", { method: "POST", body: payload })).status).toBe(202);
      }
      expect((await request(baseUrl, "/api/auth/password-reset/request", { method: "POST", body: payload })).status).toBe(429);
    });
  });
});

describe("existing module authentication integration", () => {
  test("rejects unauthenticated access to user, privacy, avatar, and search routes", async () => {
    const auth = authStub();
    const noBlockedIds = async () => [];
    const userStore = {
      user: { findUnique: vi.fn(), findFirst: vi.fn(), update: vi.fn(), findMany: vi.fn() },
      profile: { findUnique: vi.fn(), upsert: vi.fn() },
      privacySetting: { findUnique: vi.fn(), upsert: vi.fn() },
    };
    await withRouter(privacyRouter(userStore as never, auth as unknown as AuthService), async (baseUrl) => {
      expect((await fetch(`${baseUrl}/`)).status).toBe(401);
    });
    await withRouter(usersRouter(userStore as never, noBlockedIds, auth as unknown as AuthService), async (baseUrl) => {
      expect((await fetch(`${baseUrl}/me`)).status).toBe(401);
    });
    await withRouter(searchRouter(userStore as never, noBlockedIds, auth as unknown as AuthService), async (baseUrl) => {
      expect((await fetch(`${baseUrl}/search?q=alice`)).status).toBe(401);
    });
    await withRouter(avatarRouter(userStore as never, noBlockedIds, auth as unknown as AuthService), async (baseUrl) => {
      expect((await fetch(`${baseUrl}/victim/avatar`)).status).toBe(401);
    });
  });

  test("uses only the session identity and rejects user-id spoofing in profile and privacy mutations", async () => {
    const auth = authStub();
    auth.validateSession.mockResolvedValue({ sessionId: "session-1", userId: "user-1", username: "alice", expiresAt: new Date(Date.now() + 60_000) });
    const findUnique = vi.fn().mockResolvedValue({
      id: "user-1",
      username: "alice",
      fullName: "Alice",
      profile: { bio: "" },
      privacy: { profileVisibility: "EVERYONE" },
    });
    const update = vi.fn();
    const privacyFind = vi.fn().mockResolvedValue(null);
    const privacyUpsert = vi.fn();
    const noBlockedIds = async () => [];
    const userStore = {
      user: { findUnique, findFirst: vi.fn(), update },
      profile: { findUnique: vi.fn(), upsert: vi.fn() },
      privacySetting: { findUnique: privacyFind, upsert: privacyUpsert },
    };

    await withRouter(usersRouter(userStore as never, noBlockedIds, auth as unknown as AuthService), async (baseUrl) => {
      const ownProfile = await fetch(`${baseUrl}/me?userId=user-2`, { headers: { Cookie: `${env.SESSION_COOKIE_NAME}=token` } });
      expect(ownProfile.status).toBe(200);
      expect(findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "user-1" } }));

      const spoofedPatch = await request(baseUrl, "/me", {
        method: "PATCH",
        headers: { Cookie: `${env.SESSION_COOKIE_NAME}=token` },
        body: JSON.stringify({ userId: "user-2", fullName: "Mallory" }),
      });
      expect(spoofedPatch.status).toBe(400);
      expect(update).not.toHaveBeenCalled();
    });

    await withRouter(privacyRouter(userStore as never, auth as unknown as AuthService), async (baseUrl) => {
      const settings = await fetch(`${baseUrl}/?userId=user-2`, { headers: { Cookie: `${env.SESSION_COOKIE_NAME}=token` } });
      expect(settings.status).toBe(200);
      expect(privacyFind).toHaveBeenCalledWith({ where: { userId: "user-1" } });

      const spoofedPatch = await request(baseUrl, "/", {
        method: "PATCH",
        headers: { Cookie: `${env.SESSION_COOKIE_NAME}=token` },
        body: JSON.stringify({ userId: "user-2", searchableByName: true }),
      });
      expect(spoofedPatch.status).toBe(400);
      expect(privacyUpsert).not.toHaveBeenCalled();
    });
  });

  test("mounts search before the parameterized user-profile route", async () => {
    const auth = authStub();
    auth.validateSession.mockResolvedValue({ sessionId: "session-1", userId: "user-1", username: "alice", expiresAt: new Date(Date.now() + 60_000) });
    const findMany = vi.fn().mockResolvedValue([]);
    const findUnique = vi.fn();
    const db = {
      user: { findMany, findUnique, findFirst: vi.fn(), update: vi.fn() },
      profile: { findUnique: vi.fn(), upsert: vi.fn() },
      privacySetting: { findUnique: vi.fn(), upsert: vi.fn() },
    };
    await withServer(createApp(auth as unknown as AuthService, { db: db as never, blockedIds: async () => [] }), async (baseUrl) => {
      const response = await fetch(`${baseUrl}/api/users/search?q=alice`, { headers: { Cookie: `${env.SESSION_COOKIE_NAME}=token` } });
      expect(response.status).toBe(200);
      expect(findMany).toHaveBeenCalledOnce();
      expect(findUnique).not.toHaveBeenCalled();
    });
  });

  test("does not expose pending-deletion users through profile lookup, search, or avatars", async () => {
    const auth = authStub();
    auth.validateSession.mockResolvedValue({ sessionId: "session-1", userId: "viewer-1", username: "viewer", expiresAt: new Date(Date.now() + 60_000) });
    const findFirst = vi.fn().mockResolvedValue(null);
    const findMany = vi.fn().mockResolvedValue([]);
    const profileFind = vi.fn();
    const userStore = {
      user: { findUnique: vi.fn(), findFirst, findMany, update: vi.fn() },
      profile: { findUnique: profileFind, upsert: vi.fn() },
      privacySetting: { findUnique: vi.fn(), upsert: vi.fn() },
    };
    const noBlockedIds = async () => [];

    await withRouter(usersRouter(userStore as never, noBlockedIds, auth as unknown as AuthService), async (baseUrl) => {
      expect((await fetch(`${baseUrl}/pending-user`, { headers: { Cookie: `${env.SESSION_COOKIE_NAME}=token` } })).status).toBe(404);
      expect(findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "pending-user", accountStatus: "ACTIVE" } }));
    });
    await withRouter(searchRouter(userStore as never, noBlockedIds, auth as unknown as AuthService), async (baseUrl) => {
      expect((await fetch(`${baseUrl}/search?q=alice`, { headers: { Cookie: `${env.SESSION_COOKIE_NAME}=token` } })).status).toBe(200);
      expect(findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ accountStatus: "ACTIVE" }) }));
    });
    await withRouter(avatarRouter(userStore as never, noBlockedIds, auth as unknown as AuthService), async (baseUrl) => {
      expect((await fetch(`${baseUrl}/pending-user/avatar`, { headers: { Cookie: `${env.SESSION_COOKIE_NAME}=token` } })).status).toBe(404);
      expect(profileFind).not.toHaveBeenCalled();
    });
  });
});

afterAll(() => {
  vi.restoreAllMocks();
});
