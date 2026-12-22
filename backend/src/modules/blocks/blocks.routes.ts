import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { prisma } from "../../config/db.js";
import { requireAuth } from "../../middleware/auth.js";

const userIdParamSchema = z.object({
  userId: z.string().min(1),
});

export async function isBlockedBetween(userA: string, userB: string): Promise<boolean> {
  const block = await prisma.block.findFirst({
    where: {
      OR: [
        { blockerId: userA, blockedId: userB },
        { blockerId: userB, blockedId: userA },
      ],
    },
    select: { id: true },
  });
  return Boolean(block);
}

export const blocksRouter = Router();
blocksRouter.use(requireAuth);

blocksRouter.get("/", async (req: Request, res: Response) => {
  const blocks = await prisma.block.findMany({
    where: { blockerId: req.user!.sub },
    select: {
      id: true,
      blockedId: true,
      createdAt: true,
      blocked: {
        select: {
          id: true,
          username: true,
          displayName: true,
        },
      },
    },
    orderBy: { createdAt: "desc" },
  });

  res.status(200).json({ blocks });
});

blocksRouter.post("/:userId", async (req: Request, res: Response) => {
  const parsed = userIdParamSchema.safeParse(req.params);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid userId" });
    return;
  }

  const targetId = parsed.data.userId;
  const callerId = req.user!.sub;

  if (targetId === callerId) {
    res.status(400).json({ error: "You cannot block yourself" });
    return;
  }

  const target = await prisma.user.findFirst({
    where: { id: targetId, isActive: true, deletedAt: null },
    select: { id: true },
  });
  if (!target) {
    res.status(404).json({ error: "User not found" });
    return;
  }

  const block = await prisma.block.upsert({
    where: { blockerId_blockedId: { blockerId: callerId, blockedId: targetId } },
    update: {},
    create: { blockerId: callerId, blockedId: targetId },
    select: {
      id: true,
      blockerId: true,
      blockedId: true,
      createdAt: true,
    },
  });

  res.status(201).json({ block });
});

blocksRouter.delete("/:userId", async (req: Request, res: Response) => {
  const parsed = userIdParamSchema.safeParse(req.params);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid userId" });
    return;
  }

  await prisma.block.deleteMany({
    where: {
      blockerId: req.user!.sub,
      blockedId: parsed.data.userId,
    },
  });

  res.status(204).send();
});
