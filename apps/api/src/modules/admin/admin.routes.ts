import { AccountStatus, UserRole } from "@prisma/client";
import {
  suspendUserSchema,
  updatePlatformSettingsSchema,
  updateUserRoleSchema,
} from "@securechat/shared";
import { Router, type NextFunction, type Request, type Response } from "express";
import { z } from "zod";
import { authenticate } from "../../middleware/authenticate";
import { requireRole } from "../../middleware/authorize";
import { requireSameOrigin } from "../../middleware/csrf";
import type { AuthService } from "../auth/auth.service";
import {
  AdminConflictError,
  AdminNotFoundError,
  AdminService,
  AdminValidationError,
} from "./admin.service";

const idSchema = z.string().cuid();
const reservationSchema = z.string().trim().toLowerCase().min(1).max(64);
const paginationQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

const usersQuerySchema = paginationQuerySchema.extend({
  role: z.nativeEnum(UserRole).optional(),
  status: z.nativeEnum(AccountStatus).optional(),
}).strict();

const auditQuerySchema = paginationQuerySchema.extend({
  action: z.string().trim().max(80).optional(),
  targetType: z.string().trim().max(40).optional(),
}).strict();

function actorFrom(req: Request) {
  return { userId: req.auth!.userId, username: req.auth!.username };
}

function handleAdminError(error: unknown, res: Response, next: NextFunction) {
  if (error instanceof AdminNotFoundError) {
    res.status(404).json({ error: error.message || "Resource not found" });
    return;
  }
  if (error instanceof AdminConflictError) {
    res.status(409).json({ error: error.message || "Operation conflicts with current state" });
    return;
  }
  if (error instanceof AdminValidationError) {
    res.status(400).json({ error: error.message || "Invalid request" });
    return;
  }
  next(error);
}

export function adminRouter(service: AdminService, authService: AuthService) {
  const router = Router();
  router.use(authenticate(authService), requireRole(UserRole.ADMIN));

  router.get("/overview", async (_req, res, next) => {
    try {
      res.status(200).json(await service.getOverview());
    } catch (error) {
      next(error);
    }
  });

  router.get("/users", async (req, res, next) => {
    const query = usersQuerySchema.safeParse(req.query);
    if (!query.success) {
      res.status(400).json({ error: "Invalid user query parameters" });
      return;
    }
    try {
      res.status(200).json(await service.listUsers(query.data));
    } catch (error) {
      next(error);
    }
  });

  router.get("/users/:userId", async (req, res, next) => {
    const userId = idSchema.safeParse(req.params.userId);
    if (!userId.success) {
      res.status(400).json({ error: "Invalid user ID" });
      return;
    }
    try {
      res.status(200).json(await service.getUserDetails(userId.data));
    } catch (error) {
      handleAdminError(error, res, next);
    }
  });

  router.patch("/users/:userId/role", requireSameOrigin, async (req, res, next) => {
    const userId = idSchema.safeParse(req.params.userId);
    const body = updateUserRoleSchema.safeParse(req.body);
    if (!userId.success || !body.success) {
      res.status(400).json({ error: "Invalid user role update" });
      return;
    }
    try {
      res.status(200).json({ user: await service.updateUserRole(actorFrom(req), userId.data, body.data.role) });
    } catch (error) {
      handleAdminError(error, res, next);
    }
  });

  router.post("/users/:userId/suspend", requireSameOrigin, async (req, res, next) => {
    const userId = idSchema.safeParse(req.params.userId);
    const body = suspendUserSchema.safeParse(req.body);
    if (!userId.success || !body.success) {
      res.status(400).json({ error: "Suspension reason (3–240 characters) is required" });
      return;
    }
    try {
      res.status(200).json({ user: await service.suspendUser(actorFrom(req), userId.data, body.data.reason) });
    } catch (error) {
      handleAdminError(error, res, next);
    }
  });

  router.post("/users/:userId/unsuspend", requireSameOrigin, async (req, res, next) => {
    const userId = idSchema.safeParse(req.params.userId);
    if (!userId.success) {
      res.status(400).json({ error: "Invalid user ID" });
      return;
    }
    try {
      res.status(200).json({ user: await service.unsuspendUser(actorFrom(req), userId.data) });
    } catch (error) {
      handleAdminError(error, res, next);
    }
  });

  router.post("/users/:userId/cancel-deletion", requireSameOrigin, async (req, res, next) => {
    const userId = idSchema.safeParse(req.params.userId);
    if (!userId.success) {
      res.status(400).json({ error: "Invalid user ID" });
      return;
    }
    try {
      res.status(200).json({ user: await service.cancelUserDeletion(actorFrom(req), userId.data) });
    } catch (error) {
      handleAdminError(error, res, next);
    }
  });

  router.post("/users/:userId/sessions/revoke-all", requireSameOrigin, async (req, res, next) => {
    const userId = idSchema.safeParse(req.params.userId);
    if (!userId.success) {
      res.status(400).json({ error: "Invalid user ID" });
      return;
    }
    try {
      res.status(200).json(await service.revokeAllUserSessions(actorFrom(req), userId.data));
    } catch (error) {
      handleAdminError(error, res, next);
    }
  });

  router.delete("/users/:userId/sessions/:sessionId", requireSameOrigin, async (req, res, next) => {
    const userId = idSchema.safeParse(req.params.userId);
    const sessionId = idSchema.safeParse(req.params.sessionId);
    if (!userId.success || !sessionId.success) {
      res.status(400).json({ error: "Invalid session reference" });
      return;
    }
    try {
      await service.revokeSession(actorFrom(req), sessionId.data, userId.data);
      res.sendStatus(204);
    } catch (error) {
      handleAdminError(error, res, next);
    }
  });

  router.delete("/users/:userId/avatar", requireSameOrigin, async (req, res, next) => {
    const userId = idSchema.safeParse(req.params.userId);
    if (!userId.success) {
      res.status(400).json({ error: "Invalid user ID" });
      return;
    }
    try {
      await service.deleteUserAvatar(actorFrom(req), userId.data);
      res.sendStatus(204);
    } catch (error) {
      handleAdminError(error, res, next);
    }
  });

  router.delete("/users/:userId", requireSameOrigin, async (req, res, next) => {
    const userId = idSchema.safeParse(req.params.userId);
    if (!userId.success) {
      res.status(400).json({ error: "Invalid user ID" });
      return;
    }
    try {
      await service.deleteUserAccount(actorFrom(req), userId.data);
      res.sendStatus(204);
    } catch (error) {
      handleAdminError(error, res, next);
    }
  });

  router.get("/sessions", async (req, res, next) => {
    const query = paginationQuerySchema.strict().safeParse(req.query);
    if (!query.success) {
      res.status(400).json({ error: "Invalid session query parameters" });
      return;
    }
    try {
      res.status(200).json(await service.listActiveSessions(query.data));
    } catch (error) {
      next(error);
    }
  });

  router.delete("/sessions/:sessionId", requireSameOrigin, async (req, res, next) => {
    const sessionId = idSchema.safeParse(req.params.sessionId);
    if (!sessionId.success) {
      res.status(400).json({ error: "Invalid session ID" });
      return;
    }
    try {
      await service.revokeSession(actorFrom(req), sessionId.data);
      res.sendStatus(204);
    } catch (error) {
      handleAdminError(error, res, next);
    }
  });

  router.post("/maintenance/purge-expired-sessions", requireSameOrigin, async (req, res, next) => {
    try {
      res.status(200).json(await service.purgeExpiredSessions(actorFrom(req)));
    } catch (error) {
      next(error);
    }
  });

  router.post("/maintenance/revoke-non-admin-sessions", requireSameOrigin, async (req, res, next) => {
    try {
      res.status(200).json(await service.revokeAllNonAdminSessions(actorFrom(req)));
    } catch (error) {
      next(error);
    }
  });

  router.post("/maintenance/purge-expired-reservations", requireSameOrigin, async (req, res, next) => {
    try {
      res.status(200).json(await service.purgeExpiredReservations(actorFrom(req)));
    } catch (error) {
      next(error);
    }
  });

  router.post("/maintenance/finalize-account-deletions", requireSameOrigin, async (req, res, next) => {
    try {
      res.status(200).json(await service.runAccountDeletionFinalizer(actorFrom(req)));
    } catch (error) {
      next(error);
    }
  });

  router.get("/username-reservations", async (req, res, next) => {
    const query = paginationQuerySchema.strict().safeParse(req.query);
    if (!query.success) {
      res.status(400).json({ error: "Invalid reservation query parameters" });
      return;
    }
    try {
      res.status(200).json(await service.listUsernameReservations(query.data));
    } catch (error) {
      next(error);
    }
  });

  router.delete("/username-reservations/:usernameNormalized", requireSameOrigin, async (req, res, next) => {
    const usernameNormalized = reservationSchema.safeParse(req.params.usernameNormalized);
    if (!usernameNormalized.success) {
      res.status(400).json({ error: "Invalid username reservation" });
      return;
    }
    try {
      await service.releaseUsernameReservation(actorFrom(req), usernameNormalized.data);
      res.sendStatus(204);
    } catch (error) {
      handleAdminError(error, res, next);
    }
  });

  router.get("/settings", async (_req, res, next) => {
    try {
      res.status(200).json({ settings: await service.getPlatformSettings() });
    } catch (error) {
      next(error);
    }
  });

  router.patch("/settings", requireSameOrigin, async (req, res, next) => {
    const body = updatePlatformSettingsSchema.safeParse(req.body);
    if (!body.success) {
      res.status(400).json({ error: "Invalid platform settings" });
      return;
    }
    try {
      res.status(200).json({ settings: await service.updatePlatformSettings(actorFrom(req), body.data) });
    } catch (error) {
      handleAdminError(error, res, next);
    }
  });

  router.get("/audit-logs", async (req, res, next) => {
    const query = auditQuerySchema.safeParse(req.query);
    if (!query.success) {
      res.status(400).json({ error: "Invalid audit log query parameters" });
      return;
    }
    try {
      res.status(200).json(await service.listAuditLogs(query.data));
    } catch (error) {
      next(error);
    }
  });

  return router;
}
