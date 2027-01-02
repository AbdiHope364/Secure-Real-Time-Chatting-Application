
import { Router, type Request, type Response } from "express";
import { rateLimit } from "express-rate-limit";
import { env } from "../../config/env";
import { authenticate, readSessionToken } from "../../middleware/authenticate";
import { requireSameOrigin } from "../../middleware/csrf";
import {
  AccountNotActiveError,
  DuplicateIdentityError,
  InvalidCurrentPasswordError,
  InvalidPasswordResetTokenError,
  PasswordResetInvalidationError,
  UsernameReservedError,
  type AuthService,
} from "./auth.service";
import {
  accountDeletionCancelSchema,
  accountDeletionRequestSchema,
  loginSchema,
  passwordChangeSchema,
  passwordResetConfirmSchema,
  passwordResetRequestSchema,
  registerSchema,
} from "./auth.schema";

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
    path: "/",
    expires: expiresAt,
  };
}

export function clearSessionCookie(res: Response) {
  const options = {
    httpOnly: true,
    secure: env.NODE_ENV === "production",
    sameSite: "lax" as const,
  };

  // Clear the previous API-scoped cookie.
  res.clearCookie(env.SESSION_COOKIE_NAME, {
    ...options,
    path: "/api",
  });

  // Clear the site-wide cookie.
  res.clearCookie(env.SESSION_COOKIE_NAME, {
    ...options,
    path: "/",
  });
}

export function authRouter(
  authService: AuthService,
  isRegistrationEnabled: () => Promise<boolean> = async () => true,
) {
  const router = Router();

  const registrationLimiter = rateLimit({ ...limiterOptions, limit: 5 });
  const loginLimiter = rateLimit({ ...limiterOptions, limit: 5 });
  const passwordChangeLimiter = rateLimit({ ...limiterOptions, limit: 5 });
  const passwordResetRequestLimiter = rateLimit({ ...limiterOptions, limit: 5 });
  const passwordResetConfirmLimiter = rateLimit({ ...limiterOptions, limit: 5 });
  const accountDeletionRequestLimiter = rateLimit({ ...limiterOptions, limit: 5 });
  const accountDeletionCancelLimiter = rateLimit({ ...limiterOptions, limit: 5 });

  router.get("/registration-notice", (_req, res) => {
    res.status(200).json(DATA_COLLECTION_NOTICE);
  });

  router.post(
    "/register",
    requireSameOrigin,
    registrationLimiter,
    async (req, res, next) => {
      const body = registerSchema.safeParse(req.body);

      if (!body.success) {
        res.status(400).json({ error: "Invalid registration details" });
        return;
      }

      try {
        if (!(await isRegistrationEnabled())) {
          res.status(403).json({
            error: "New account registrations are currently disabled",
          });
          return;
        }

        const user = await authService.register(body.data);
        res.status(201).json({ user });
      } catch (error) {
        if (
          error instanceof DuplicateIdentityError ||
          error instanceof UsernameReservedError
        ) {
          res.status(409).json({
            error: "An account with that username or email already exists",
          });
          return;
        }

        next(error);
      }
    },
  );

  router.post(
    "/login",
    requireSameOrigin,
    loginLimiter,
    async (req, res, next) => {
      const body = loginSchema.safeParse(req.body);

      if (!body.success) {
        res.status(401).json({ error: "Invalid email or password" });
        return;
      }

      try {
        const user = await authService.authenticate(
          body.data.identifier,
          body.data.password,
        );

        if (!user) {
          res.status(401).json({ error: "Invalid email or password" });
          return;
        }

        const { token, expiresAt } = await authService.createSession(
          user.id,
          req.get("user-agent"),
        );

        // Remove cookies using both the old and new paths.
        clearSessionCookie(res);

        // Set the session cookie for the entire website,
        // including the /socket.io endpoint.
        res.cookie(
          env.SESSION_COOKIE_NAME,
          token,
          sessionCookieOptions(expiresAt),
        );

        res.status(200).json({
          user: {
            id: user.id,
            fullName: user.fullName,
            username: user.username,
            ...(user.role && user.role !== "USER"
              ? { role: user.role }
              : {}),
          },
        });
      } catch (error) {
        if (error instanceof AccountNotActiveError) {
          res.status(401).json({ error: "Invalid email or password" });
          return;
        }

        next(error);
      }
    },
  );

  router.post(
    "/logout",
    requireSameOrigin,
    authenticate(authService),
    async (req: Request, res, next) => {
      try {
        const token = readSessionToken(req.headers.cookie);

        if (token) {
          await authService.revokeSession(token);
        }

        clearSessionCookie(res);
        res.sendStatus(204);
      } catch (error) {
        next(error);
      }
    },
  );

  router.get("/session", authenticate(authService), (req, res) => {
    const session = req.auth!;

    res.status(200).json({
      session: {
        sessionId: session.sessionId,
        userId: session.userId,
        username: session.username,
        expiresAt: session.expiresAt,
        ...(session.role && session.role !== "USER"
          ? { role: session.role }
          : {}),
      },
    });
  });

  router.post(
    "/password/change",
    requireSameOrigin,
    authenticate(authService),
    passwordChangeLimiter,
    async (req, res, next) => {
      const body = passwordChangeSchema.safeParse(req.body);

      if (!body.success) {
        res.status(400).json({ error: "Invalid password change details" });
        return;
      }

      try {
        await authService.changePassword(
          req.auth!.userId,
          body.data.currentPassword,
          body.data.newPassword,
        );

        clearSessionCookie(res);
        res.sendStatus(204);
      } catch (error) {
        if (error instanceof InvalidCurrentPasswordError) {
          res.status(401).json({
            error: "Current password is incorrect",
          });
          return;
        }

        next(error);
      }
    },
  );

  router.post(
    "/password-reset/request",
    requireSameOrigin,
    passwordResetRequestLimiter,
    async (req, res, next) => {
      const body = passwordResetRequestSchema.safeParse(req.body);

      if (!body.success) {
        res.status(400).json({
          error: "Invalid password reset request",
        });
        return;
      }

      try {
        await authService.requestPasswordReset(body.data.email);

        res.status(202).json({
          message:
            "If an account matches this email, password-reset instructions will be sent if delivery is available.",
        });
      } catch (error) {
        if (error instanceof PasswordResetInvalidationError) {
          console.error(
            "SECURITY: password-reset token invalidation could not be confirmed",
          );

          res.status(202).json({
            message:
              "If an account matches this email, password-reset instructions will be sent if delivery is available.",
          });
          return;
        }

        next(error);
      }
    },
  );

  router.post(
    "/password-reset/confirm",
    requireSameOrigin,
    passwordResetConfirmLimiter,
    async (req, res, next) => {
      const body = passwordResetConfirmSchema.safeParse(req.body);

      if (!body.success) {
        res.status(400).json({
          error: "Invalid or expired password reset token",
        });
        return;
      }

      try {
        await authService.confirmPasswordReset(
          body.data.token,
          body.data.newPassword,
        );

        clearSessionCookie(res);
        res.sendStatus(204);
      } catch (error) {
        if (error instanceof InvalidPasswordResetTokenError) {
          res.status(400).json({
            error: "Invalid or expired password reset token",
          });
          return;
        }

        next(error);
      }
    },
  );

  router.post(
    "/account-deletion/request",
    requireSameOrigin,
    authenticate(authService),
    accountDeletionRequestLimiter,
    async (req, res, next) => {
      const body = accountDeletionRequestSchema.safeParse(req.body);

      if (!body.success) {
        res.status(400).json({
          error: "Invalid account deletion request",
        });
        return;
      }

      try {
        const requested = await authService.requestAccountDeletion(
          req.auth!.userId,
          body.data.currentPassword,
        );

        if (!requested) {
          res.status(401).json({
            error: "Current password is incorrect",
          });
          return;
        }

        clearSessionCookie(res);
        res.sendStatus(204);
      } catch (error) {
        if (error instanceof InvalidCurrentPasswordError) {
          res.status(401).json({
            error: "Current password is incorrect",
          });
          return;
        }

        next(error);
      }
    },
  );

  router.post(
    "/account-deletion/cancel",
    requireSameOrigin,
    accountDeletionCancelLimiter,
    async (req, res, next) => {
      const body = accountDeletionCancelSchema.safeParse(req.body);

      if (!body.success) {
        res.status(400).json({
          error: "Invalid cancellation request",
        });
        return;
      }

      try {
        await authService.cancelAccountDeletion(
          body.data.email,
          body.data.password,
        );

        res.status(202).json({
          message:
            "If this pending account is eligible, its deletion request has been cancelled. Please log in again.",
        });
      } catch (error) {
        next(error);
      }
    },
  );

  return router;
}
