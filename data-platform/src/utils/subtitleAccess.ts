const paidMemberships = new Set(['base', 'plus', 'pro', 'max']);

export function canAccessVideoSubtitles(user?: {
    role?: string;
    membership_tier?: string | null;
    is_active?: boolean;
    must_reset_pwd?: boolean;
} | null): boolean {
    if (!user || user.is_active === false || user.must_reset_pwd) return false;
    return user.role === 'admin' || paidMemberships.has(user.membership_tier ?? '');
}
