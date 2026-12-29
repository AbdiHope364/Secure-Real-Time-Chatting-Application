import crypto from "node:crypto";
import { Router, type Request, type Response } from "express";
import { prisma } from "../../config/db.js";
import { requireAuth } from "../../middleware/auth.js";
import { recordAuditLog } from "../audit/audit.service.js";
import {
  hashPassword,
  hashToken,
  signAccessToken,
  signRefreshToken,
  verifyPassword,
  verifyRefreshToken,
} from "../../utils/jwt.js";
import {
  changePasswordSchema,
  loginSchema,
  logoutSchema,
  refreshSchema,
  registerSchema,
} from "./auth.schemas.js";

const REFRESH_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const publicUserSelect = {
  id: true,
  email: true,
  username: true,
  displayName: true,
  role: true,
  createdAt: true,
} as const;

export const authRouter = Router();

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
      expiresAt: new Date(Date.now() + REFRESH_TTL_MS),
    },
  });

  return { accessToken, refreshToken };
}

authRouter.post("/register", async (req: Request, res: Response) => {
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
  res.status(201).json({ user, ...tokens });
});

authRouter.post("/login", async (req: Request, res: Response) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid input", details: parsed.error.flatten() });
    return;
  }

  const email = parsed.data.email.toLowerCase();
  const user = await prisma.user.findUnique({ where: { email } });

  if (!user || !user.isActive || user.deletedAt) {
    res.status(401).json({ error: "Invalid email or password" });
    return;
  }

  const valid = await verifyPassword(parsed.data.password, user.passwordHash);
  if (!valid) {
    res.status(401).json({ error: "Invalid email or password" });
    return;
  }

  const tokens = await createSessionWithTokens(user, req);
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

authRouter.post("/refresh", async (req: Request, res: Response) => {
  const parsed = refreshSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid input" });
    return;
  }

  let payload;
  try {
    payload = verifyRefreshToken(parsed.data.refreshToken);
  } catch {
    res.status(401).json({ error: "Invalid or expired refresh token" });
    return;
  }

  const tokenHash = hashToken(parsed.data.refreshToken);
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
      expiresAt: new Date(Date.now() + REFRESH_TTL_MS),
    },
  });

  res.status(200).json({ accessToken: newAccessToken, refreshToken: newRefreshToken });
});

authRouter.post("/logout", async (req: Request, res: Response) => {
  const parsed = logoutSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid input" });
    return;
  }

  try {
    const payload = verifyRefreshToken(parsed.data.refreshToken);
    const tokenHash = hashToken(parsed.data.refreshToken);
    await prisma.session.updateMany({
      where: {
        id: payload.sid,
        userId: payload.sub,
        refreshTokenHash: tokenHash,
        revokedAt: null,
      },
      data: { revokedAt: new Date() },
    });
  } catch {
    // Return 204 even for expired/invalid tokens to avoid leaking token state.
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

authRouter.post("/change-password", requireAuth, async (req: Request, res: Response) => {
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

  await recordAuditLog({
    actorId: callerId,
    action: "auth.password_changed",
    targetType: "User",
    targetId: callerId,
  });

  res.status(200).json({ ok: true });
});
