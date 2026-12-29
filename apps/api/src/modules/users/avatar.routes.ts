import { Router, type Request, type RequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';
import { authenticate } from '../../middleware/authenticate';
import { requireSameOrigin } from '../../middleware/csrf';
import type { AuthService } from '../auth/auth.service';
import { canView, type Audience } from '../privacy/privacy.service';
import { AVATAR_DIR, deleteAvatarFile, saveAvatar, upload } from './avatar.service';

type AuthRequest = Request & { userId?: string };

type AvatarStore = {
    user: {
        findFirst(args: { where: { id: string; accountStatus: 'ACTIVE' }; select: { id: true } }): Promise<{ id: string } | null>;
    };
    profile: {
        findUnique(args: { where: { userId: string } }): Promise<{ avatarFile: string | null } | null>;
        upsert(args: {
            where: { userId: string };
            update: { avatarFile: string | null };
            create: { userId: string; avatarFile: string | null };
        }): Promise<unknown>;
    };
    privacySetting: {
        findUnique(args: { where: { userId: string } }): Promise<{ profileVisibility: Audience } | null>;
    };
};

const receiveFile: RequestHandler = (req, res, next) => {
    upload.single('avatar')(req, res, (error: unknown) => {
        if (error) {
            res.status(400).json({ error: 'Upload one image, at most 2 MB' });
            return;
        }
        next();
    });
};

export function avatarRouter(db: AvatarStore, blockedIds: (userId: string) => Promise<string[]>, authService: AuthService) {
    const router = Router();
    const limiter = rateLimit({ windowMs: 60_000, limit: 5 });
    router.use(authenticate(authService));

    router.put('/me/avatar', requireSameOrigin, limiter, receiveFile, async (req, res) => {
        const userId = req.auth!.userId;
        if (!req.file) {
            res.status(400).json({ error: 'No file sent' });
            return;
        }
        let avatarFile: string;
        try {
            avatarFile = await saveAvatar(req.file.buffer);
        } catch {
            res.status(400).json({ error: 'Use a JPEG, PNG or WebP image' });
            return;
        }
        const old = await db.profile.findUnique({ where: { userId } });
        await db.profile.upsert({
            where: { userId },
            update: { avatarFile },
            create: { userId, avatarFile },
        });
        await deleteAvatarFile(old?.avatarFile).catch(() => { });
        res.sendStatus(204);
    });

    router.delete('/me/avatar', requireSameOrigin, async (req, res) => {
        const userId = req.auth!.userId;
        const old = await db.profile.findUnique({ where: { userId } });
        await db.profile.upsert({
            where: { userId },
            update: { avatarFile: null },
            create: { userId, avatarFile: null },
        });
        await deleteAvatarFile(old?.avatarFile).catch(() => { });
        res.sendStatus(204);
    });

    router.get('/:id/avatar', async (req, res) => {
        const viewerId = req.auth!.userId;
        const ownerId = String(req.params.id);
        const hidden = await blockedIds(viewerId);
        const owner = hidden.includes(ownerId) ? null : await db.user.findFirst({ where: { id: ownerId, accountStatus: 'ACTIVE' }, select: { id: true } });
        if (!owner) {
            res.sendStatus(404);
            return;
        }
        const settings = await db.privacySetting.findUnique({ where: { userId: ownerId } });
        const audience = settings?.profileVisibility ?? 'CONTACTS';
        const profile = await db.profile.findUnique({ where: { userId: ownerId } });
        if (!canView(audience, ownerId === viewerId) || !profile?.avatarFile) {
            res.sendStatus(404);
            return;
        }
        res.sendFile(profile.avatarFile, { root: AVATAR_DIR });
    });

    return router;
}
