import * as React from 'react';
import * as S from '@radix-ui/react-select';
import { ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface Option { value: string; label: string; hint?: string }

/** Simple controlled select. Radix forbids empty-string values, so '' maps to a sentinel. */
export function Select({ value, onValueChange, options, placeholder, className, ariaLabel, disabled }: { value: string; onValueChange: (v: string) => void; options: Option[]; placeholder?: string; className?: string; ariaLabel?: string; disabled?: boolean }) {
  const NONE = '__none__';
  return (
    <S.Root value={value === '' ? NONE : value} onValueChange={(v) => onValueChange(v === NONE ? '' : v)} disabled={disabled}>
      <S.Trigger aria-label={ariaLabel} className={cn('flex h-8 w-full items-center justify-between gap-2 rounded-md border border-border bg-background/80 px-2.5 text-sm shadow-[inset_0_-1px_0_var(--stroke-strong)] transition-colors hover:bg-[var(--control-hover)] active:bg-[var(--control-pressed)] disabled:opacity-50 cursor-default', className)}>
        <span className="min-w-0 flex-1 truncate text-left"><S.Value placeholder={placeholder} /></span>
        <S.Icon><ChevronDown className="size-4 text-muted-foreground" /></S.Icon>
      </S.Trigger>
      <S.Portal>
        <S.Content position="popper" sideOffset={4} className="acrylic animate-flyout z-50 max-h-80 min-w-[var(--radix-select-trigger-width)] overflow-hidden rounded-xl border text-popover-foreground shadow-[var(--shadow-flyout)]">
          <S.Viewport className="p-1">
            {options.map((o) => (
              <S.Item key={o.value || NONE} value={o.value === '' ? NONE : o.value} className="relative flex min-h-8 cursor-default select-none items-center rounded-md py-1.5 pl-3 pr-2 text-sm outline-none transition-colors data-[highlighted]:bg-[var(--nav-hover)] data-[state=checked]:bg-[var(--nav-selected)]">
                {/* Fluent list selection: an accent pill on the selected item */}
                <S.ItemIndicator className="absolute left-0 top-1/2 h-4 w-[3px] -translate-y-1/2 rounded-full bg-primary" />
                <div className="min-w-0">
                  <S.ItemText>{o.label}</S.ItemText>
                  {o.hint && <div className="truncate text-xs text-muted-foreground">{o.hint}</div>}
                </div>
              </S.Item>
            ))}
          </S.Viewport>
        </S.Content>
      </S.Portal>
    </S.Root>
  );
}
