import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import * as D from '@radix-ui/react-dialog';
import { AnimatePresence, motion } from 'framer-motion';
import { Briefcase, CornerDownLeft, FilePenLine, FileText, Lock, Moon, Plus, Search, Sun, Users, type LucideIcon } from 'lucide-react';
import { useApp } from '@/lib/app';
import { useTheme } from '@/lib/theme';
import { useJobs, useResumes } from '@/lib/queries';
import { cn } from '@/lib/utils';
import { ALL_NAV } from './nav';

interface Command {
  id: string;
  group: 'Go to' | 'Actions' | 'Resumes' | 'Saved jobs';
  label: string;
  hint?: string;
  icon: LucideIcon;
  keywords?: string;
  shortcut?: string;
  run(): void;
}

const Ctx = createContext<{ open(): void } | null>(null);
export const useCommandPalette = () => useContext(Ctx);

/** Ranks a command for a query: prefix > word start > substring > keyword. */
function score(c: Command, q: string): number {
  if (!q) return 1;
  const label = c.label.toLowerCase();
  if (label.startsWith(q)) return 4;
  if (label.split(/[\s·—-]+/).some((w) => w.startsWith(q))) return 3;
  if (label.includes(q)) return 2;
  if ((c.keywords ?? '').toLowerCase().includes(q) || (c.hint ?? '').toLowerCase().includes(q)) return 1;
  return 0;
}

/**
 * Ctrl+K command palette: jump to any page, resume or saved job, or run an action.
 * Fully keyboard-driven (↑ ↓ Enter Esc), like the search box of a Windows 11 app.
 */
export function CommandPaletteProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const value = useMemo(() => ({ open: () => setOpen(true) }), []);
  const { config, lock } = useApp();

  // global shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (mod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen((o) => !o);
      } else if (mod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'l' && config?.accounts.enabled) {
        e.preventDefault();
        void lock();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [config?.accounts.enabled, lock]);

  return (
    <Ctx.Provider value={value}>
      {children}
      <D.Root open={open} onOpenChange={setOpen}>
        <AnimatePresence>
          {open && (
            <D.Portal forceMount>
              <D.Overlay asChild forceMount>
                <motion.div className="fixed inset-0 z-50 bg-black/25 backdrop-blur-[2px]" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }} />
              </D.Overlay>
              <D.Content asChild forceMount aria-describedby={undefined}>
                <motion.div
                  className="acrylic fixed left-1/2 top-[12vh] z-50 w-[min(640px,calc(100vw-2rem))] -translate-x-1/2 overflow-hidden rounded-xl border shadow-[var(--shadow-dialog)]"
                  initial={{ opacity: 0, y: -10, scale: 0.985 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -6, scale: 0.99 }}
                  transition={{ duration: 0.22, ease: [0.1, 0.9, 0.2, 1] }}
                >
                  <D.Title className="sr-only">Search ResumeForge</D.Title>
                  <PaletteBody close={() => setOpen(false)} />
                </motion.div>
              </D.Content>
            </D.Portal>
          )}
        </AnimatePresence>
      </D.Root>
    </Ctx.Provider>
  );
}

function PaletteBody({ close }: { close(): void }) {
  const navigate = useNavigate();
  const { config, lock } = useApp();
  const { resolved, setTheme } = useTheme();
  const resumes = useResumes();
  const jobs = useJobs();
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);

  const go = useCallback((to: string) => { close(); navigate(to); }, [close, navigate]);

  const commands = useMemo<Command[]>(() => {
    const out: Command[] = ALL_NAV.map((n) => ({ id: `nav:${n.to}`, group: 'Go to', label: n.label, icon: n.icon, keywords: n.keywords, run: () => go(n.to) }));
    out.push(
      { id: 'act:new', group: 'Actions', label: 'New resume', icon: Plus, keywords: 'create blank start', run: () => go('/resumes?new=1') },
      { id: 'act:import', group: 'Actions', label: 'Import a resume file', icon: FileText, keywords: 'upload pdf docx', run: () => go('/resumes/import') },
      { id: 'act:job', group: 'Actions', label: 'Add a job application', icon: Briefcase, keywords: 'track applied', run: () => go('/applications') },
      { id: 'act:theme', group: 'Actions', label: resolved === 'dark' ? 'Switch to light theme' : 'Switch to dark theme', icon: resolved === 'dark' ? Sun : Moon, keywords: 'appearance mode dark light', run: () => { setTheme(resolved === 'dark' ? 'light' : 'dark'); close(); } },
    );
    if (config?.accounts.enabled) {
      out.push(
        { id: 'act:lock', group: 'Actions', label: 'Lock', icon: Lock, keywords: 'sign out leave', shortcut: 'Ctrl+L', run: () => { close(); void lock(); } },
        { id: 'act:switch', group: 'Actions', label: 'Switch account', icon: Users, keywords: 'user profile other person', run: () => { close(); void lock({ chooseAccount: true }); } },
      );
    }
    for (const r of resumes.data ?? []) {
      out.push({ id: `res:${r.id}`, group: 'Resumes', label: r.name || r.resumeTitle, hint: r.isMaster ? 'Master resume' : r.source === 'optimizer' ? 'Tailored copy' : 'Resume', icon: FilePenLine, keywords: r.resumeTitle, run: () => go(`/resumes/${r.id}/edit`) });
    }
    for (const j of jobs.data ?? []) {
      out.push({ id: `job:${j.id}`, group: 'Saved jobs', label: [j.role, j.company].filter(Boolean).join(' · ') || 'Untitled job', hint: j.status, icon: Briefcase, keywords: `${j.location} ${j.status}`, run: () => go(`/match?job=${j.id}`) });
    }
    return out;
  }, [go, resolved, setTheme, close, config?.accounts.enabled, lock, resumes.data, jobs.data]);

  const query = q.trim().toLowerCase();
  const results = useMemo(() => {
    const ranked = commands.map((c) => ({ c, s: score(c, query) })).filter((x) => x.s > 0);
    // without a query: pages and actions only; with a query: best matches first, grouped
    const list = query ? ranked.sort((a, b) => b.s - a.s) : ranked.filter((x) => x.c.group === 'Go to' || x.c.group === 'Actions');
    return list.slice(0, 40).map((x) => x.c);
  }, [commands, query]);

  useEffect(() => setSel(0), [query]);
  useEffect(() => {
    listRef.current?.querySelector(`[data-index="${sel}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [sel]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setSel((s) => Math.min(results.length - 1, s + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setSel((s) => Math.max(0, s - 1)); }
    else if (e.key === 'Enter') { e.preventDefault(); results[sel]?.run(); }
  };

  const groups: Array<[Command['group'], Command[]]> = [];
  for (const c of results) {
    const g = groups.find(([name]) => name === c.group);
    if (g) g[1].push(c);
    else groups.push([c.group, [c]]);
  }
  let index = -1;

  return (
    <div onKeyDown={onKeyDown}>
      <div className="flex items-center gap-3 border-b px-4">
        <Search className="size-4 text-muted-foreground" />
        <input
          autoFocus
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search pages, resumes, saved jobs and actions"
          aria-label="Search"
          role="combobox"
          aria-expanded
          aria-controls="palette-results"
          aria-activedescendant={results[sel] ? `cmd-${results[sel].id}` : undefined}
          className="h-12 flex-1 bg-transparent text-[15px] outline-none placeholder:text-muted-foreground/80"
        />
        <kbd className="rounded border bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground">Esc</kbd>
      </div>
      <div ref={listRef} id="palette-results" role="listbox" aria-label="Results" className="max-h-[min(420px,60vh)] overflow-y-auto p-1.5">
        {!results.length && <div className="px-3 py-8 text-center text-sm text-muted-foreground">Nothing matches “{q}”.</div>}
        {groups.map(([group, items]) => (
          <div key={group} role="group" aria-label={group} className="pb-1">
            <div className="px-2.5 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{group}</div>
            {items.map((c) => {
              index += 1;
              const i = index;
              const active = i === sel;
              return (
                <div
                  key={c.id}
                  id={`cmd-${c.id}`}
                  data-index={i}
                  role="option"
                  aria-selected={active}
                  onMouseMove={() => setSel(i)}
                  onClick={() => c.run()}
                  className={cn('relative flex h-10 cursor-default items-center gap-3 rounded-md px-2.5 text-sm transition-colors', active && 'bg-[var(--nav-selected)]')}
                >
                  {active && <motion.span layoutId="palette-pill" className="absolute left-0 top-1/2 h-4 w-[3px] -translate-y-1/2 rounded-full bg-primary" transition={{ type: 'spring', stiffness: 600, damping: 40 }} />}
                  <c.icon className="size-4 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 flex-1 truncate">{c.label}</span>
                  {c.hint && <span className="shrink-0 text-xs capitalize text-muted-foreground">{c.hint}</span>}
                  {c.shortcut && <kbd className="rounded border bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground">{c.shortcut}</kbd>}
                  {active && <CornerDownLeft className="size-3.5 shrink-0 text-muted-foreground" />}
                </div>
              );
            })}
          </div>
        ))}
      </div>
      <div className="flex items-center gap-4 border-t px-4 py-2 text-[11px] text-muted-foreground">
        <span><kbd className="font-sans">↑ ↓</kbd> to move</span>
        <span><kbd className="font-sans">Enter</kbd> to open</span>
        <span className="ml-auto">Ctrl+K anywhere</span>
      </div>
    </div>
  );
}
