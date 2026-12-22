import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { prisma } from "../../config/db.js";
import { requireAuth, requireRole } from "../../middleware/auth.js";

const listAuditSchema = z.object({
  action: z.string().trim().max(100).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export const auditRouter = Router();
auditRouter.use(requireAuth, requireRole("MODERATOR", "ADMIN"));

auditRouter.get("/", async (req: Request, res: Response) => {
  const parsed = listAuditSchema.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid query parameters", details: parsed.error.flatten() });
    return;
  }

  const { action, limit } = parsed.data;
  const logs = await prisma.auditLog.findMany({
    where: action ? { action } : undefined,
    include: {
      actor: {
        select: {
          id: true,
          username: true,
          displayName: true,
        },
      },
    },
    orderBy: { createdAt: "desc" },
    take: limit,
  });

  res.status(200).json({ logs });
});
