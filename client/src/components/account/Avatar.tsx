import type { AccountSummary } from '@resumeforge/shared';
import { cn } from '@/lib/utils';

/** Eight soft two-tone gradients, one per avatar index (the user picks one in Settings → Account). */
export const AVATAR_GRADIENTS = [
  ['#2563eb', '#7c3aed'],
  ['#0891b2', '#2563eb'],
  ['#059669', '#0891b2'],
  ['#d97706', '#dc2626'],
  ['#db2777', '#7c3aed'],
  ['#4f46e5', '#0ea5e9'],
  ['#65a30d', '#059669'],
  ['#475569', '#1e293b'],
] as const;

export function avatarStyle(index: number) {
  const [a, b] = AVATAR_GRADIENTS[((index % 8) + 8) % 8];
  return { background: `linear-gradient(135deg, ${a}, ${b})` };
}

const SIZES = {
  xs: 'size-6 text-[10px]',
  sm: 'size-8 text-xs',
  md: 'size-10 text-sm',
  lg: 'size-16 text-xl',
  xl: 'size-28 text-4xl',
} as const;

/** Round account picture with the account's initials (no photos: nothing to upload or store). */
export function Avatar({ account, size = 'sm', className, ring }: { account: Pick<AccountSummary, 'initials' | 'avatar' | 'name'>; size?: keyof typeof SIZES; className?: string; ring?: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        'inline-flex shrink-0 select-none items-center justify-center rounded-full font-semibold text-white shadow-[inset_0_-2px_0_rgba(0,0,0,0.18),inset_0_1px_0_rgba(255,255,255,0.18)]',
        ring && 'ring-2 ring-white/70 ring-offset-2 ring-offset-transparent',
        SIZES[size],
        className,
      )}
      style={avatarStyle(account.avatar)}
    >
      {account.initials}
    </span>
  );
}
