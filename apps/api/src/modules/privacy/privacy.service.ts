export type Audience = 'EVERYONE' | 'CONTACTS' | 'NOBODY';

export function canView(audience: Audience, isOwner: boolean, isContact = false): boolean {
    if (isOwner) return true;
    if (audience === 'EVERYONE') return true;
    if (audience === 'CONTACTS') return isContact;
    return false;
}