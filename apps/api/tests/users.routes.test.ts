import express from 'express';
import request from 'supertest';
import { expect, test, vi } from 'vitest';
import { usersRouter } from '../src/modules/users/users.routes';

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
            update: vi.fn(async () => other),
        },
    };
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
        Object.assign(req, { userId: req.get('x-test-user') });
        next();
    });
    app.use('/api/users', usersRouter(db, async () => blocked));
    return { app, db };
}

test('requires login', async () => {
    const { app } = setup();
    const res = await request(app).get('/api/users/other');
    expect(res.status).toBe(401);
});

test('hides private details from strangers', async () => {
    const { app } = setup();
    const res = await request(app).get('/api/users/other').set('x-test-user', 'me');
    expect(res.body).toEqual({ id: 'other', username: 'abel' });
});

test('hides blocked users', async () => {
    const { app } = setup(['other']);
    const res = await request(app).get('/api/users/other').set('x-test-user', 'me');
    expect(res.status).toBe(404);
});

test('refuses to change the email', async () => {
    const { app, db } = setup();
    const res = await request(app)
        .patch('/api/users/me')
        .set('x-test-user', 'me')
        .send({ email: 'new@example.com' });
    expect(res.status).toBe(400);
    expect(db.user.update).not.toHaveBeenCalled();
});

test('updates only the logged-in user', async () => {
    const { app, db } = setup();
    await request(app).patch('/api/users/me').set('x-test-user', 'me').send({ bio: 'Hello' });
    expect(db.user.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'me' } }));
});