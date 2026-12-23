import { Router, type Request } from 'express';
import { canView, type Audience } from '../privacy/privacy.service';
import { profileUpdateSchema } from './users.schema';

type AuthRequest = Request & { userId?: string };

type UserRecord = {
    id: string;
    username: string;
    fullName: string;
    profile: { bio: string | null } | null;
    privacy: { profileVisibility: Audience } | null;
};

const include = { profile: true, privacy: true };

type UserStore = {
    user: {
        findUnique(args: { where: { id: string }; include: typeof include }): Promise<UserRecord | null>;
        update(args: { where: { id: string }; data: object; include: typeof include }): Promise<UserRecord>;
    };
};

function toPublicProfile(user: UserRecord, viewerId: string) {
    const audience = user.privacy?.profileVisibility ?? 'CONTACTS';
    const basic = { id: user.id, username: user.username };
    if (!canView(audience, user.id === viewerId)) return basic;
    return { ...basic, fullName: user.fullName, bio: user.profile?.bio ?? '' };
}

export function usersRouter(db: UserStore, blockedIds: (userId: string) => Promise<string[]>) {
    const router = Router();

    router.get('/me', async (req, res) => {
        const { userId } = req as AuthRequest;
        if (!userId) {
            res.sendStatus(401);
            return;
        }
        const user = await db.user.findUnique({ where: { id: userId }, include });
        if (!user) {
            res.sendStatus(404);
            return;
        }
        res.json(toPublicProfile(user, userId));
    });

    router.patch('/me', async (req, res) => {
        const { userId } = req as AuthRequest;
        if (!userId) {
            res.sendStatus(401);
            return;
        }
        const body = profileUpdateSchema.safeParse(req.body);
        if (!body.success) {
            res.status(400).json({ error: 'Invalid profile' });
            return;
        }
        const { fullName, bio } = body.data;
        const user = await db.user.update({
            where: { id: userId },
            data: { fullName, profile: { upsert: { create: { bio }, update: { bio } } } },
            include,
        });
        res.json(toPublicProfile(user, userId));
    });

    router.get('/:id', async (req, res) => {
        const { userId } = req as AuthRequest;
        if (!userId) {
            res.sendStatus(401);
            return;
        }
        const id = String(req.params.id);
        const hidden = await blockedIds(userId);
        const user = hidden.includes(id) ? null : await db.user.findUnique({ where: { id }, include });
        if (!user) {
            res.sendStatus(404);
            return;
        }
        res.json(toPublicProfile(user, userId));
    });

    return router;
}