import express from 'express';
import request from 'supertest';
import { expect, test, vi } from 'vitest';
import { env } from '../src/config/env';
import { searchRouter } from '../src/modules/users/search.routes';

const cookie = `${env.SESSION_COOKIE_NAME}=test-token`;

const found = {
    id: 'other',
    username: 'abel',
    fullName: 'Abel Private',
    email: 'abel@example.com',
    privacy: { searchableByName: false },
};

function setup() {
    const findMany = vi.fn(async (_args: any) => [found]);
    const authService = { validateSession: vi.fn(async () => ({ userId: 'me' })) };
    const app = express();
    app.use('/api/users', searchRouter({ user: { findMany } }, async () => ['blocked'], authService as any));
    return { app, findMany };
}

test('requires login', async () => {
    const { app } = setup();
    const res = await request(app).get('/api/users/search?q=abel');
    expect(res.status).toBe(401);
});

test('rejects a short search', async () => {
    const { app, findMany } = setup();
    const res = await request(app).get('/api/users/search?q=ab').set('Cookie', cookie);
    expect(res.status).toBe(400);
    expect(findMany).not.toHaveBeenCalled();
});

test('returns no email or hidden name', async () => {
    const { app } = setup();
    const res = await request(app).get('/api/users/search?q=abel').set('Cookie', cookie);
    expect(res.body).toEqual([{ id: 'other', username: 'abel' }]);
});

test('excludes blocked users and requires opt-in for names', async () => {
    const { app, findMany } = setup();
    await request(app).get('/api/users/search?q=abel').set('Cookie', cookie);
    expect(findMany).toHaveBeenCalledTimes(1);
    const firstCall = findMany.mock.calls[0];
    if (!firstCall) {
        throw new Error('Expected findMany to be called');
    }
    const { where } = firstCall[0];
    expect(where.accountStatus).toBe('ACTIVE');
    expect(where.id.notIn).toEqual(['me', 'blocked']);
    expect(where.OR[1].privacy).toEqual({ is: { searchableByName: true } });
});