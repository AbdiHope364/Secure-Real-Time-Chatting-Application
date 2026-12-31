import express from 'express';
import request from 'supertest';
import { expect, test, vi } from 'vitest';
import { env } from '../src/config/env';
import type { AuthService } from '../src/modules/auth/auth.service';
import { conversationsRouter } from '../src/modules/conversations/conversations.routes';
import type { PrismaClient } from '@prisma/client';

const cookie = `${env.SESSION_COOKIE_NAME}=me`;
const conversation = { id: 'c1', updatedAt: new Date('2026-12-30T10:00:00Z'), participants: [
  { userId: 'me', lastReadAt: new Date('2026-12-30T09:00:00Z'), user: { id: 'me', username: 'me' } },
  { userId: 'them', lastReadAt: new Date('2026-12-30T09:00:00Z'), user: { id: 'them', username: 'them' } },
], messages: [{ id: 'm1', content: 'Persisted text', createdAt: new Date('2026-12-30T09:30:00Z') }] };

function setup(overrides: Record<string, unknown> = {}) {
  const db = {
    conversation: { findMany: vi.fn(async () => [conversation]), findUnique: vi.fn(async () => null), create: vi.fn(async () => ({ id: 'c1' })), update: vi.fn(async () => ({})), deleteMany: vi.fn(async () => ({ count: 0 })) },
    conversationParticipant: { findUnique: vi.fn(async () => ({ userId: 'me', lastReadAt: new Date(0) })), update: vi.fn(async () => ({})) },
    message: { count: vi.fn(async () => 1), findMany: vi.fn(async () => [{ id: 'm1', senderId: 'them', content: 'Persisted text', createdAt: new Date('2026-12-30T09:30:00Z'), sender: { username: 'them' } }]), create: vi.fn(async () => ({ id: 'm2', senderId: 'me', content: 'Saved message', createdAt: new Date(), sender: { username: 'me' } })) },
    user: { findFirst: vi.fn(async () => ({ id: 'them' })) },
    $transaction: vi.fn(async (operation: (tx: unknown) => unknown) => operation(db)),
    ...overrides,
  };
  const authService = { validateSession: vi.fn(async () => ({ sessionId: 's1', userId: 'me', username: 'me', expiresAt: new Date(Date.now() + 60_000) })) } as unknown as AuthService;
  const app = express();
  app.use(express.json());
  app.use('/api/conversations', conversationsRouter(db as unknown as PrismaClient, authService));
  return { app, db };
}

test('lists persisted conversations and calculated unread messages for the current user', async () => {
  const { app, db } = setup();
  const response = await request(app).get('/api/conversations').set('Cookie', cookie);
  expect(response.status).toBe(200);
  expect(response.body).toEqual([expect.objectContaining({ id: 'c1', name: 'them', preview: 'Persisted text', unread: 1 })]);
  expect(db.conversation.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { participants: { some: { userId: 'me' } } } }));
});

test('finds or creates a direct conversation without allowing self-conversations', async () => {
  const { app, db } = setup();
  const invalid = await request(app).post('/api/conversations').set('Cookie', cookie).set('Origin', env.APP_ORIGIN).send({ userId: 'me' });
  expect(invalid.status).toBe(400);
  expect(db.user.findFirst).not.toHaveBeenCalled();
  const response = await request(app).post('/api/conversations').set('Cookie', cookie).set('Origin', env.APP_ORIGIN).send({ userId: 'them' });
  expect(response.status).toBe(200);
  expect(response.body).toEqual({ id: 'c1' });
});

test('does not expose message history without conversation membership', async () => {
  const { app, db } = setup({ conversationParticipant: { findUnique: vi.fn(async () => null), update: vi.fn() } });
  const response = await request(app).get('/api/conversations/c1/messages').set('Cookie', cookie);
  expect(response.status).toBe(404);
  expect(db.message.findMany).not.toHaveBeenCalled();
});

test('persists a message as the authenticated sender after checking membership', async () => {
  const { app, db } = setup();
  const response = await request(app).post('/api/conversations/c1/messages').set('Cookie', cookie).set('Origin', env.APP_ORIGIN).send({ content: '  Saved message  ' });
  expect(response.status).toBe(201);
  expect(response.body).toEqual(expect.objectContaining({ sender: 'me', content: 'Saved message', own: true }));
  expect(db.message.create).toHaveBeenCalledWith(expect.objectContaining({ data: { conversationId: 'c1', senderId: 'me', content: 'Saved message' } }));
});
