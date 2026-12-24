import { Router, type Request, type Response } from "express";
import { rateLimit } from "express-rate-limit";
import { env } from "../../config/env";
import { authenticate, readSessionToken } from "../../middleware/authenticate";
import { requireSameOrigin } from "../../middleware/csrf";
import { DuplicateIdentityError, InvalidCurrentPasswordError, type AuthService } from "./auth.service";
import { loginSchema, passwordChangeSchema, registerSchema } from "./auth.schema";

const DATA_COLLECTION_NOTICE = {
  version: "2026-12-24",
  summary:
    "SecureChat collects your full name, username, email address, and a password hash to create and secure your account. Session and security records are created when you sign in.",
};

const limiterOptions = {
  windowMs: 15 * 60 * 1000,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many attempts. Please try again later." },
};

function sessionCookieOptions(expiresAt: Date) {
  return {
    httpOnly: true,
    secure: env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/api",
    expires: expiresAt,
  };
}

export function clearSessionCookie(res: Response) {
  res.clearCookie(env.SESSION_COOKIE_NAME, {
    httpOnly: true,
    secure: env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/api",
  });
}

export function authRouter(authService: AuthService) {
  const router = Router();
  const registrationLimiter = rateLimit({ ...limiterOptions, limit: 5 });
  const loginLimiter = rateLimit({ ...limiterOptions, limit: 5 });
  const passwordChangeLimiter = rateLimit({ ...limiterOptions, limit: 5 });

  router.get("/registration-notice", (_req, res) => {
    res.status(200).json(DATA_COLLECTION_NOTICE);
  });

  router.post("/register", requireSameOrigin, registrationLimiter, async (req, res, next) => {
    const body = registerSchema.safeParse(req.body);
    if (!body.success) {
      res.status(400).json({ error: "Invalid registration details" });
      return;
    }

    try {
      const user = await authService.register(body.data);
      res.status(201).json({ user });
    } catch (error) {
      if (error instanceof DuplicateIdentityError) {
        res.status(409).json({ error: "An account with that username or email already exists" });
        return;
      }
      next(error);
    }
  });

  router.post("/login", requireSameOrigin, loginLimiter, async (req, res, next) => {
    const body = loginSchema.safeParse(req.body);
    if (!body.success) {
      res.status(401).json({ error: "Invalid email or password" });
      return;
    }

    try {
      const user = await authService.authenticate(body.data.email, body.data.password);
      if (!user) {
        res.status(401).json({ error: "Invalid email or password" });
        return;
      }
      const { token, expiresAt } = await authService.createSession(user.id, req.get("user-agent"));
      res.cookie(env.SESSION_COOKIE_NAME, token, sessionCookieOptions(expiresAt));
      res.status(200).json({ user: { id: user.id, fullName: user.fullName, username: user.username } });
    } catch (error) {
      next(error);
    }
  });

  router.post("/logout", requireSameOrigin, authenticate(authService), async (req: Request, res, next) => {
    try {
      const token = readSessionToken(req.headers.cookie);
      if (token) await authService.revokeSession(decodeURIComponent(token));
      clearSessionCookie(res);
      res.sendStatus(204);
    } catch (error) {
      next(error);
    }
  });

  router.get("/session", authenticate(authService), (req, res) => {
    res.status(200).json({ session: req.auth });
  });

  router.post("/password/change", requireSameOrigin, authenticate(authService), passwordChangeLimiter, async (req, res, next) => {
    const body = passwordChangeSchema.safeParse(req.body);
    if (!body.success) {
      res.status(400).json({ error: "Invalid password change details" });
      return;
    }

    try {
      await authService.changePassword(req.auth!.userId, body.data.currentPassword, body.data.newPassword);
      clearSessionCookie(res);
      res.sendStatus(204);
    } catch (error) {
      if (error instanceof InvalidCurrentPasswordError) {
        res.status(401).json({ error: "Current password is incorrect" });
        return;
      }
      next(error);
    }
  });

  return router;
}
