import express from 'express';
import request from 'supertest';
import { expect, test, vi } from 'vitest';
import { env } from '../src/config/env';
import { usersRouter } from '../src/modules/users/users.routes';

const cookie = `${env.SESSION_COOKIE_NAME}=test-token`;

const other = {
    id: 'other',
    username: 'abel',
    fullName: 'Abel Private',
    profile: { bio: 'secret' },
    privacy: null,
};

function setup(blocked: string[] = []) {
    const db = {
        user: {
            findUnique: vi.fn(async () => other),
            findFirst: vi.fn(async () => other),
            update: vi.fn(async () => other),
        },
    };
    const authService = { validateSession: vi.fn(async () => ({ userId: 'me' })) };
    const app = express();
    app.use(express.json());
    app.use('/api/users', usersRouter(db, async () => blocked, authService as any));
    return { app, db };
}

test('requires login', async () => {
    const { app } = setup();
    const res = await request(app).get('/api/users/other');
    expect(res.status).toBe(401);
});

test('hides private details from strangers', async () => {
    const { app } = setup();
    const res = await request(app).get('/api/users/other').set('Cookie', cookie);
    expect(res.body).toEqual({ id: 'other', username: 'abel' });
});

test('hides blocked users', async () => {
    const { app } = setup(['other']);
    const res = await request(app).get('/api/users/other').set('Cookie', cookie);
    expect(res.status).toBe(404);
});

test('refuses to change the email', async () => {
    const { app, db } = setup();
    const res = await request(app)
        .patch('/api/users/me')
        .set('Cookie', cookie)
        .set('Origin', env.APP_ORIGIN)
        .send({ email: 'new@example.com' });
    expect(res.status).toBe(400);
    expect(db.user.update).not.toHaveBeenCalled();
});

test('updates only the logged-in user', async () => {
    const { app, db } = setup();
    await request(app)
        .patch('/api/users/me')
        .set('Cookie', cookie)
        .set('Origin', env.APP_ORIGIN)
        .send({ bio: 'Hello' });
    expect(db.user.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'me' } }));
});

test('refuses changes from another website', async () => {
    const { app, db } = setup();
    const res = await request(app)
        .patch('/api/users/me')
        .set('Cookie', cookie)
        .set('Origin', 'https://evil.example')
        .send({ bio: 'Hacked' });
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(db.user.update).not.toHaveBeenCalled();
});