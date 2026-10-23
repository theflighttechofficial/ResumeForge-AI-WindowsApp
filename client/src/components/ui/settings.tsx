import { useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ChevronDown, ChevronRight, type LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

/** Windows 11 Settings: a titled stack of setting cards with 4px gaps. */
export function SettingsGroup({ title, children, className }: { title?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn('grid gap-1', className)}>
      {title && <h3 className="mb-1 px-1 text-sm font-semibold">{title}</h3>}
      {children}
    </section>
  );
}

/** One setting: icon, title, description on the left; its control on the right. */
export function SettingsRow({ icon: Icon, title, description, children, onClick, className, danger }: {
  icon?: LucideIcon;
  title: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  onClick?: () => void;
  className?: string;
  danger?: boolean;
}) {
  const inner = (
    <>
      {Icon && <Icon className={cn('size-5 shrink-0 text-foreground/80', danger && 'text-danger')} strokeWidth={1.7} />}
      <div className="min-w-0 flex-1">
        <div className={cn('text-sm', danger && 'text-danger')}>{title}</div>
        {description && <div className="text-xs text-muted-foreground">{description}</div>}
      </div>
      {children && <div className="flex shrink-0 items-center gap-2">{children}</div>}
      {onClick && <ChevronRight className="size-4 shrink-0 text-muted-foreground" />}
    </>
  );
  const base = 'flex min-h-[68px] w-full items-center gap-4 rounded-lg border bg-card px-4 py-3 text-left';
  return onClick
    ? <button type="button" onClick={onClick} className={cn(base, 'transition-colors hover:bg-[var(--control-hover)] active:bg-[var(--control-pressed)]', className)}>{inner}</button>
    : <div className={cn(base, className)}>{inner}</div>;
}

/** A setting that opens to reveal more controls (Windows "Expander" card). */
export function SettingsExpander({ icon: Icon, title, description, children, defaultOpen = false, aside }: {
  icon?: LucideIcon;
  title: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  defaultOpen?: boolean;
  aside?: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="overflow-hidden rounded-lg border bg-card">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex min-h-[68px] w-full items-center gap-4 px-4 py-3 text-left transition-colors hover:bg-[var(--control-hover)]">
        {Icon && <Icon className="size-5 shrink-0 text-foreground/80" strokeWidth={1.7} />}
        <div className="min-w-0 flex-1">
          <div className="text-sm">{title}</div>
          {description && <div className="text-xs text-muted-foreground">{description}</div>}
        </div>
        {aside && <div className="flex shrink-0 items-center gap-2 text-xs text-muted-foreground">{aside}</div>}
        <span className="flex size-8 items-center justify-center rounded-md">
          <ChevronDown className={cn('size-4 text-muted-foreground transition-transform duration-300 ease-[var(--ease-fluent)]', open && 'rotate-180')} />
        </span>
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.28, ease: [0.1, 0.9, 0.2, 1] }}>
            <div className="border-t bg-background/40 px-4 py-4 sm:pl-[52px]">{children}</div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
