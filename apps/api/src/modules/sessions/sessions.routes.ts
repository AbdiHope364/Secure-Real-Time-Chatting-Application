import { Router } from "express";
import { z } from "zod";
import { authenticate } from "../../middleware/authenticate";
import { requireSameOrigin } from "../../middleware/csrf";
import type { AuthService } from "../auth/auth.service";
import { clearSessionCookie } from "../auth/auth.routes";

const sessionIdSchema = z.string().cuid();

export function sessionsRouter(authService: AuthService) {
  const router = Router();

  router.get("/", authenticate(authService), async (req, res, next) => {
    try {
      const sessions = await authService.listActiveSessions(req.auth!.userId, req.auth!.sessionId);
      res.status(200).json({ sessions });
    } catch (error) {
      next(error);
    }
  });

  router.delete("/:sessionId", requireSameOrigin, authenticate(authService), async (req, res, next) => {
    const sessionId = sessionIdSchema.safeParse(req.params.sessionId);
    if (!sessionId.success) {
      res.status(400).json({ error: "Invalid session" });
      return;
    }

    try {
      await authService.revokeUserSession(req.auth!.userId, sessionId.data);
      if (sessionId.data === req.auth!.sessionId) clearSessionCookie(res);
      res.sendStatus(204);
    } catch (error) {
      next(error);
    }
  });

  return router;
}
