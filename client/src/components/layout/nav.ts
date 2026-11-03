import { Briefcase, Compass, FilePenLine, FileUp, Files, GraduationCap, HelpCircle, LayoutDashboard, LineChart, PenTool, Settings, ShieldCheck, Target, Wand2, type LucideIcon } from 'lucide-react';

export interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  /** exact match only */
  end?: boolean;
  /** words the command palette also matches */
  keywords?: string;
}

export interface NavGroup {
  label: string | null;
  items: NavItem[];
}

/** Main navigation, grouped like a Windows 11 NavigationView. */
export const NAV_GROUPS: NavGroup[] = [
  { label: null, items: [{ to: '/', label: 'Home', icon: LayoutDashboard, end: true, keywords: 'dashboard overview start' }] },
  {
    label: 'Resumes',
    items: [
      { to: '/resumes', label: 'My Resumes', icon: Files, end: true, keywords: 'versions list documents' },
      { to: '/builder', label: 'Resume Builder', icon: FilePenLine, keywords: 'edit write editor' },
      { to: '/resumes/import', label: 'Import', icon: FileUp, keywords: 'upload pdf docx parse' },
    ],
  },
  {
    label: 'Improve',
    items: [
      { to: '/ats', label: 'ATS Analyzer', icon: ShieldCheck, keywords: 'score readiness check' },
      { to: '/match', label: 'Job Matcher', icon: Target, keywords: 'job description keywords match' },
      { to: '/optimize', label: 'Optimize', icon: Wand2, keywords: 'tailor rewrite improve' },
      { to: '/toolkit', label: 'Toolkit', icon: PenTool, keywords: 'cover letter interview questions writing check rewrite section' },
    ],
  },
  {
    label: 'Career',
    items: [
      { to: '/applications', label: 'Applications', icon: Briefcase, keywords: 'jobs tracker applied interview' },
      { to: '/career', label: 'Career Intelligence', icon: Compass, keywords: 'roles skills roadmap' },
      { to: '/analytics', label: 'Progress', icon: LineChart, keywords: 'analytics history trend' },
      { to: '/learn', label: 'Learn', icon: GraduationCap, keywords: 'prompts courses' },
    ],
  },
];

export const NAV_FOOTER: NavItem[] = [
  { to: '/help', label: 'Help', icon: HelpCircle, keywords: 'how scoring works faq' },
  { to: '/settings', label: 'Settings', icon: Settings, keywords: 'preferences ai account privacy theme' },
];

export const ALL_NAV: NavItem[] = [...NAV_GROUPS.flatMap((g) => g.items), ...NAV_FOOTER];

/** Is this nav item the current page? (The builder lives at /resumes/:id/edit.) */
export function isActive(item: NavItem, pathname: string): boolean {
  if (item.to === '/builder' && /^\/resumes\/[^/]+\/(edit|preview)/.test(pathname)) return true;
  if (item.to === '/resumes' && pathname.startsWith('/analysis/')) return true;
  if (item.end) return pathname === item.to;
  return pathname === item.to || pathname.startsWith(`${item.to}/`);
}
