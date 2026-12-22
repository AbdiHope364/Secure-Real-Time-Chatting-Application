import { Router, type Request, type Response } from "express";
import { prisma } from "../../config/db.js";
import { requireAuth } from "../../middleware/auth.js";
import { recordAuditLog } from "../audit/audit.service.js";

export const sessionsRouter = Router();
sessionsRouter.use(requireAuth);

sessionsRouter.get("/", async (req: Request, res: Response) => {
  const sessions = await prisma.session.findMany({
    where: {
      userId: req.user!.sub,
      revokedAt: null,
      expiresAt: { gt: new Date() },
    },
    select: {
      id: true,
      userAgent: true,
      ipAddress: true,
      expiresAt: true,
      createdAt: true,
    },
    orderBy: { createdAt: "desc" },
  });

  res.status(200).json({ sessions });
});

sessionsRouter.delete("/", async (req: Request, res: Response) => {
  const callerId = req.user!.sub;
  const result = await prisma.session.updateMany({
    where: {
      userId: callerId,
      revokedAt: null,
    },
    data: { revokedAt: new Date() },
  });

  await recordAuditLog({
    actorId: callerId,
    action: "sessions.revoke_all",
    targetType: "User",
    targetId: callerId,
    metadata: { revokedCount: result.count },
  });

  res.status(204).send();
});

sessionsRouter.delete("/:id", async (req: Request, res: Response) => {
  const sessionId = String(req.params.id);
  const callerId = req.user!.sub;

  const updated = await prisma.session.updateMany({
    where: {
      id: sessionId,
      userId: callerId,
      revokedAt: null,
    },
    data: { revokedAt: new Date() },
  });

  if (updated.count === 0) {
    res.status(404).json({ error: "Active session not found" });
    return;
  }

  await recordAuditLog({
    actorId: callerId,
    action: "session.revoked",
    targetType: "Session",
    targetId: sessionId,
  });

  res.status(204).send();
});
