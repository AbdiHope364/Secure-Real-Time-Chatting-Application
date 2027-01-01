import { Router, type Request } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { authenticate } from '../../middleware/authenticate';
import type { AuthService } from '../auth/auth.service';

type FoundUser = {
    id: string;
    username: string;
    fullName: string;
    privacy: { searchableByName: boolean } | null;
};

type SearchStore = {
    user: {
        findMany(args: { where: object; include: { privacy: true }; take: number }): Promise<FoundUser[]>;
    };
};

const querySchema = z.string().trim().min(3).max(50);

export function searchRouter(db: SearchStore, blockedIds: (userId: string) => Promise<string[]>, authService: AuthService) {
    const router = Router();
    const limiter = rateLimit({ windowMs: 60_000, limit: 30 });
    router.use(authenticate(authService));

    router.get('/search', limiter, async (req, res) => {
        const userId = req.auth!.userId;
        const query = querySchema.safeParse(req.query.q);
        if (!query.success) {
            res.status(400).json({ error: 'Enter 3 to 50 characters' });
            return;
        }
        const hidden = await blockedIds(userId);
        const users = await db.user.findMany({
            where: {
                accountStatus: 'ACTIVE',
                role: { not: 'ADMIN' },
                id: { notIn: [userId, ...hidden] },
                OR: [
                    { username: { equals: query.data, mode: 'insensitive' } },
                    {
                        fullName: { contains: query.data, mode: 'insensitive' },
                        privacy: { is: { searchableByName: true } },
                    },
                ],
            },
            include: { privacy: true },
            take: 20,
        });
        res.json(
            users.map((user) => ({
                id: user.id,
                username: user.username,
                ...(user.privacy?.searchableByName ? { fullName: user.fullName } : {}),
            })),
        );
    });

    return router;
}
