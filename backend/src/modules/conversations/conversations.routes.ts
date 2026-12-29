import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { prisma } from "../../config/db.js";
import { requireAuth } from "../../middleware/auth.js";
import { isBlockedBetween } from "../blocks/blocks.routes.js";

const createConversationSchema = z
  .object({
    isGroup: z.boolean().default(false),
    title: z.string().trim().min(1).max(100).optional(),
    memberIds: z.array(z.string().min(1)).min(1).max(50),
  })
  .superRefine((data, ctx) => {
    if (data.isGroup && !data.title) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["title"],
        message: "Group conversations require a title",
      });
    }
  });

const conversationInclude = {
  members: {
    select: {
      userId: true,
      role: true,
      lastReadAt: true,
      joinedAt: true,
      user: {
        select: {
          id: true,
          username: true,
          displayName: true,
        },
      },
    },
  },
  messages: {
    orderBy: { createdAt: "desc" as const },
    take: 1,
    select: {
      id: true,
      senderId: true,
      content: true,
      editedAt: true,
      deletedAt: true,
      createdAt: true,
    },
  },
};

export const conversationsRouter = Router();
conversationsRouter.use(requireAuth);

conversationsRouter.get("/", async (req: Request, res: Response) => {
  const callerId = req.user!.sub;
  const conversations = await prisma.conversation.findMany({
    where: {
      members: {
        some: { userId: callerId },
      },
    },
    include: conversationInclude,
    orderBy: { updatedAt: "desc" },
  });

  const withUnread = await Promise.all(
    conversations.map(async (conv) => {
      const membership = conv.members.find((m) => m.userId === callerId);
      const unreadCount = await prisma.message.count({
        where: {
          conversationId: conv.id,
          senderId: { not: callerId },
          deletedAt: null,
          ...(membership?.lastReadAt ? { createdAt: { gt: membership.lastReadAt } } : {}),
        },
      });
      return { ...conv, unreadCount };
    }),
  );

  res.status(200).json({ conversations: withUnread });
});

conversationsRouter.post("/", async (req: Request, res: Response) => {
  const parsed = createConversationSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid input", details: parsed.error.flatten() });
    return;
  }

  const callerId = req.user!.sub;
  const otherMemberIds = Array.from(new Set(parsed.data.memberIds.filter((id) => id !== callerId)));

  if (otherMemberIds.length === 0) {
    res.status(400).json({ error: "Conversation must include at least one other user" });
    return;
  }

  if (!parsed.data.isGroup && otherMemberIds.length !== 1) {
    res.status(400).json({ error: "Direct conversations must have exactly one other member" });
    return;
  }

  const foundUsers = await prisma.user.findMany({
    where: {
      id: { in: otherMemberIds },
      isActive: true,
      deletedAt: null,
    },
    select: { id: true },
  });

  if (foundUsers.length !== otherMemberIds.length) {
    res.status(404).json({ error: "One or more users were not found" });
    return;
  }

  if (!parsed.data.isGroup) {
    const otherUserId = otherMemberIds[0]!;
    if (await isBlockedBetween(callerId, otherUserId)) {
      res.status(403).json({ error: "Cannot start conversation with a blocked user" });
      return;
    }

    const existing = await prisma.conversation.findFirst({
      where: {
        isGroup: false,
        AND: [
          { members: { some: { userId: callerId } } },
          { members: { some: { userId: otherUserId } } },
        ],
      },
      include: conversationInclude,
    });

    if (existing) {
      const membership = existing.members.find((m) => m.userId === callerId);
      const unreadCount = await prisma.message.count({
        where: {
          conversationId: existing.id,
          senderId: { not: callerId },
          deletedAt: null,
          ...(membership?.lastReadAt ? { createdAt: { gt: membership.lastReadAt } } : {}),
        },
      });
      res.status(200).json({ conversation: { ...existing, unreadCount } });
      return;
    }
  }

  const conversation = await prisma.conversation.create({
    data: {
      isGroup: parsed.data.isGroup,
      title: parsed.data.isGroup ? parsed.data.title : null,
      members: {
        create: [
          { userId: callerId, role: "OWNER" },
          ...otherMemberIds.map((userId) => ({ userId, role: "MEMBER" as const })),
        ],
      },
    },
    include: conversationInclude,
  });

  res.status(201).json({ conversation: { ...conversation, unreadCount: 0 } });
});

conversationsRouter.get("/:id", async (req: Request, res: Response) => {
  const conversationId = String(req.params.id);
  const callerId = req.user!.sub;

  const conversation = await prisma.conversation.findUnique({
    where: { id: conversationId },
    include: conversationInclude,
  });

  if (!conversation) {
    res.status(404).json({ error: "Conversation not found" });
    return;
  }

  const isMember = conversation.members.some((m) => m.userId === callerId);
  if (!isMember) {
    res.status(403).json({ error: "Forbidden" });
    return;
  }

  res.status(200).json({ conversation });
});

conversationsRouter.post("/:id/read", async (req: Request, res: Response) => {
  const conversationId = String(req.params.id);
  const callerId = req.user!.sub;

  const updated = await prisma.conversationMember.updateMany({
    where: { conversationId, userId: callerId },
    data: { lastReadAt: new Date() },
  });

  if (updated.count === 0) {
    res.status(404).json({ error: "Conversation membership not found" });
    return;
  }

  res.status(200).json({ ok: true });
});
