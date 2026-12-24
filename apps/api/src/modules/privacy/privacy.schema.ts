import { z } from 'zod';

const audience = z.enum(['EVERYONE', 'CONTACTS', 'NOBODY']);

export const privacyUpdateSchema = z
    .object({
        profileVisibility: audience,
        onlineVisibility: audience,
        lastSeen: audience,
        messageRequests: audience,
        readReceipts: z.boolean(),
        searchableByName: z.boolean(),
    })
    .partial()
    .strict();