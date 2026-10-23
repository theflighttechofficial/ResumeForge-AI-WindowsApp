import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate, useNavigationType } from 'react-router-dom';
import { Cloud, Lock, Menu } from 'lucide-react';
import { motion } from 'framer-motion';
import { cn } from '@/lib/utils';
import { useApp } from '@/lib/app';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { Tooltip } from '@/components/ui/misc';
import { AINoticeBanner, AIStatusPill } from '@/components/ai/AIStatus';
import { AccountMenu } from '@/components/account/AccountMenu';
import { ErrorBoundary } from './ErrorBoundary';
import { TitleBar } from './TitleBar';
import { CommandPaletteProvider, useCommandPalette } from './CommandPalette';
import { NAV_FOOTER, NAV_GROUPS, isActive, type NavItem } from './nav';

const PANE_KEY = 'rf.navPane';
const readPane = () => { try { return localStorage.getItem(PANE_KEY) !== 'compact'; } catch { return true; } };

/** One NavigationView item: icon + label, selection pill that slides between items. */
function NavEntry({ item, expanded, onNavigate }: { item: NavItem; expanded: boolean; onNavigate?: () => void }) {
  const { pathname } = useLocation();
  const active = isActive(item, pathname);
  const link = (
    <NavLink
      to={item.to}
      end={item.end}
      onClick={onNavigate}
      aria-current={active ? 'page' : undefined}
      className={cn(
        'app-no-drag group relative flex h-9 items-center gap-3 rounded-md px-3 text-[13.5px] outline-none transition-colors duration-150',
        active ? 'bg-[var(--nav-selected)] font-medium text-foreground' : 'text-foreground/85 hover:bg-[var(--nav-hover)] active:bg-[var(--nav-selected)]',
      )}
    >
      {active && <motion.span layoutId="nav-pill" className="absolute left-0 top-1/2 h-4 w-[3px] -translate-y-1/2 rounded-full bg-primary" transition={{ type: 'spring', stiffness: 520, damping: 38 }} />}
      <item.icon className={cn('size-[18px] shrink-0 transition-transform duration-200 group-active:scale-90', active ? 'text-primary' : 'text-foreground/75')} strokeWidth={active ? 2.1 : 1.8} />
      <span className={cn('truncate transition-opacity duration-200', expanded ? 'opacity-100' : 'pointer-events-none w-0 opacity-0')}>{item.label}</span>
    </NavLink>
  );
  return expanded ? link : <Tooltip content={item.label} side="right">{link}</Tooltip>;
}

function NavPane({ expanded, onToggle, onNavigate, overlay }: { expanded: boolean; onToggle: () => void; onNavigate?: () => void; overlay?: boolean }) {
  return (
    <nav aria-label="Main" className={cn('flex h-full flex-col gap-1 overflow-hidden px-1.5 pb-2 transition-[width] duration-300 ease-[var(--ease-fluent)]', expanded ? 'w-[264px]' : 'w-[52px]', overlay && 'acrylic rounded-r-xl border-r shadow-[var(--shadow-dialog)]')}>
      <Tooltip content={expanded ? 'Collapse navigation' : 'Expand navigation'} side="right">
        <button type="button" onClick={onToggle} aria-label={expanded ? 'Collapse navigation' : 'Expand navigation'} aria-expanded={expanded}
          className="app-no-drag mb-1 flex size-9 shrink-0 items-center justify-center rounded-md text-foreground/80 transition-colors hover:bg-[var(--nav-hover)] active:bg-[var(--nav-selected)]">
          <Menu className="size-[18px]" />
        </button>
      </Tooltip>
      <div className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto overflow-x-hidden scrollbar-thin">
        {NAV_GROUPS.map((g, i) => (
          <div key={g.label ?? i} className="grid gap-0.5">
            {g.label && (expanded
              ? <div className="px-3 pb-1 pt-3 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground/90">{g.label}</div>
              : <div className="mx-3 my-2 h-px bg-border" />)}
            {g.items.map((item) => <NavEntry key={item.to} item={item} expanded={expanded} onNavigate={onNavigate} />)}
          </div>
        ))}
      </div>
      <div className="grid gap-0.5 border-t pt-1.5">
        {expanded && <PrivacyNote />}
        {NAV_FOOTER.map((item) => <NavEntry key={item.to} item={item} expanded={expanded} onNavigate={onNavigate} />)}
      </div>
    </nav>
  );
}

function PrivacyNote() {
  const { ai, config } = useApp();
  const online = ai?.provider === 'cloud';
  const vendor = ai?.online.providerLabel ?? 'your AI provider';
  const text = config?.edition === 'web'
    ? `Data stays on your server; AI requests go to ${vendor}.`
    : online
      ? `Data stays on this PC; AI requests go to ${vendor}.`
      : 'AI, files and data stay on this PC.';
  return (
    <Link to="/settings?tab=privacy" className="app-no-drag mx-1 mb-1 flex items-start gap-2 rounded-lg px-2 py-2 text-[11.5px] leading-snug text-muted-foreground transition-colors hover:bg-[var(--nav-hover)]">
      {online ? <Cloud className="mt-0.5 size-3.5 shrink-0 text-info" /> : <Lock className="mt-0.5 size-3.5 shrink-0 text-success" />}
      <span><span className="font-medium text-foreground">{online ? 'Online mode.' : 'Private by design.'}</span> {text}</span>
    </Link>
  );
}

/**
 * Windows 11 app frame: custom title bar, NavigationView on the Mica backdrop, and the
 * page on a rounded content layer that scrolls on its own (the frame never scrolls).
 */
export function AppShell() {
  const loc = useLocation();
  const navigate = useNavigate();
  const navType = useNavigationType();
  const wideScreen = useMediaQuery('(min-width: 1024px)');
  const [expanded, setExpanded] = useState(readPane);
  const [flyout, setFlyout] = useState(false);
  const scroller = useRef<HTMLElement>(null);
  const [depth, setDepth] = useState(0);
  const wide = /^\/resumes\/[^/]+\/(edit|preview)/.test(loc.pathname);

  // pages open at the top (Back keeps nothing to restore: content is re-fetched)
  useEffect(() => {
    scroller.current?.scrollTo({ top: 0 });
    setDepth((d) => (navType === 'POP' ? Math.max(0, d - 1) : navType === 'PUSH' ? d + 1 : d));
    setFlyout(false);
  }, [loc.pathname, navType]);

  // Alt+Left = Back, like every Windows app
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey && e.key === 'ArrowLeft') { e.preventDefault(); navigate(-1); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [navigate]);

  const toggle = () => {
    if (!wideScreen) { setFlyout((f) => !f); return; }
    setExpanded((e) => {
      try { localStorage.setItem(PANE_KEY, e ? 'compact' : 'expanded'); } catch { /* storage unavailable */ }
      return !e;
    });
  };

  return (
    <CommandPaletteProvider>
      <div className="flex h-dvh flex-col overflow-hidden">
        <ShellTitleBar canGoBack={depth > 0} onBack={() => navigate(-1)} />
        <div className="relative flex min-h-0 flex-1">
          <NavPane expanded={wideScreen && expanded} onToggle={toggle} />
          {!wideScreen && flyout && (
            <>
              <div className="fixed inset-0 top-11 z-30 bg-black/20 animate-fade" onClick={() => setFlyout(false)} />
              <div className="absolute inset-y-0 left-0 z-40 animate-[fluent-enter_0.25s_var(--ease-fluent)_both]">
                <NavPane expanded onToggle={toggle} onNavigate={() => setFlyout(false)} overlay />
              </div>
            </>
          )}
          <main
            ref={scroller}
            id="content"
            className="relative min-w-0 flex-1 overflow-y-auto overflow-x-hidden rounded-tl-xl border-l border-t bg-layer scrollbar-thin"
          >
            <AINoticeBanner />
            <div className={cn('px-5 py-6 lg:px-9 lg:py-8', wide ? 'max-w-none' : 'mx-auto w-full max-w-[1180px]')}>
              <ErrorBoundary key={loc.pathname}>
                <motion.div key={loc.pathname} initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.38, ease: [0.1, 0.9, 0.2, 1] }}>
                  <Outlet />
                </motion.div>
              </ErrorBoundary>
            </div>
          </main>
        </div>
      </div>
    </CommandPaletteProvider>
  );
}

function ShellTitleBar({ canGoBack, onBack }: { canGoBack: boolean; onBack(): void }) {
  const palette = useCommandPalette();
  return (
    <TitleBar
      onBack={onBack}
      canGoBack={canGoBack}
      onSearch={palette?.open}
      right={<><AIStatusPill /><AccountMenu /></>}
    />
  );
}

/** Scrolls the page area (not the window) back to the top, e.g. after applying changes. */
export function scrollContentToTop() {
  document.getElementById('content')?.scrollTo({ top: 0, behavior: 'smooth' });
}
