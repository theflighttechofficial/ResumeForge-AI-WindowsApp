import * as React from 'react';
import * as Sw from '@radix-ui/react-switch';
import * as Tt from '@radix-ui/react-tooltip';
import { cn, toneBg, scoreTone } from '@/lib/utils';

export function Switch({ className, ...p }: React.ComponentProps<typeof Sw.Root>) {
  return (
    <Sw.Root className={cn('group peer inline-flex h-5 w-10 shrink-0 cursor-default items-center rounded-full border border-[var(--input-bottom)] bg-background/60 px-[3px] transition-colors duration-200 hover:bg-[var(--control-hover)] data-[state=checked]:border-primary data-[state=checked]:bg-primary data-[state=checked]:hover:bg-primary/90 disabled:opacity-45', className)} {...p}>
      {/* Fluent toggle: the knob grows on hover and slides with a spring-like curve */}
      <Sw.Thumb className="pointer-events-none block size-3 rounded-full bg-foreground/75 transition-all duration-200 ease-[var(--ease-fluent)] group-hover:size-3.5 data-[state=checked]:translate-x-[19px] data-[state=checked]:bg-primary-foreground group-hover:data-[state=checked]:translate-x-[18px]" />
    </Sw.Root>
  );
}

export const TooltipProvider = Tt.Provider;
export function Tooltip({ content, children, side = 'top' }: { content: React.ReactNode; children: React.ReactNode; side?: 'top' | 'bottom' | 'left' | 'right' }) {
  return (
    <Tt.Root delayDuration={200}>
      <Tt.Trigger asChild>{children}</Tt.Trigger>
      <Tt.Portal>
        <Tt.Content side={side} sideOffset={6} className="acrylic animate-fade z-50 max-w-xs rounded-lg border px-2.5 py-1.5 text-xs text-popover-foreground shadow-[var(--shadow-flyout)]">
          {content}
        </Tt.Content>
      </Tt.Portal>
    </Tt.Root>
  );
}

/** Horizontal meter for a 0–100 value (single series, no legend needed). */
export function ProgressBar({ value, className, tone, label }: { value: number; className?: string; tone?: 'auto' | 'primary'; label?: string }) {
  const v = Math.max(0, Math.min(100, value));
  const color = tone === 'primary' ? 'bg-primary' : toneBg[scoreTone(v)];
  return (
    <div className={cn('h-1.5 w-full overflow-hidden rounded-full bg-[var(--stroke-strong)]', className)} role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(v)} aria-label={label}>
      <div className={cn('h-full rounded-full transition-[width] duration-700 ease-[var(--ease-fluent)]', color)} style={{ width: `${v}%` }} />
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn('shimmer rounded-md bg-muted', className)} />;
}

export function Separator({ className }: { className?: string }) {
  return <div role="separator" className={cn('h-px w-full bg-border', className)} />;
}

export function EmptyState({ icon: Icon, title, description, action, className }: { icon: React.ComponentType<{ className?: string }>; title: string; description?: React.ReactNode; action?: React.ReactNode; className?: string }) {
  return (
    <div className={cn('animate-enter flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed bg-card/50 px-6 py-12 text-center', className)}>
      <div className="flex size-12 items-center justify-center rounded-full bg-accent"><Icon className="size-5 text-accent-foreground" /></div>
      <div className="grid gap-1">
        <p className="font-medium">{title}</p>
        {description && <p className="mx-auto max-w-sm text-sm text-muted-foreground">{description}</p>}
      </div>
      {action}
    </div>
  );
}

export function Kbd({ children }: { children: React.ReactNode }) {
  return <kbd className="rounded border bg-muted px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">{children}</kbd>;
}
