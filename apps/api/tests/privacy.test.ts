import { describe, expect, test } from 'vitest';
import { privacyUpdateSchema } from '../src/modules/privacy/privacy.schema';
import { DEFAULT_PRIVACY_SETTINGS } from '../src/modules/privacy/privacy.routes';
import { canView } from '../src/modules/privacy/privacy.service';
import { profileUpdateSchema } from '../src/modules/users/users.schema';

describe('privacy rule', () => {
    test('owners can see their own information', () => {
        expect(canView('NOBODY', true)).toBe(true);
    });

    test('strangers cannot see restricted information', () => {
        expect(canView('NOBODY', false)).toBe(false);
        expect(canView('CONTACTS', false)).toBe(false);
    });

    test('allowed viewers can see information', () => {
        expect(canView('EVERYONE', false)).toBe(true);
        expect(canView('CONTACTS', false, true)).toBe(true);
    });
});

describe('input checks', () => {
    test('new accounts begin with the most private settings', () => {
        expect(DEFAULT_PRIVACY_SETTINGS).toEqual({
            profileVisibility: 'NOBODY',
            onlineVisibility: 'NOBODY',
            lastSeen: 'NOBODY',
            messageRequests: 'NOBODY',
            readReceipts: false,
            searchableByName: false,
        });
    });

    test('rejects an attempt to set another user id', () => {
        expect(privacyUpdateSchema.safeParse({ userId: 'other' }).success).toBe(false);
    });

    test('rejects fields that must not be edited', () => {
        expect(profileUpdateSchema.safeParse({ email: 'a@b.com' }).success).toBe(false);
    });

    test('rejects a bio that is too long', () => {
        expect(profileUpdateSchema.safeParse({ bio: 'x'.repeat(161) }).success).toBe(false);
    });
});