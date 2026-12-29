import crypto from "node:crypto";
import { Router, type Request, type Response } from "express";
import { prisma } from "../../config/db.js";
import { env } from "../../config/env.js";
import { requireAuth } from "../../middleware/auth.js";
import { authLimiter } from "../../middleware/rateLimit.js";
import { clearRefreshCookie, getRefreshCookie, setRefreshCookie } from "../../utils/cookies.js";
import {
  hashPassword,
  hashToken,
  signAccessToken,
  signRefreshToken,
  verifyPassword,
  verifyRefreshToken,
} from "../../utils/jwt.js";
import { recordAuditLog } from "../audit/audit.service.js";
import { changePasswordSchema, loginSchema, registerSchema } from "./auth.schemas.js";

const publicUserSelect = {
  id: true,
  email: true,
  username: true,
  displayName: true,
  role: true,
  createdAt: true,
} as const;

export const authRouter = Router();

function readRefreshToken(req: Request): string | null {
  const fromCookie = getRefreshCookie(req);
  if (fromCookie) return fromCookie;
  const fromBody =
    req.body && typeof req.body === "object" && "refreshToken" in req.body
      ? req.body.refreshToken
      : undefined;
  return typeof fromBody === "string" && fromBody.length > 0 ? fromBody : null;
}

async function createSessionWithTokens(
  user: { id: string; email: string; username: string; role: "USER" | "MODERATOR" | "ADMIN" },
  req: Request,
) {
  const sessionId = crypto.randomUUID();
  const refreshToken = signRefreshToken({ sub: user.id, sid: sessionId });
  const accessToken = signAccessToken({
    sub: user.id,
    email: user.email,
    username: user.username,
    role: user.role,
  });

  await prisma.session.create({
    data: {
      id: sessionId,
      userId: user.id,
      refreshTokenHash: hashToken(refreshToken),
      userAgent: req.headers["user-agent"] ?? null,
      ipAddress: req.ip ?? null,
      expiresAt: new Date(Date.now() + env.refreshTtlMs),
    },
  });

  return { accessToken, refreshToken };
}

authRouter.post("/register", authLimiter, async (req: Request, res: Response) => {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid input", details: parsed.error.flatten() });
    return;
  }

  const email = parsed.data.email.toLowerCase();
  const { username, displayName, password } = parsed.data;

  const existing = await prisma.user.findFirst({
    where: { OR: [{ email }, { username }] },
    select: { email: true, username: true },
  });

  if (existing) {
    const field = existing.email === email ? "Email" : "Username";
    res.status(409).json({ error: `${field} is already in use` });
    return;
  }

  const passwordHash = await hashPassword(password);
  const user = await prisma.user.create({
    data: { email, username, displayName, passwordHash },
    select: publicUserSelect,
  });

  const tokens = await createSessionWithTokens(user, req);
  setRefreshCookie(res, tokens.refreshToken);

  await recordAuditLog({
    actorId: user.id,
    action: "auth.registered",
    targetType: "User",
    targetId: user.id,
  });

  res.status(201).json({ user, ...tokens });
});

authRouter.post("/login", authLimiter, async (req: Request, res: Response) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid input", details: parsed.error.flatten() });
    return;
  }

  const email = parsed.data.email.toLowerCase();
  const user = await prisma.user.findUnique({ where: { email } });

  if (!user || !user.isActive || user.deletedAt) {
    await recordAuditLog({
      action: "auth.login_failed",
      metadata: { reason: "unknown_or_inactive_user", emailHash: hashToken(email) },
    });
    res.status(401).json({ error: "Invalid email or password" });
    return;
  }

  const valid = await verifyPassword(parsed.data.password, user.passwordHash);
  if (!valid) {
    await recordAuditLog({
      actorId: user.id,
      action: "auth.login_failed",
      targetType: "User",
      targetId: user.id,
      metadata: { reason: "invalid_password" },
    });
    res.status(401).json({ error: "Invalid email or password" });
    return;
  }

  const tokens = await createSessionWithTokens(user, req);
  setRefreshCookie(res, tokens.refreshToken);

  await recordAuditLog({
    actorId: user.id,
    action: "auth.login_succeeded",
    targetType: "User",
    targetId: user.id,
  });

  res.status(200).json({
    user: {
      id: user.id,
      email: user.email,
      username: user.username,
      displayName: user.displayName,
      role: user.role,
      createdAt: user.createdAt,
    },
    ...tokens,
  });
});

authRouter.post("/refresh", authLimiter, async (req: Request, res: Response) => {
  const refreshToken = readRefreshToken(req);
  if (!refreshToken) {
    clearRefreshCookie(res);
    res.status(401).json({ error: "Missing refresh token" });
    return;
  }

  let payload;
  try {
    payload = verifyRefreshToken(refreshToken);
  } catch {
    clearRefreshCookie(res);
    res.status(401).json({ error: "Invalid or expired refresh token" });
    return;
  }

  const tokenHash = hashToken(refreshToken);
  const session = await prisma.session.findUnique({
    where: { id: payload.sid },
    include: { user: { select: { ...publicUserSelect, isActive: true, deletedAt: true } } },
  });

  if (
    !session ||
    session.userId !== payload.sub ||
    session.refreshTokenHash !== tokenHash ||
    session.revokedAt ||
    session.expiresAt < new Date() ||
    !session.user.isActive ||
    session.user.deletedAt
  ) {
    clearRefreshCookie(res);
    res.status(401).json({ error: "Session is invalid or expired" });
    return;
  }

  const newRefreshToken = signRefreshToken({ sub: session.user.id, sid: session.id });
  const newAccessToken = signAccessToken({
    sub: session.user.id,
    email: session.user.email,
    username: session.user.username,
    role: session.user.role,
  });

  await prisma.session.update({
    where: { id: session.id },
    data: {
      refreshTokenHash: hashToken(newRefreshToken),
      expiresAt: new Date(Date.now() + env.refreshTtlMs),
    },
  });

  setRefreshCookie(res, newRefreshToken);
  res.status(200).json({ accessToken: newAccessToken, refreshToken: newRefreshToken });
});

authRouter.post("/logout", async (req: Request, res: Response) => {
  const refreshToken = readRefreshToken(req);
  clearRefreshCookie(res);

  if (refreshToken) {
    try {
      const payload = verifyRefreshToken(refreshToken);
      const tokenHash = hashToken(refreshToken);
      const revoked = await prisma.session.updateMany({
        where: {
          id: payload.sid,
          userId: payload.sub,
          refreshTokenHash: tokenHash,
          revokedAt: null,
        },
        data: { revokedAt: new Date() },
      });
      if (revoked.count > 0) {
        await recordAuditLog({
          actorId: payload.sub,
          action: "auth.logout",
          targetType: "Session",
          targetId: payload.sid,
        });
      }
    } catch {
      // Return 204 even for expired/invalid tokens to avoid leaking token state.
    }
  }

  res.status(204).send();
});

authRouter.get("/me", requireAuth, async (req: Request, res: Response) => {
  const user = await prisma.user.findUnique({
    where: { id: req.user!.sub },
    select: { ...publicUserSelect, isActive: true, deletedAt: true },
  });

  if (!user || !user.isActive || user.deletedAt) {
    res.status(404).json({ error: "User not found" });
    return;
  }

  res.status(200).json({
    user: {
      id: user.id,
      email: user.email,
      username: user.username,
      displayName: user.displayName,
      role: user.role,
      createdAt: user.createdAt,
    },
  });
});

authRouter.post(
  "/change-password",
  authLimiter,
  requireAuth,
  async (req: Request, res: Response) => {
    const parsed = changePasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid input", details: parsed.error.flatten() });
      return;
    }

    const callerId = req.user!.sub;
    const user = await prisma.user.findUnique({
      where: { id: callerId },
      select: { id: true, passwordHash: true, isActive: true, deletedAt: true },
    });

    if (!user || !user.isActive || user.deletedAt) {
      res.status(404).json({ error: "User not found" });
      return;
    }

    const valid = await verifyPassword(parsed.data.currentPassword, user.passwordHash);
    if (!valid) {
      res.status(401).json({ error: "Current password is incorrect" });
      return;
    }

    const newHash = await hashPassword(parsed.data.newPassword);
    await prisma.$transaction([
      prisma.user.update({
        where: { id: callerId },
        data: { passwordHash: newHash },
      }),
      prisma.session.updateMany({
        where: { userId: callerId, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
    ]);

    clearRefreshCookie(res);

    await recordAuditLog({
      actorId: callerId,
      action: "auth.password_changed",
      targetType: "User",
      targetId: callerId,
    });

    res.status(200).json({ ok: true });
  },
);
