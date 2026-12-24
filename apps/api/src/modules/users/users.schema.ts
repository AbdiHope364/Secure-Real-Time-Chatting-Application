import { z } from 'zod';

export const profileUpdateSchema = z
    .object({
        fullName: z.string().trim().min(1).max(80),
        bio: z.string().trim().max(160),
    })
    .partial()
    .strict();