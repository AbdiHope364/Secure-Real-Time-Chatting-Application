import express from 'express';
import request from 'supertest';
import { expect, test, vi } from 'vitest';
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
    const app = express();
    app.use((req, _res, next) => {
        Object.assign(req, { userId: req.get('x-test-user') });
        next();
    });
    app.use('/api/users', searchRouter({ user: { findMany } }, async () => ['blocked']));
    return { app, findMany };
}

test('requires login', async () => {
    const { app } = setup();
    const res = await request(app).get('/api/users/search?q=abel');
    expect(res.status).toBe(401);
});

test('rejects a short search', async () => {
    const { app, findMany } = setup();
    const res = await request(app).get('/api/users/search?q=ab').set('x-test-user', 'me');
    expect(res.status).toBe(400);
    expect(findMany).not.toHaveBeenCalled();
});

test('returns no email or hidden name', async () => {
    const { app } = setup();
    const res = await request(app).get('/api/users/search?q=abel').set('x-test-user', 'me');
    expect(res.body).toEqual([{ id: 'other', username: 'abel' }]);
});

test('excludes blocked users and requires opt-in for names', async () => {
    const { app, findMany } = setup();
    await request(app).get('/api/users/search?q=abel').set('x-test-user', 'me');
    const { where } = findMany.mock.calls[0][0];
    expect(where.id.notIn).toEqual(['me', 'blocked']);
    expect(where.OR[1].privacy).toEqual({ is: { searchableByName: true } });
});