import express from 'express';
import request from 'supertest';
import { expect, test, vi } from 'vitest';
import { env } from '../src/config/env';
import type { AuthService } from '../src/modules/auth/auth.service';
import { searchRouter } from '../src/modules/users/search.routes';

const found = {
    id: 'other',
    username: 'abel',
    fullName: 'Abel Private',
    email: 'abel@example.com',
    privacy: { searchableByName: false },
};

function setup() {
    const findMany = vi.fn(async (_args: any) => [found]);
    const authService = {
        validateSession: vi.fn(async (userId: string) => ({
            sessionId: 'test-session',
            userId,
            username: userId,
            expiresAt: new Date(Date.now() + 60_000),
        })),
    } as unknown as AuthService;
    const app = express();
    app.use('/api/users', searchRouter({ user: { findMany } }, async () => ['blocked'], authService));
    return { app, findMany };
}

test('requires login', async () => {
    const { app } = setup();
    const res = await request(app).get('/api/users/search?q=abel');
    expect(res.status).toBe(401);
});

test('returns the default user list for a short search', async () => {
    const { app, findMany } = setup();
    const res = await request(app).get('/api/users/search?q=ab').set('Cookie', `${env.SESSION_COOKIE_NAME}=me`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual([{ id: 'other', username: 'abel' }]);
    expect(findMany).toHaveBeenCalledOnce();

    const [call] = findMany.mock.calls;
    expect(call?.[0].where).not.toHaveProperty('OR');
    expect(call?.[0].take).toBe(50);
});

test('returns the default user list when no query is supplied', async () => {
    const { app, findMany } = setup();
    const res = await request(app).get('/api/users/search').set('Cookie', `${env.SESSION_COOKIE_NAME}=me`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual([{ id: 'other', username: 'abel' }]);
    expect(findMany).toHaveBeenCalledOnce();
});

test('returns no email or hidden name', async () => {
    const { app } = setup();
    const res = await request(app).get('/api/users/search?q=abel').set('Cookie', `${env.SESSION_COOKIE_NAME}=me`);
    expect(res.body).toEqual([{ id: 'other', username: 'abel' }]);
});

test('excludes blocked users and requires opt-in for names', async () => {
    const { app, findMany } = setup();
    await request(app).get('/api/users/search?q=abel').set('Cookie', `${env.SESSION_COOKIE_NAME}=me`);
    const [findManyCall] = findMany.mock.calls;
    expect(findManyCall).toBeDefined();
    if (!findManyCall) throw new Error("Expected user search to query the database");
    const { where } = findManyCall[0];
    expect(where.id.notIn).toEqual(['me', 'blocked']);
    expect(where.role).toEqual({ not: 'ADMIN' });
    expect(where.OR[1].privacy).toEqual({ is: { searchableByName: true } });
});