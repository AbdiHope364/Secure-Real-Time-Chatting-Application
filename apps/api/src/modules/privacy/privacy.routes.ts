import { Router, type Request } from 'express';
import { privacyUpdateSchema } from './privacy.schema';

const DEFAULTS = {
    profileVisibility: 'CONTACTS',
    onlineVisibility: 'NOBODY',
    lastSeen: 'NOBODY',
    messageRequests: 'EVERYONE',
    readReceipts: false,
    searchableByName: false,
};

type AuthRequest = Request & { userId?: string };

type PrivacyStore = {
    privacySetting: {
        findUnique(args: { where: { userId: string } }): Promise<unknown>;
        upsert(args: {
            where: { userId: string };
            update: object;
            create: { userId: string };
        }): Promise<unknown>;
    };
};

export function privacyRouter(db: PrivacyStore) {
    const router = Router();

    router.get('/', async (req, res) => {
        const { userId } = req as AuthRequest;
        if (!userId) {
            res.sendStatus(401);
            return;
        }
        const saved = await db.privacySetting.findUnique({ where: { userId } });
        res.json(saved ?? DEFAULTS);
    });

    router.patch('/', async (req, res) => {
        const { userId } = req as AuthRequest;
        if (!userId) {
            res.sendStatus(401);
            return;
        }
        const body = privacyUpdateSchema.safeParse(req.body);
        if (!body.success) {
            res.status(400).json({ error: 'Invalid settings' });
            return;
        }
        const updated = await db.privacySetting.upsert({
            where: { userId },
            update: body.data,
            create: { ...body.data, userId },
        });
        res.json(updated);
    });

    return router;
}