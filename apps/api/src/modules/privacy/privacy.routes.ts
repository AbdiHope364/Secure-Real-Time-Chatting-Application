import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate';
import { requireSameOrigin } from '../../middleware/csrf';
import type { AuthService } from '../auth/auth.service';
import { privacyUpdateSchema } from './privacy.schema';

export const DEFAULT_PRIVACY_SETTINGS = {
    profileVisibility: 'NOBODY',
    onlineVisibility: 'NOBODY',
    lastSeen: 'NOBODY',
    messageRequests: 'NOBODY',
    readReceipts: false,
    searchableByName: false,
};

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

export function privacyRouter(db: PrivacyStore, authService: AuthService) {
    const router = Router();
    router.use(authenticate(authService));

    router.get('/', async (req, res) => {
        const userId = req.auth!.userId;
        const saved = await db.privacySetting.findUnique({ where: { userId } });
        res.json(saved ?? DEFAULT_PRIVACY_SETTINGS);
    });

    router.patch('/', requireSameOrigin, async (req, res) => {
        const userId = req.auth!.userId;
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
