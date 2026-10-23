import type { ReactNode } from 'react';
import { ArrowLeft, Search } from 'lucide-react';
import { bridge } from '@/lib/bridge';
import { cn } from '@/lib/utils';
import { LogoMark } from '@/components/brand/Logo';
import { Tooltip } from '@/components/ui/misc';

/**
 * Windows 11 title bar drawn by the app. The whole bar drags the window; Windows draws
 * the minimize / maximize / close buttons on top of its right end (Window Controls
 * Overlay), including Snap layouts on hover. Interactive parts opt out of dragging.
 */
export function TitleBar({ onBack, canGoBack, onSearch, right, title = 'ResumeForge AI', className }: {
  onBack?: () => void;
  canGoBack?: boolean;
  onSearch?: () => void;
  right?: ReactNode;
  title?: string;
  className?: string;
}) {
  const b = bridge();
  return (
    <header
      className={cn('titlebar app-drag relative z-40 flex h-11 shrink-0 items-center gap-1 pl-1.5', !b.titleBarOverlay && 'pr-2', className)}
    >
      {onBack && (
        <Tooltip content="Back (Alt+←)" side="bottom">
          <button
            type="button"
            onClick={onBack}
            disabled={!canGoBack}
            aria-label="Back"
            className="app-no-drag flex size-8 items-center justify-center rounded-md text-foreground/80 transition-colors hover:bg-[var(--nav-hover)] active:bg-[var(--nav-selected)] disabled:opacity-35 disabled:hover:bg-transparent"
          >
            <ArrowLeft className="size-4" />
          </button>
        </Tooltip>
      )}
      <div className="flex min-w-0 items-center gap-2.5 px-2">
        <LogoMark className="size-4" />
        <span className="truncate text-xs text-foreground/85">{title}</span>
      </div>

      {onSearch && (
        <div className="pointer-events-none absolute inset-x-0 top-0 flex h-11 items-center justify-center px-[200px] max-md:hidden">
          <button
            type="button"
            onClick={onSearch}
            className="app-no-drag pointer-events-auto flex h-8 w-full max-w-[440px] items-center gap-2.5 rounded-md border border-[var(--border)] bg-background/55 px-3 text-left text-[13px] text-muted-foreground shadow-[inset_0_-1px_0_var(--input-bottom)] transition-colors hover:bg-background/80"
            aria-label="Search (Ctrl+K)"
          >
            <Search className="size-3.5" />
            <span className="flex-1 truncate">Search resumes, jobs and pages</span>
            <kbd className="rounded border bg-muted px-1.5 text-[10px] font-medium">Ctrl K</kbd>
          </button>
        </div>
      )}

      <div className="ml-auto flex items-center gap-1">{right}</div>
      {/* space reserved for the native caption buttons */}
      {b.titleBarOverlay && <div aria-hidden className="h-full shrink-0" style={{ width: 'calc(100vw - env(titlebar-area-x, 0px) - env(titlebar-area-width, calc(100vw - 138px)))', minWidth: 138 }} />}
    </header>
  );
}
