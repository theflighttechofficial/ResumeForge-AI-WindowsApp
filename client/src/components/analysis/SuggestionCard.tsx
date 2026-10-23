import { useState, type ReactNode } from 'react';
import { AlertCircle, AlertTriangle, ChevronDown, Info, Lightbulb, OctagonAlert } from 'lucide-react';
import type { Severity, Suggestion } from '@resumeforge/shared';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { TruthBadge } from './TruthBadge';
import { DiffViewer } from './DiffViewer';
import { ImpactChips } from './ImpactChips';

const SEV: Record<Severity, { icon: typeof Info; cls: string; label: string }> = {
  critical: { icon: OctagonAlert, cls: 'text-danger', label: 'Critical' },
  high: { icon: AlertCircle, cls: 'text-danger', label: 'High' },
  medium: { icon: AlertTriangle, cls: 'text-warning', label: 'Medium' },
  low: { icon: Lightbulb, cls: 'text-primary', label: 'Low' },
  info: { icon: Info, cls: 'text-muted-foreground', label: 'Info' },
};

export const TYPE_LABEL: Record<string, string> = {
  keyword: 'Keyword', bullet: 'Bullet', impact: 'Impact', quantification: 'Quantification', redundancy: 'Redundancy', structure: 'Structure',
  formatting: 'Formatting', summary: 'Summary', skills: 'Skills', length: 'Length', contact: 'Contact', relevance: 'Relevance',
};

/** Explainable recommendation: What is wrong / Why it matters / How to fix it. */
export function SuggestionCard({ s, actions, defaultOpen, showDiff = true }: { s: Suggestion; actions?: ReactNode; defaultOpen?: boolean; showDiff?: boolean }) {
  const [open, setOpen] = useState(Boolean(defaultOpen));
  const sev = SEV[s.severity];
  return (
    <div className={cn('rounded-xl border bg-card transition-colors', s.status === 'accepted' || s.status === 'edited' ? 'border-success/40' : s.status === 'rejected' ? 'opacity-60' : '')}>
      <button className="flex w-full items-start gap-3 p-4 text-left cursor-pointer" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        <sev.icon className={cn('mt-0.5 size-4 shrink-0', sev.cls)} aria-label={`${sev.label} severity`} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-sm font-medium">{s.title}</span>
            <Badge variant="muted">{TYPE_LABEL[s.type] ?? s.type}</Badge>
            {s.source === 'ai' && <Badge variant="primary">AI</Badge>}
            <TruthBadge status={s.truthStatus} reasons={s.truthReasons} />
            <ImpactChips impact={s.impact} />
          </div>
          {!open && <p className="mt-1 line-clamp-1 text-sm text-muted-foreground">{s.what}</p>}
          {s.evidence && !open && <p className="mt-0.5 text-xs text-muted-foreground/80">{s.evidence}</p>}
        </div>
        <ChevronDown className={cn('mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform', open && 'rotate-180')} />
      </button>
      {open && (
        <div className="grid gap-3 border-t px-4 py-4 text-sm">
          <dl className="grid gap-2.5">
            <div><dt className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">What is wrong</dt><dd className="mt-0.5">{s.what}</dd></div>
            <div><dt className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Why it matters</dt><dd className="mt-0.5">{s.why}</dd></div>
            <div><dt className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">How to fix it</dt><dd className="mt-0.5">{s.how}</dd></div>
            {s.evidence && <div><dt className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Where</dt><dd className="mt-0.5 text-muted-foreground">{s.evidence}</dd></div>}
          </dl>
          {showDiff && s.original && s.suggested && <DiffViewer before={s.original} after={s.suggested} />}
          {showDiff && !s.original && s.suggested && <div className="rounded-lg border bg-success/[0.04] p-3 text-sm">{s.suggested}</div>}
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </div>
      )}
    </div>
  );
}
