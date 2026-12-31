import { Prisma, type PrismaClient } from '@prisma/client';
import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { authenticate } from '../../middleware/authenticate';
import { requireSameOrigin } from '../../middleware/csrf';
import type { AuthService } from '../auth/auth.service';

const createSchema = z.object({ userId: z.string().min(1).max(64) });
const messageSchema = z.object({ content: z.string().trim().min(1).max(2000) });

export function conversationsRouter(db: PrismaClient, authService: AuthService) {
  const router = Router();
  const messageLimiter = rateLimit({ windowMs: 60_000, limit: 60 });
  router.use(authenticate(authService));

  router.get('/', async (req, res) => {
    const userId = req.auth!.userId;
    const rows = await db.conversation.findMany({
      where: { participants: { some: { userId } } },
      include: {
        participants: { include: { user: { select: { id: true, username: true } } } },
        messages: { orderBy: { createdAt: 'desc' }, take: 1 },
      },
      orderBy: { updatedAt: 'desc' },
      take: 100,
    });
    const results = await Promise.all(rows.map(async (conversation) => {
      const ownParticipant = conversation.participants.find((participant) => participant.userId === userId)!;
      const other = conversation.participants.find((participant) => participant.userId !== userId);
      const unread = await db.message.count({ where: { conversationId: conversation.id, senderId: { not: userId }, createdAt: { gt: ownParticipant.lastReadAt } } });
      const last = conversation.messages[0];
      return {
        id: conversation.id,
        name: other?.user.username ?? 'Conversation',
        username: other?.user.username ?? '',
        userId: other?.user.id ?? '',
        preview: last?.content ?? '',
        lastMessageAt: last?.createdAt ?? conversation.updatedAt,
        unread,
      };
    }));
    res.json(results);
  });

  router.post('/', requireSameOrigin, async (req, res, next) => {
    const parsed = createSchema.safeParse(req.body);
    if (!parsed.success || parsed.data.userId === req.auth!.userId) {
      res.status(400).json({ error: 'Choose another registered user' });
      return;
    }
    const userId = req.auth!.userId;
    const otherId = parsed.data.userId;
    const user = await db.user.findFirst({ where: { id: otherId, accountStatus: 'ACTIVE' }, select: { id: true } });
    if (!user) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    const directKey = [userId, otherId].sort().join(':');
    try {
      const conversation = await db.$transaction(async (tx) => {
        const existing = await tx.conversation.findUnique({ where: { directKey }, select: { id: true } });
        if (existing) return existing;
        return tx.conversation.create({
          data: {
            directKey,
            participants: { create: [{ userId }, { userId: otherId }] },
          },
          select: { id: true },
        });
      });
      res.status(200).json(conversation);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        const existing = await db.conversation.findUnique({ where: { directKey }, select: { id: true } });
        if (existing) { res.status(200).json(existing); return; }
      }
      next(error);
    }
  });

  router.get('/:conversationId/messages', async (req, res) => {
    const conversationId = String(req.params.conversationId);
    const userId = req.auth!.userId;
    const participant = await db.conversationParticipant.findUnique({ where: { conversationId_userId: { conversationId, userId } } });
    if (!participant) { res.sendStatus(404); return; }
    const messages = await db.message.findMany({
      where: { conversationId },
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: { sender: { select: { username: true } } },
    });
    await db.conversationParticipant.update({ where: { conversationId_userId: { conversationId, userId } }, data: { lastReadAt: new Date() } });
    res.json(messages.reverse().map((message) => ({
      id: message.id,
      sender: message.sender.username,
      content: message.content,
      sentAt: message.createdAt,
      own: message.senderId === userId,
      status: message.senderId === userId ? 'sent' : undefined,
    })));
  });

  router.post('/:conversationId/messages', requireSameOrigin, messageLimiter, async (req, res) => {
    const parsed = messageSchema.safeParse(req.body);
    if (!parsed.success) { res.status(400).json({ error: 'Message must be 1 to 2000 characters' }); return; }
    const conversationId = String(req.params.conversationId);
    const userId = req.auth!.userId;
    const participant = await db.conversationParticipant.findUnique({ where: { conversationId_userId: { conversationId, userId } }, select: { userId: true } });
    if (!participant) { res.sendStatus(404); return; }
    const message = await db.$transaction(async (tx) => {
      const created = await tx.message.create({
        data: { conversationId, senderId: userId, content: parsed.data.content },
        include: { sender: { select: { username: true } } },
      });
      await tx.conversation.update({ where: { id: conversationId }, data: { updatedAt: created.createdAt } });
      await tx.conversationParticipant.update({ where: { conversationId_userId: { conversationId, userId } }, data: { lastReadAt: created.createdAt } });
      return created;
    });
    res.status(201).json({ id: message.id, sender: message.sender.username, content: message.content, sentAt: message.createdAt, own: true, status: 'sent' });
  });

  return router;
}
