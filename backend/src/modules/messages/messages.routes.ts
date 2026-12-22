import { Router, type Request, type Response } from "express";
import type { Server } from "socket.io";
import { z } from "zod";
import { prisma } from "../../config/db.js";
import { requireAuth } from "../../middleware/auth.js";
import { isBlockedBetween } from "../blocks/blocks.routes.js";

const listMessagesSchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  cursor: z.string().min(1).optional(),
});

const messageContentSchema = z.object({
  content: z.string().trim().min(1).max(4000),
});

const messageSelect = {
  id: true,
  conversationId: true,
  senderId: true,
  content: true,
  editedAt: true,
  deletedAt: true,
  createdAt: true,
  sender: {
    select: {
      id: true,
      username: true,
      displayName: true,
    },
  },
} as const;

export const conversationMessagesRouter = Router({ mergeParams: true });
conversationMessagesRouter.use(requireAuth);

conversationMessagesRouter.get("/", async (req: Request, res: Response) => {
  const conversationId = String(req.params.conversationId);
  const parsed = listMessagesSchema.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid query parameters", details: parsed.error.flatten() });
    return;
  }

  const membership = await prisma.conversationMember.findUnique({
    where: { conversationId_userId: { conversationId, userId: req.user!.sub } },
    select: { id: true },
  });

  if (!membership) {
    res.status(403).json({ error: "Forbidden" });
    return;
  }

  const { limit, cursor } = parsed.data;
  const rows = await prisma.message.findMany({
    where: { conversationId },
    select: messageSelect,
    orderBy: { createdAt: "desc" },
    take: limit + 1,
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
  });

  const hasMore = rows.length > limit;
  const page = hasMore ? rows.slice(0, limit) : rows;
  const nextCursor = hasMore ? page[page.length - 1]?.id ?? null : null;

  res.status(200).json({
    messages: page.reverse(),
    nextCursor,
  });
});

conversationMessagesRouter.post("/", async (req: Request, res: Response) => {
  const conversationId = String(req.params.conversationId);
  const parsed = messageContentSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid message payload", details: parsed.error.flatten() });
    return;
  }

  const callerId = req.user!.sub;
  const conversation = await prisma.conversation.findUnique({
    where: { id: conversationId },
    select: {
      id: true,
      isGroup: true,
      members: { select: { userId: true } },
    },
  });

  if (!conversation) {
    res.status(404).json({ error: "Conversation not found" });
    return;
  }

  if (!conversation.members.some((m) => m.userId === callerId)) {
    res.status(403).json({ error: "Forbidden" });
    return;
  }

  if (!conversation.isGroup) {
    const otherMember = conversation.members.find((m) => m.userId !== callerId);
    if (otherMember && (await isBlockedBetween(callerId, otherMember.userId))) {
      res.status(403).json({ error: "Cannot send message to a blocked user" });
      return;
    }
  }

  const [message] = await prisma.$transaction([
    prisma.message.create({
      data: {
        conversationId,
        senderId: callerId,
        content: parsed.data.content,
      },
      select: messageSelect,
    }),
    prisma.conversation.update({
      where: { id: conversationId },
      data: { updatedAt: new Date() },
      select: { id: true },
    }),
  ]);

  const io = req.app.locals.io as Server | undefined;
  io?.to(`conversation:${conversationId}`).emit("message:new", message);

  res.status(201).json({ message });
});

export const messagesRouter = Router();
messagesRouter.use(requireAuth);

messagesRouter.patch("/:id", async (req: Request, res: Response) => {
  const messageId = String(req.params.id);
  const parsed = messageContentSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid message payload", details: parsed.error.flatten() });
    return;
  }

  const existing = await prisma.message.findUnique({
    where: { id: messageId },
    select: { id: true, senderId: true, conversationId: true, deletedAt: true },
  });

  if (!existing || existing.deletedAt) {
    res.status(404).json({ error: "Message not found" });
    return;
  }

  if (existing.senderId !== req.user!.sub) {
    res.status(403).json({ error: "Only the sender can edit this message" });
    return;
  }

  const message = await prisma.message.update({
    where: { id: messageId },
    data: {
      content: parsed.data.content,
      editedAt: new Date(),
    },
    select: messageSelect,
  });

  const io = req.app.locals.io as Server | undefined;
  io?.to(`conversation:${existing.conversationId}`).emit("message:updated", message);

  res.status(200).json({ message });
});

messagesRouter.delete("/:id", async (req: Request, res: Response) => {
  const messageId = String(req.params.id);

  const existing = await prisma.message.findUnique({
    where: { id: messageId },
    select: { id: true, senderId: true, conversationId: true, deletedAt: true },
  });

  if (!existing || existing.deletedAt) {
    res.status(404).json({ error: "Message not found" });
    return;
  }

  if (existing.senderId !== req.user!.sub) {
    res.status(403).json({ error: "Only the sender can delete this message" });
    return;
  }

  const deletedAt = new Date();
  await prisma.message.update({
    where: { id: messageId },
    data: { content: "", deletedAt },
  });

  const io = req.app.locals.io as Server | undefined;
  io?.to(`conversation:${existing.conversationId}`).emit("message:deleted", {
    id: messageId,
    conversationId: existing.conversationId,
    deletedAt,
  });

  res.status(204).send();
});
