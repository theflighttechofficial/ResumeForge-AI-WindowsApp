import { cn } from '@/lib/utils';

/** Brand mark: a spark struck from an anvil-like base — "forge". Name lives in BRAND for easy renaming. */
export const BRAND = { name: 'ResumeForge', suffix: 'AI', tagline: 'Engineer your resume for the job you want.' };

export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={cn('size-7', className)} aria-hidden>
      <rect width="32" height="32" rx="8" className="fill-primary" />
      <path d="M10 8h10l-3 6h5L12 25l3-8h-5z" fill="white" />
    </svg>
  );
}

export function Logo({ className, compact }: { className?: string; compact?: boolean }) {
  return (
    <span className={cn('inline-flex items-center gap-2 font-semibold tracking-tight', className)}>
      <LogoMark />
      {!compact && (
        <span className="text-[15px]">
          {BRAND.name}
          <span className="ml-1 rounded bg-accent px-1 py-px text-[11px] font-semibold text-accent-foreground align-middle">{BRAND.suffix}</span>
        </span>
      )}
    </span>
  );
}
