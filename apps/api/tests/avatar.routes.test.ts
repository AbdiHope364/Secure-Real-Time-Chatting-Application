import express from 'express';
import request from 'supertest';
import sharp from 'sharp';
import { expect, test, vi } from 'vitest';
import { env } from '../src/config/env';
import { avatarRouter } from '../src/modules/users/avatar.routes';
import { deleteAvatarFile, saveAvatar } from '../src/modules/users/avatar.service';

const cookie = `${env.SESSION_COOKIE_NAME}=test-token`;

function setup(audience: 'EVERYONE' | 'CONTACTS', blocked: string[] = [], file = 'x.webp') {
    const db = {
        user: { findFirst: vi.fn(async () => ({ id: 'other' })) },
        profile: {
            findUnique: vi.fn(async () => ({ avatarFile: file })),
            upsert: vi.fn(async () => ({})),
        },
        privacySetting: { findUnique: vi.fn(async () => ({ profileVisibility: audience })) },
    };
    const authService = { validateSession: vi.fn(async () => ({ userId: 'me' })) };
    const app = express();
    app.use('/api/users', avatarRouter(db, async () => blocked, authService as any));
    return { app, db };
}

const view = (app: express.Express) =>
    request(app).get('/api/users/other/avatar').set('Cookie', cookie);

test('requires login', async () => {
    const { app } = setup('EVERYONE');
    expect((await request(app).get('/api/users/other/avatar')).status).toBe(401);
});

test('hides a private picture', async () => {
    const { app } = setup('CONTACTS');
    expect((await view(app)).status).toBe(404);
});

test('hides the picture of a blocked user', async () => {
    const { app } = setup('EVERYONE', ['other']);
    expect((await view(app)).status).toBe(404);
});

test('shows a public picture', async () => {
    const image = await sharp({ create: { width: 10, height: 10, channels: 3, background: 'red' } })
        .png()
        .toBuffer();
    const file = await saveAvatar(image);
    const res = await view(setup('EVERYONE', [], file).app);
    await deleteAvatarFile(file);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('image/webp');
});

test('refuses changes from another website', async () => {
    const { app, db } = setup('EVERYONE');
    const origin = 'https://evil.example';
    const put = await request(app).put('/api/users/me/avatar').set('Cookie', cookie).set('Origin', origin);
    const del = await request(app).delete('/api/users/me/avatar').set('Cookie', cookie).set('Origin', origin);
    expect([put.status, del.status]).toEqual([403, 403]);
    expect(db.profile.upsert).not.toHaveBeenCalled();
});

test('rejects a fake picture upload', async () => {
    const { app, db } = setup('EVERYONE');
    const res = await request(app)
        .put('/api/users/me/avatar')
        .set('Cookie', cookie)
        .set('Origin', env.APP_ORIGIN)
        .attach('avatar', Buffer.from('not an image'), 'photo.png');
    expect(res.status).toBe(400);
    expect(db.profile.upsert).not.toHaveBeenCalled();
});