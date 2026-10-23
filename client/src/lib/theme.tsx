import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { bridge } from './bridge';

type Theme = 'light' | 'dark' | 'system';
const Ctx = createContext<{ theme: Theme; resolved: 'light' | 'dark'; setTheme: (t: Theme) => void }>({ theme: 'system', resolved: 'light', setTheme: () => {} });

function read(): Theme {
  try { return (localStorage.getItem('rf.theme') as Theme) || 'system'; } catch { return 'system'; }
}

const HEX = /^#[0-9a-f]{6}$/i;

/**
 * Light / dark / system theme, plus the Windows integration of the desktop app:
 * Mica window material, the custom title bar, and the system accent colour.
 */
export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<Theme>(read);
  const [systemDark, setSystemDark] = useState(() => window.matchMedia('(prefers-color-scheme: dark)').matches);
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const fn = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    mq.addEventListener('change', fn);
    return () => mq.removeEventListener('change', fn);
  }, []);
  const resolved = theme === 'system' ? (systemDark ? 'dark' : 'light') : theme;

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', resolved === 'dark');
    bridge().setTheme?.(resolved === 'dark');
  }, [resolved]);

  // Windows: Mica, title bar overlay and accent colour (set once; accent follows Windows settings)
  useEffect(() => {
    const b = bridge();
    const root = document.documentElement;
    if (b.mica) root.dataset.mica = '';
    if (b.titleBarOverlay) root.dataset.overlay = '';
    if (b.desktop) root.dataset.desktop = '';
    const applyAccent = (hex?: string) => { if (hex && HEX.test(hex)) root.style.setProperty('--sys-accent', hex); };
    applyAccent(b.accentColor);
    return b.onAccentColor?.(applyAccent);
  }, []);

  const setTheme = useCallback((t: Theme) => {
    // a short cross-fade instead of a hard flash when switching themes
    const root = document.documentElement;
    root.classList.add('theme-transition');
    window.setTimeout(() => root.classList.remove('theme-transition'), 350);
    setThemeState(t);
    try { localStorage.setItem('rf.theme', t); } catch { /* storage unavailable */ }
  }, []);
  return <Ctx.Provider value={{ theme, resolved, setTheme }}>{children}</Ctx.Provider>;
}

export const useTheme = () => useContext(Ctx);
