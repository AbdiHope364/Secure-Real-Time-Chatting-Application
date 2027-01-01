import { Router } from 'express';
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

const querySchema = z.string().trim().max(50);

export function searchRouter(db: SearchStore, blockedIds: (userId: string) => Promise<string[]>, authService: AuthService) {
    const router = Router();
    const limiter = rateLimit({ windowMs: 60_000, limit: 30 });
    router.use(authenticate(authService));

    router.get('/search', limiter, async (req, res, next) => {
        try {
            const userId = req.auth!.userId;
            const parsed = querySchema.safeParse(req.query.q ?? '');

            if (!parsed.success) {
                res.status(400).json({ error: 'Search must be 50 characters or fewer' });
                return;
            }

            const query = parsed.data.length >= 3 ? parsed.data : '';
            const hidden = await blockedIds(userId);

            const users = await db.user.findMany({
                where: {
                    accountStatus: 'ACTIVE',
                    role: { not: 'ADMIN' },
                    id: { notIn: [userId, ...hidden] },
                    ...(query
                        ? {
                            OR: [
                                { username: { contains: query, mode: 'insensitive' } },
                                {
                                    fullName: { contains: query, mode: 'insensitive' },
                                    privacy: { is: { searchableByName: true } },
                                },
                            ],
                        }
                        : {}),
                },
                include: { privacy: true },
                take: 50,
            });

            res.json(
                users.map((user) => ({
                    id: user.id,
                    username: user.username,
                    ...(user.privacy?.searchableByName ? { fullName: user.fullName } : {}),
                })),
            );
        } catch (error) {
            next(error);
        }
    });

    return router;
}
