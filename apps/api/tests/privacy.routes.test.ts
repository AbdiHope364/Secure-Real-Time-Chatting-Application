import express from 'express';
import request from 'supertest';
import { expect, test, vi } from 'vitest';
import { env } from '../src/config/env';
import { privacyRouter } from '../src/modules/privacy/privacy.routes';

const cookie = `${env.SESSION_COOKIE_NAME}=test-token`;

function setup() {
    const db = {
        privacySetting: {
            findUnique: vi.fn(async () => null),
            upsert: vi.fn(async () => ({ readReceipts: true })),
        },
    };
    const authService = { validateSession: vi.fn(async () => ({ userId: 'me' })) };
    const app = express();
    app.use(express.json());
    app.use('/api/privacy', privacyRouter(db, authService as any));
    return { app, db };
}

const change = (app: express.Express, body: object, origin: string = env.APP_ORIGIN) =>
    request(app).patch('/api/privacy').set('Cookie', cookie).set('Origin', origin).send(body);

test('requires login', async () => {
    const { app } = setup();
    const res = await request(app).get('/api/privacy');
    expect(res.status).toBe(401);
});

test('gives a new user protective defaults', async () => {
    const { app } = setup();
    const res = await request(app).get('/api/privacy').set('Cookie', cookie);
    expect(res.body).toEqual({
        profileVisibility: 'CONTACTS',
        onlineVisibility: 'NOBODY',
        lastSeen: 'NOBODY',
        messageRequests: 'EVERYONE',
        readReceipts: false,
        searchableByName: false,
    });
});

test('changes only the logged-in user', async () => {
    const { app, db } = setup();
    const res = await change(app, { readReceipts: true });
    expect(res.status).toBe(200);
    expect(db.privacySetting.upsert).toHaveBeenCalledWith({
        where: { userId: 'me' },
        update: { readReceipts: true },
        create: { readReceipts: true, userId: 'me' },
    });
});

test('refuses to change another user', async () => {
    const { app, db } = setup();
    const res = await change(app, { userId: 'other', readReceipts: true });
    expect(res.status).toBe(400);
    expect(db.privacySetting.upsert).not.toHaveBeenCalled();
});

test('rejects an invalid value', async () => {
    const { app, db } = setup();
    const res = await change(app, { lastSeen: 'FRIENDS' });
    expect(res.status).toBe(400);
    expect(db.privacySetting.upsert).not.toHaveBeenCalled();
});

test('refuses changes from another website', async () => {
    const { app, db } = setup();
    const res = await change(app, { readReceipts: true }, 'https://evil.example');
    expect(res.status).toBe(403);
    expect(db.privacySetting.upsert).not.toHaveBeenCalled();
});