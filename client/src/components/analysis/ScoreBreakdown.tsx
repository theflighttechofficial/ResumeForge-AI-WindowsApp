import { useState } from 'react';
import { ChevronRight, Lock } from 'lucide-react';
import type { ScoreComponent, ScoreSet } from '@resumeforge/shared';
import { cn, scoreTone, toneText } from '@/lib/utils';
import { ProgressBar } from '@/components/ui/misc';

function Row({ c }: { c: ScoreComponent }) {
  const [open, setOpen] = useState(false);
  const pct = (c.score / c.max) * 100;
  return (
    <div className="py-2">
      <button className="flex w-full items-center gap-3 text-left cursor-pointer" onClick={() => setOpen((o) => !o)} aria-expanded={open} disabled={!c.available}>
        <ChevronRight className={cn('size-3.5 text-muted-foreground transition-transform', open && 'rotate-90', !c.available && 'invisible')} />
        <span className={cn('w-36 shrink-0 text-sm', !c.available && 'text-muted-foreground')}>{c.label}</span>
        <div className="flex-1">{c.available ? <ProgressBar value={pct} label={c.label} /> : <div className="flex items-center gap-1.5 text-xs text-muted-foreground"><Lock className="size-3 shrink-0" /> Needs a job description</div>}</div>
        <span className="w-16 shrink-0 text-right text-sm tabular-nums">{c.available ? <><span className={cn('font-semibold', toneText[scoreTone(pct)])}>{Math.round(c.score * 10) / 10}</span><span className="text-muted-foreground">/{c.max}</span></> : <span className="text-muted-foreground">—/{c.max}</span>}</span>
      </button>
      {open && c.available && (
        <div className="ml-[26px] mt-2 rounded-lg bg-muted/60 p-3 text-xs text-muted-foreground">
          <p className="text-foreground/90">{c.explanation}</p>
          {c.details.length > 0 && <ul className="mt-1.5 grid gap-0.5">{c.details.map((d) => <li key={d}>• {d}</li>)}</ul>}
        </div>
      )}
    </div>
  );
}

export function ScoreBreakdown({ scores }: { scores: ScoreSet }) {
  return (
    <div>
      <div className="divide-y">{scores.atsComponents.map((c) => <Row key={c.key} c={c} />)}</div>
      <p className="mt-3 text-xs text-muted-foreground">
        {scores.mode === 'baseline' ? 'Baseline: normalised over the categories that don’t need a job description. ATS Readiness is always measured against a specific job. ' : ''}
        ATS systems vary by employer and configuration. This score is an optimization benchmark, not a guarantee of progression.
      </p>
    </div>
  );
}

export function ScoreTiles({ scores }: { scores: ScoreSet }) {
  const tiles = [
    { label: 'ATS Readiness', v: scores.ats },
    { label: 'Resume Quality', v: scores.contentQuality },
    { label: 'Job match', v: scores.jobMatch },
    { label: 'Formatting', v: scores.formatting },
    { label: 'Overall health', v: scores.overall, strong: true },
  ];
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
      {tiles.map((t) => (
        <div key={t.label} className={cn('rounded-lg border p-3', t.strong && 'bg-accent/50')}>
          <div className="text-xs text-muted-foreground">{t.label}</div>
          <div className={cn('mt-1 text-2xl font-semibold tabular-nums', toneText[scoreTone(t.v)])}>{t.v ?? '—'}</div>
          {t.v === null && <div className="text-[11px] text-muted-foreground">Add a job</div>}
        </div>
      ))}
    </div>
  );
}
