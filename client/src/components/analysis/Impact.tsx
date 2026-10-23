import type { ReactNode } from 'react';
import { motion } from 'framer-motion';
import { ArrowRight, BadgeCheck, FlaskConical, Gauge, Sparkles } from 'lucide-react';
import type { AnalysisReport, Suggestion } from '@resumeforge/shared';
import { cn, scoreTone, toneText } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { SuggestionCard } from './SuggestionCard';
export { ImpactChips } from './ImpactChips';

const fmt = (n: number) => `${n > 0 ? '+' : ''}${Number.isInteger(n) ? n : n.toFixed(1)}`;

/** A small step chart: the overall score after each verified fix, in the order that raises it most. */
function StepChart({ start, steps }: { start: number; steps: number[] }) {
  const values = [start, ...steps];
  const min = Math.max(0, Math.min(...values) - 6);
  const max = Math.min(100, Math.max(...values, 80) + 4);
  const W = 100;
  const H = 40;
  const x = (i: number) => (values.length === 1 ? W / 2 : (i / (values.length - 1)) * W);
  const y = (v: number) => H - ((v - min) / (max - min || 1)) * H;
  const d = values.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(2)},${y(v).toFixed(2)}`).join(' ');
  const area = `${d} L${W},${H} L0,${H} Z`;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="h-24 w-full overflow-visible" role="img" aria-label={`Overall score from ${start} to ${values[values.length - 1]} across ${steps.length} fixes`}>
      <defs>
        <linearGradient id="fixplan-fill" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stopColor="var(--color-primary)" stopOpacity="0.28" />
          <stop offset="100%" stopColor="var(--color-primary)" stopOpacity="0" />
        </linearGradient>
      </defs>
      {max >= 80 && <line x1="0" x2={W} y1={y(80)} y2={y(80)} stroke="var(--color-success)" strokeDasharray="2 2" strokeWidth="0.5" vectorEffect="non-scaling-stroke" />}
      <motion.path d={area} fill="url(#fixplan-fill)" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.8 }} />
      <motion.path d={d} fill="none" stroke="var(--color-primary)" strokeWidth="2" vectorEffect="non-scaling-stroke" strokeLinejoin="round" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 1, ease: [0.1, 0.9, 0.2, 1] }} />
      {values.map((v, i) => <circle key={i} cx={x(i)} cy={y(v)} r="1.6" fill="var(--color-card)" stroke="var(--color-primary)" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />)}
    </svg>
  );
}

/**
 * "Your fastest path to a higher score": the verified one-click fixes, applied one after
 * another in the order that raises the ATS score most, with the real score after each step.
 */
export function FixPlanCard({ report, action }: { report: AnalysisReport; action?: ReactNode }) {
  const plan = report.fixPlan;
  if (!plan) return null;
  if (!plan.steps.length && !plan.potential.length) return null;
  const hasSteps = plan.steps.length > 0;
  const metrics: Array<{ label: string; from: number; to: number }> = [
    { label: 'ATS Readiness', from: plan.start.ats, to: plan.end.ats },
    { label: 'Resume Quality', from: plan.start.quality, to: plan.end.quality },
    ...(plan.start.match !== null && plan.end.match !== null ? [{ label: 'Job Match', from: plan.start.match, to: plan.end.match }] : []),
    { label: 'Overall', from: plan.start.overall, to: plan.end.overall },
  ];
  const stepGain = (i: number) => {
    const prev = i === 0 ? plan.start : plan.steps[i - 1];
    const cur = plan.steps[i];
    const parts: string[] = [];
    if (cur.ats !== prev.ats) parts.push(`${fmt(cur.ats - prev.ats)} ATS`);
    if (cur.quality !== prev.quality) parts.push(`${fmt(cur.quality - prev.quality)} quality`);
    if (cur.match !== null && prev.match !== null && cur.match !== prev.match) parts.push(`${fmt(cur.match - prev.match)} match`);
    return parts.join(' · ') || 'small gain';
  };
  return (
    <Card className="overflow-hidden">
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <CardTitle className="flex items-center gap-2"><Gauge className="size-4 text-primary" /> {hasSteps ? 'Fastest path to a higher score' : 'What could still raise this score'}</CardTitle>
          <CardDescription>{hasSteps ? 'Each fix was applied to a copy of your resume and scored again with the same engine — these are measured results, not estimates.' : 'None of the safe one-click fixes raise the score further. These need facts only you can provide.'}</CardDescription>
        </div>
        {action}
      </CardHeader>
      <CardContent className="grid gap-5">
        {hasSteps && (
          <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,300px)] md:items-center">
            <StepChart start={plan.start.overall} steps={plan.steps.map((s) => s.overall)} />
            <div className="grid gap-1.5">
              {metrics.map((m) => (
                <div key={m.label} className="flex items-center gap-2 text-sm">
                  <span className="w-28 text-xs text-muted-foreground">{m.label}</span>
                  <span className={cn('w-8 text-right font-semibold tabular-nums', toneText[scoreTone(m.from)])}>{m.from}</span>
                  <ArrowRight className="size-3.5 text-muted-foreground" />
                  <span className={cn('w-8 font-semibold tabular-nums', toneText[scoreTone(m.to)])}>{m.to}</span>
                  {m.to !== m.from && <span className="text-xs font-semibold text-success tabular-nums">{fmt(m.to - m.from)}</span>}
                </div>
              ))}
              {plan.end.ready && !plan.start.ready && <Badge variant="success" className="w-fit"><BadgeCheck /> Reaches ATS Ready</Badge>}
            </div>
          </div>
        )}
        {hasSteps && (
          <ol className="grid gap-1.5">
            {plan.steps.map((s, i) => (
              <motion.li key={s.suggestionId} initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.05 * i, duration: 0.35, ease: [0.1, 0.9, 0.2, 1] }}
                className="flex items-center gap-3 rounded-lg border bg-background/50 px-3 py-2 text-sm">
                <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-accent text-xs font-semibold text-accent-foreground tabular-nums">{i + 1}</span>
                <span className="min-w-0 flex-1 truncate">{s.title}</span>
                {s.ready && !plan.start.ready && !(i > 0 && plan.steps[i - 1].ready) && <Badge variant="success"><BadgeCheck /> Ready</Badge>}
                <span className="shrink-0 text-xs font-semibold tabular-nums text-success">{stepGain(i)}</span>
              </motion.li>
            ))}
          </ol>
        )}
        {plan.potential.length > 0 && (
          <div className="grid gap-2 rounded-lg border border-info/25 bg-info/6 p-3">
            <div className="flex items-center gap-2 text-sm font-semibold"><FlaskConical className="size-4 text-info" /> Only if you really have these skills</div>
            <p className="text-xs text-muted-foreground">The job asks for them and your resume doesn’t show them. ResumeForge never adds a skill for you — add one in the builder only if you can back it up.</p>
            <div className="flex flex-wrap gap-1.5">
              {plan.potential.map((p) => (
                <span key={p.suggestionId} className="inline-flex items-center gap-1.5 rounded-md border bg-card px-2 py-1 text-xs">
                  {p.title.replace(/^Missing keyword: /, '')}
                  <span className="font-semibold text-info tabular-nums">{fmt(p.overall)}</span>
                </span>
              ))}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

/** The recommendations worth doing first, ranked by measured gain (then severity). */
export function TopRecommendations({ suggestions, limit = 6, renderActions, title = 'Highest-impact changes' }: { suggestions: Suggestion[]; limit?: number; renderActions?: (s: Suggestion) => ReactNode; title?: string }) {
  // already ordered by priority; keep "only if you have it" skills to a couple (they repeat the fix plan)
  let potentials = 0;
  const top = suggestions
    .filter((s) => s.severity !== 'info' && s.status !== 'rejected')
    .filter((s) => !s.impact || s.impact.overall > 0 || s.impact.ats > 0 || s.impact.unlocksReady || s.severity === 'critical' || s.severity === 'high')
    .filter((s) => s.impact?.kind !== 'potential' || potentials++ < 2)
    .slice(0, limit);
  if (!top.length) return null;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><Sparkles className="size-4 text-primary" /> {title}</CardTitle>
        <CardDescription>Ranked by how much each change moves your scores. Green numbers are measured; blue ones apply only if you really have the skill.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-2">
        {top.map((s) => <SuggestionCard key={s.id} s={s} actions={renderActions?.(s)} />)}
      </CardContent>
    </Card>
  );
}
