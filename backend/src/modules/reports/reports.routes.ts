import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { prisma } from "../../config/db.js";
import { requireAuth, requireRole } from "../../middleware/auth.js";
import { reportLimiter } from "../../middleware/rateLimit.js";
import { recordAuditLog } from "../audit/audit.service.js";

const createReportSchema = z
  .object({
    reportedUserId: z.string().min(1).optional(),
    messageId: z.string().min(1).optional(),
    reason: z.string().trim().min(3).max(120),
    details: z.string().trim().max(2000).optional(),
  })
  .superRefine((data, ctx) => {
    if (!data.reportedUserId && !data.messageId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Provide either reportedUserId or messageId",
      });
    }
  });

const listReportsSchema = z.object({
  status: z.enum(["OPEN", "REVIEWING", "RESOLVED", "DISMISSED"]).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

const updateReportStatusSchema = z.object({
  status: z.enum(["OPEN", "REVIEWING", "RESOLVED", "DISMISSED"]),
});

const reportInclude = {
  reporter: { select: { id: true, username: true, displayName: true } },
  reportedUser: { select: { id: true, username: true, displayName: true } },
  message: {
    select: {
      id: true,
      conversationId: true,
      content: true,
      deletedAt: true,
      createdAt: true,
    },
  },
} as const;

export const reportsRouter = Router();
reportsRouter.use(requireAuth);

reportsRouter.post("/", reportLimiter, async (req: Request, res: Response) => {
  const parsed = createReportSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid report payload", details: parsed.error.flatten() });
    return;
  }

  const callerId = req.user!.sub;
  let { reportedUserId } = parsed.data;
  const { messageId, reason, details } = parsed.data;

  if (reportedUserId === callerId) {
    res.status(400).json({ error: "You cannot report yourself" });
    return;
  }

  if (messageId) {
    const message = await prisma.message.findUnique({
      where: { id: messageId },
      select: { id: true, senderId: true },
    });
    if (!message) {
      res.status(404).json({ error: "Message not found" });
      return;
    }
    if (!reportedUserId) {
      reportedUserId = message.senderId;
    }
  }

  if (reportedUserId) {
    const targetUser = await prisma.user.findUnique({
      where: { id: reportedUserId },
      select: { id: true },
    });
    if (!targetUser) {
      res.status(404).json({ error: "Reported user not found" });
      return;
    }
  }

  const report = await prisma.report.create({
    data: {
      reporterId: callerId,
      reportedUserId: reportedUserId ?? null,
      messageId: messageId ?? null,
      reason,
      details: details ?? null,
    },
    include: reportInclude,
  });

  await recordAuditLog({
    actorId: callerId,
    action: "report.created",
    targetType: "Report",
    targetId: report.id,
    metadata: { reason, reportedUserId: report.reportedUserId, messageId: report.messageId },
  });

  res.status(201).json({ report });
});

reportsRouter.get("/mine", async (req: Request, res: Response) => {
  const reports = await prisma.report.findMany({
    where: { reporterId: req.user!.sub },
    include: reportInclude,
    orderBy: { createdAt: "desc" },
  });

  res.status(200).json({ reports });
});

reportsRouter.get("/", requireRole("MODERATOR", "ADMIN"), async (req: Request, res: Response) => {
  const parsed = listReportsSchema.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid query parameters", details: parsed.error.flatten() });
    return;
  }

  const { status, limit } = parsed.data;
  const reports = await prisma.report.findMany({
    where: status ? { status } : undefined,
    include: reportInclude,
    orderBy: { createdAt: "desc" },
    take: limit,
  });

  res.status(200).json({ reports });
});

reportsRouter.patch(
  "/:id",
  requireRole("MODERATOR", "ADMIN"),
  async (req: Request, res: Response) => {
    const parsed = updateReportStatusSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid status", details: parsed.error.flatten() });
      return;
    }

    const reportId = String(req.params.id);
    const existing = await prisma.report.findUnique({
      where: { id: reportId },
      select: { id: true },
    });

    if (!existing) {
      res.status(404).json({ error: "Report not found" });
      return;
    }

    const { status } = parsed.data;
    const isFinal = status === "RESOLVED" || status === "DISMISSED";

    const report = await prisma.report.update({
      where: { id: reportId },
      data: {
        status,
        resolvedAt: isFinal ? new Date() : null,
      },
      include: reportInclude,
    });

    await recordAuditLog({
      actorId: req.user!.sub,
      action: "report.status_updated",
      targetType: "Report",
      targetId: report.id,
      metadata: { status },
    });

    res.status(200).json({ report });
  },
);
