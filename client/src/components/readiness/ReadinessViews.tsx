import { useMemo, useState, type ReactNode } from 'react';
import {
  ArrowRight,
  BadgeCheck,
  CheckCircle2,
  CircleDashed,
  FileWarning,
  KeyRound,
  LayoutList,
  Lightbulb,
  ListChecks,
  PencilLine,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  TriangleAlert,
  Wand2,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  composeWithFacts,
  FACT_FIELDS,
  type CategoryDelta,
  type ClaimClass,
  type CriticalCheck,
  type FactKey,
  type KeywordMatch,
  type OptimizationChange,
  type OptimizationPass,
  type ProjectInsight,
  type ReadinessBlocker,
  type ReadinessReport,
  type ReadinessStatus,
  type SmartQuestion,
  type WithFactsResult,
} from '@resumeforge/shared';
import { api, errorMessage } from '@/lib/api';
import { cn, scoreTone, toneText, type Tone } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { ProgressBar } from '@/components/ui/misc';
import { ScoreRing } from '@/components/analysis/ScoreRing';
import { DiffViewer } from '@/components/analysis/DiffViewer';

export const STATUS_TONE: Record<ReadinessStatus, Tone> = {
  excellent: 'good',
  ready: 'good',
  needs_improvement: 'ok',
  significant: 'warn',
  not_ready: 'bad',
  action_required: 'warn',
  baseline: 'none',
};

const toneBadge: Record<Tone, 'success' | 'primary' | 'warning' | 'danger' | 'muted'> = { good: 'success', ok: 'primary', warn: 'warning', bad: 'danger', none: 'muted' };

const SHORT_STATUS: Record<ReadinessStatus, string> = {
  excellent: 'Excellent',
  ready: 'ATS Ready',
  needs_improvement: 'Needs improvement',
  significant: 'Needs work',
  not_ready: 'Not ready',
  action_required: 'Action required',
  baseline: 'Baseline',
};

export function StatusBadge({ status, label, className }: { status: ReadinessStatus; label: string; className?: string }) {
  const tone = STATUS_TONE[status];
  const Icon = status === 'ready' || status === 'excellent' ? ShieldCheck : status === 'baseline' ? CircleDashed : ShieldAlert;
  return <Badge variant={toneBadge[tone]} className={cn('text-sm', className)}><Icon /> {label}</Badge>;
}

// ---------------------------------------------------------------------------
// Hero: status gate + three scores
// ---------------------------------------------------------------------------

export function HeadlineScores({ readiness, jobMatch, quality }: { readiness: number; jobMatch: number | null; quality: number }) {
  const tiles = [
    { label: 'ATS Readiness', v: readiness, hint: 'Parsing + alignment benchmark' },
    { label: 'Job Match', v: jobMatch, hint: 'Fit with this job description' },
    { label: 'Resume Quality', v: quality, hint: 'How well it reads to a human' },
  ];
  return (
    <div className="grid grid-cols-3 gap-2">
      {tiles.map((t) => (
        <div key={t.label} className="rounded-lg border p-3">
          <div className="text-xs text-muted-foreground">{t.label}</div>
          <div className={cn('mt-1 text-2xl font-semibold tabular-nums', toneText[scoreTone(t.v)])}>{t.v ?? '—'}</div>
          <div className="text-[11px] text-muted-foreground">{t.hint}</div>
        </div>
      ))}
    </div>
  );
}

export function ReadinessHero({ r }: { r: ReadinessReport }) {
  const toGo = Math.max(0, r.threshold - r.score);
  return (
    <Card>
      <CardContent className="grid gap-6 pt-6 md:grid-cols-[auto_minmax(0,1fr)] md:items-center">
        <ScoreRing value={r.score} label="ATS Readiness" caption={SHORT_STATUS[r.status]} sublabel={r.jobContext?.role || r.jobContext?.company || undefined} />
        <div className="grid gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status={r.status} label={r.statusLabel} />
            {r.exportVerified && <Badge variant="muted"><BadgeCheck /> Measured on your exported PDF</Badge>}
            {r.studentMode && <Badge variant="primary">Student / fresh graduate mode</Badge>}
          </div>
          <p className={cn('text-lg font-medium', r.ready && 'text-success')}>{r.headline}</p>
          {r.jobContext && <p className="text-sm text-muted-foreground">{r.jobContext.basis}</p>}
          {!r.ready && r.status !== 'baseline' && (
            <p className="text-sm text-muted-foreground">
              {toGo > 0 ? <>Needs <span className="font-medium text-foreground">{toGo} more point{toGo === 1 ? '' : 's'}</span> to reach {r.threshold}</> : <>Score is above {r.threshold}</>}
              {r.criticalChecks.some((c) => !c.passed) ? <> and <span className="font-medium text-foreground">{r.criticalChecks.filter((c) => !c.passed).length} critical check{r.criticalChecks.filter((c) => !c.passed).length === 1 ? '' : 's'}</span> must pass.</> : '.'}
            </p>
          )}
          <HeadlineScores readiness={r.headlineScores.readiness} jobMatch={r.headlineScores.jobMatch} quality={r.headlineScores.quality} />
        </div>
      </CardContent>
    </Card>
  );
}

export function Disclaimer({ text }: { text: string }) {
  return <p className="rounded-lg border border-dashed p-3 text-xs text-muted-foreground">{text}</p>;
}

// ---------------------------------------------------------------------------
// Critical checks (the gate)
// ---------------------------------------------------------------------------

export function CriticalChecklist({ checks }: { checks: CriticalCheck[] }) {
  const failed = checks.filter((c) => !c.passed).length;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><ListChecks className="size-4" /> Critical checks</CardTitle>
        <CardDescription>{failed ? `${failed} of ${checks.length} failed — every critical check must pass for ATS Ready status, whatever the score.` : `All ${checks.length} critical checks pass.`}</CardDescription>
      </CardHeader>
      <CardContent>
        <ul className="grid gap-2">
          {checks.map((c) => (
            <li key={c.id} className="flex gap-2.5 text-sm">
              {c.passed ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" aria-label="Passed" /> : <XCircle className="mt-0.5 size-4 shrink-0 text-danger" aria-label="Failed" />}
              <div className="min-w-0">
                <div className={cn(!c.passed && 'font-medium')}>{c.label}</div>
                <div className="text-xs text-muted-foreground">{c.detail}{!c.passed && <> <span className="text-foreground">Fix: {c.fix}</span></>}</div>
              </div>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Blockers: exactly what stands between the resume and 80+
// ---------------------------------------------------------------------------

const BLOCKER_ICON: Record<ReadinessBlocker['kind'], typeof KeyRound> = {
  critical: ShieldAlert,
  keyword: KeyRound,
  evidence: FileWarning,
  content: PencilLine,
  relevance: ListChecks,
  formatting: LayoutList,
  structure: LayoutList,
  skills: KeyRound,
};

const FIX_LABEL: Record<ReadinessBlocker['fix'], { label: string; variant: 'primary' | 'warning' | 'muted' }> = {
  auto: { label: 'Fix All can fix this', variant: 'primary' },
  'user-input': { label: 'Needs your input', variant: 'warning' },
  manual: { label: 'Edit manually', variant: 'muted' },
};

export function BlockerList({ r, onFixAll, fixing, fixAllLabel = 'Fix All', renderAction }: { r: ReadinessReport; onFixAll?: () => void; fixing?: boolean; fixAllLabel?: string; renderAction?: (b: ReadinessBlocker) => ReactNode }) {
  const autoCount = r.blockers.filter((b) => b.fix === 'auto').length;
  if (!r.blockers.length) {
    return (
      <Card>
        <CardHeader><CardTitle className="flex items-center gap-2"><ShieldCheck className="size-4 text-success" /> Nothing is blocking this resume</CardTitle></CardHeader>
      </Card>
    );
  }
  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
        <div>
          <CardTitle className="flex items-center gap-2"><TriangleAlert className="size-4 text-warning" /> {r.ready ? 'Optional polish' : 'What’s blocking 80+'}</CardTitle>
          <CardDescription>Ordered by impact. Points are the benchmark points each fix can recover.</CardDescription>
        </div>
        {onFixAll && (
          <Button onClick={onFixAll} loading={fixing}>
            <Wand2 /> {fixAllLabel}{autoCount ? ` (${autoCount})` : ''}
          </Button>
        )}
      </CardHeader>
      <CardContent>
        <ol className="grid gap-2">
          {r.blockers.map((b, i) => {
            const Icon = BLOCKER_ICON[b.kind];
            const fix = FIX_LABEL[b.fix];
            return (
              <li key={b.id} className="flex gap-3 rounded-lg border p-3">
                <div className="flex size-6 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-semibold tabular-nums">{i + 1}</div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Icon className={cn('size-4', b.kind === 'critical' ? 'text-danger' : 'text-muted-foreground')} />
                    <span className="font-medium">{b.title}</span>
                    <Badge variant={fix.variant}>{fix.label}</Badge>
                  </div>
                  <p className="mt-1 text-sm text-muted-foreground">{b.detail}</p>
                  {renderAction && <div className="mt-1.5">{renderAction(b)}</div>}
                </div>
                <div className="shrink-0 text-right text-sm tabular-nums">
                  {b.kind === 'critical' ? <Badge variant="danger">Required</Badge> : <span className="font-semibold text-foreground">+{b.points}</span>}
                </div>
              </li>
            );
          })}
        </ol>
        {onFixAll && (
          <p className="mt-3 text-xs text-muted-foreground">
            Fix All proposes up to 3 optimization passes for your approval. It only suggests changes that are verified against your own resume — it never adds skills, metrics or responsibilities you haven’t stated. Approved changes are saved to a tailored copy; your master resume is never changed.
          </p>
        )}
      </CardContent>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Before / after
// ---------------------------------------------------------------------------

export function BeforeAfter({
  before,
  after,
  deltas,
  passes,
}: {
  before: { readiness: number; jobMatch: number | null; quality: number; statusLabel: string; status: ReadinessStatus };
  after: { readiness: number; jobMatch: number | null; quality: number; statusLabel: string; status: ReadinessStatus };
  deltas: CategoryDelta[];
  passes: OptimizationPass[];
}) {
  const rows = [
    { label: 'ATS Readiness', b: before.readiness, a: after.readiness },
    { label: 'Job Match', b: before.jobMatch, a: after.jobMatch },
    { label: 'Resume Quality', b: before.quality, a: after.quality },
  ];
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><Sparkles className="size-4" /> Before and after</CardTitle>
        <CardDescription>Every pass was re-scored by the same frozen benchmark on a freshly exported PDF.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-5">
        <div className="grid gap-2 sm:grid-cols-3">
          {rows.map((x) => {
            const d = x.a !== null && x.b !== null ? x.a - x.b : null;
            return (
              <div key={x.label} className="rounded-lg border p-3">
                <div className="text-xs text-muted-foreground">{x.label}</div>
                <div className="mt-1 flex items-baseline gap-2 tabular-nums">
                  <span className="text-lg text-muted-foreground">{x.b ?? '—'}</span>
                  <ArrowRight className="size-3.5 self-center text-muted-foreground" />
                  <span className={cn('text-2xl font-semibold', toneText[scoreTone(x.a)])}>{x.a ?? '—'}</span>
                  {d !== null && d !== 0 && <span className={cn('text-sm font-medium', d > 0 ? 'text-success' : 'text-danger')}>{d > 0 ? '+' : ''}{d}</span>}
                </div>
              </div>
            );
          })}
        </div>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <StatusBadge status={before.status} label={before.statusLabel} /> <ArrowRight className="size-4 text-muted-foreground" /> <StatusBadge status={after.status} label={after.statusLabel} />
        </div>
        <div>
          <div className="mb-2 text-sm font-medium">Category changes</div>
          <div className="divide-y rounded-lg border">
            {deltas.map((d) => (
              <div key={d.key} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-3 py-2 text-sm sm:grid-cols-[180px_minmax(0,1fr)_auto]">
                <span>{d.label}</span>
                <div className="hidden sm:block"><ProgressBar value={(d.after / d.max) * 100} label={d.label} /></div>
                <span className="tabular-nums">
                  <span className="text-muted-foreground">{fmt(d.before)} → </span>
                  <span className="font-medium">{fmt(d.after)}</span>
                  <span className="text-muted-foreground">/{d.max}</span>
                  {d.delta !== 0 && <span className={cn('ml-2 font-medium', d.delta > 0 ? 'text-success' : 'text-danger')}>{d.delta > 0 ? '+' : ''}{fmt(d.delta)}</span>}
                </span>
              </div>
            ))}
          </div>
        </div>
        {passes.length > 0 && (
          <div>
            <div className="mb-2 text-sm font-medium">Optimization passes</div>
            <ol className="grid gap-1 text-sm text-muted-foreground">
              {passes.map((p) => (
                <li key={p.pass}>Pass {p.pass}: {p.scoreBefore} → {p.scoreAfter} · {p.note}{p.rejected ? ` ${p.rejected} candidate change${p.rejected === 1 ? ' was' : 's were'} skipped because they did not improve the benchmark.` : ''}</li>
              ))}
            </ol>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

const fmt = (n: number) => String(Math.round(n * 10) / 10);

// ---------------------------------------------------------------------------
// Resume Truth System
// ---------------------------------------------------------------------------

const CLAIM_META: Record<ClaimClass, { label: string; variant: 'success' | 'primary' | 'default' | 'warning' | 'danger'; help: string }> = {
  verified: { label: 'Verified', variant: 'success', help: 'Already stated in your resume.' },
  'user-provided': { label: 'User provided', variant: 'primary', help: 'Comes from information you entered.' },
  derived: { label: 'Derived', variant: 'default', help: 'Rephrased from your own words — no new facts.' },
  'needs-verification': { label: 'Needs verification', variant: 'warning', help: 'Plausible but not stated — confirm before using.' },
  unsupported: { label: 'Unsupported', variant: 'danger', help: 'Not supported by your resume — never applied.' },
};

export function ClaimBadge({ c }: { c: ClaimClass }) {
  const m = CLAIM_META[c];
  return <Badge variant={m.variant} title={m.help}>{m.label}</Badge>;
}

export function ChangeList({ changes, title }: { changes: OptimizationChange[]; title?: string }) {
  if (!changes.length) return null;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><CheckCircle2 className="size-4 text-success" /> {title ?? 'Improvements made'} ({changes.length})</CardTitle>
        <CardDescription>Each change is labeled with where its content came from. Nothing was invented.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3">
        {changes.map((c) => (
          <div key={`${c.id}-${c.pass}`} className="rounded-lg border p-3">
            <div className="mb-2 flex flex-wrap items-center gap-2 text-sm">
              <span className="font-medium">{c.context}</span>
              <span className="text-muted-foreground">· {c.title}</span>
              <ClaimBadge c={c.claimClass} />
              {c.source === 'ai' && <Badge variant="muted">AI-assisted</Badge>}
            </div>
            {c.before ? <DiffViewer before={c.before} after={c.after} mode="inline" /> : <p className="text-sm">{c.after}</p>}
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Smart questions
// ---------------------------------------------------------------------------

export function SmartQuestionCard({ q, versionId, onApplied, onSkip }: { q: SmartQuestion; versionId: string; onApplied: (r: WithFactsResult) => void; onSkip: () => void }) {
  const [checked, setChecked] = useState<Partial<Record<FactKey, boolean>>>({});
  const [values, setValues] = useState<Partial<Record<FactKey, string>>>({});
  const [saving, setSaving] = useState(false);
  const facts = useMemo(() => Object.fromEntries(q.fields.filter((f) => checked[f] && values[f]?.trim()).map((f) => [f, values[f]!.trim()])) as Partial<Record<FactKey, string>>, [q.fields, checked, values]);
  const preview = useMemo(() => composeWithFacts(q.original, facts), [q.original, facts]);

  const apply = async () => {
    setSaving(true);
    try {
      const r = await api<WithFactsResult>('/improve/with-facts', {
        body: { versionId, target: { section: q.target.section, itemId: q.target.itemId, index: q.target.index }, original: q.original, facts, apply: true },
      });
      toast.success('Bullet updated with your results');
      onApplied(r);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="rounded-lg border p-4">
      <div className="text-xs text-muted-foreground">{q.context}</div>
      <p className="mt-1 text-sm">“{q.original}”</p>
      <p className="mt-3 text-sm font-medium">{q.prompt}</p>
      <div className="mt-2 grid gap-2 sm:grid-cols-2">
        {q.fields.map((f) => (
          <div key={f} className="grid gap-1.5">
            <label className="flex cursor-pointer items-center gap-2 text-sm">
              <input type="checkbox" className="size-4 accent-[var(--color-primary)]" checked={Boolean(checked[f])} onChange={(e) => setChecked((c) => ({ ...c, [f]: e.target.checked }))} />
              {FACT_FIELDS[f].label}
            </label>
            {checked[f] && (
              <Input value={values[f] ?? ''} maxLength={80} placeholder={FACT_FIELDS[f].placeholder} aria-label={FACT_FIELDS[f].label} onChange={(e) => setValues((v) => ({ ...v, [f]: e.target.value }))} />
            )}
          </div>
        ))}
      </div>
      {preview.added && (
        <div className="mt-3 rounded-lg bg-muted/60 p-3 text-sm">
          <div className="mb-1 flex items-center gap-2 text-xs text-muted-foreground">Preview <ClaimBadge c="user-provided" /></div>
          {preview.text}
        </div>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        <Button size="sm" onClick={apply} loading={saving} disabled={!preview.added}><PencilLine /> Update bullet</Button>
        <Button size="sm" variant="ghost" onClick={onSkip}>Skip — I don’t know</Button>
      </div>
    </div>
  );
}

export function SmartQuestions({ questions, versionId, onApplied }: { questions: SmartQuestion[]; versionId: string; onApplied: (r: WithFactsResult) => void }) {
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const visible = questions.filter((q) => !hidden.has(q.id));
  if (!visible.length) return null;
  const hide = (id: string) => setHidden((h) => new Set(h).add(id));
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><Lightbulb className="size-4" /> Smart questions</CardTitle>
        <CardDescription>We never invent numbers. If you know a real result, tick it and enter it — the bullet is rebuilt using only what you provide.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3">
        {visible.slice(0, 5).map((q) => (
          <SmartQuestionCard key={q.id} q={q} versionId={versionId} onSkip={() => hide(q.id)} onApplied={(r) => { hide(q.id); onApplied(r); }} />
        ))}
        {visible.length > 5 && <p className="text-xs text-muted-foreground">{visible.length - 5} more question{visible.length - 5 === 1 ? '' : 's'} after these.</p>}
      </CardContent>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Projects
// ---------------------------------------------------------------------------

export function ProjectFacetsView({ projects, renderAction }: { projects: ProjectInsight[]; renderAction?: (p: ProjectInsight) => ReactNode }) {
  if (!projects.length) return null;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Project optimization</CardTitle>
        <CardDescription>Strong project entries show the problem, your solution, the technology, its complexity, your contribution, the result and the scale.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3">
        {projects.map((p) => (
          <div key={p.itemId} className="rounded-lg border p-3">
            <div className="flex items-center justify-between gap-2 text-sm">
              <span className="truncate font-medium">{p.name || 'Untitled project'}</span>
              <span className="flex shrink-0 items-center gap-2 tabular-nums text-muted-foreground">{renderAction?.(p)}{p.completeness}% complete</span>
            </div>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {p.facets.map((f) => (
                <Badge key={f.key} variant={f.present ? 'success' : 'muted'} title={f.evidence}>
                  {f.present ? <CheckCircle2 /> : <CircleDashed />} {f.label}
                </Badge>
              ))}
            </div>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Verified job requirements vs general recommendations
// ---------------------------------------------------------------------------

const STRENGTH_LABEL: Record<KeywordMatch['strength'], { label: string; variant: 'success' | 'primary' | 'warning' | 'muted' | 'danger' }> = {
  strong: { label: 'Demonstrated', variant: 'success' },
  implied: { label: 'Implied', variant: 'primary' },
  listed: { label: 'Listed only', variant: 'warning' },
  mentioned: { label: 'Mentioned', variant: 'warning' },
  missing: { label: 'Missing', variant: 'danger' },
};

const IMPORTANCE_GROUPS: Array<{ key: KeywordMatch['importance']; label: string; hint: string }> = [
  { key: 'critical', label: 'Critical', hint: 'Required in the job description' },
  { key: 'important', label: 'Important', hint: 'Mentioned repeatedly or as a core responsibility' },
  { key: 'nice', label: 'Nice to have', hint: 'Preferred or bonus' },
];

export function JobRequirements({ keywords, basis, renderAction }: { keywords: KeywordMatch[]; basis?: string; renderAction?: (k: KeywordMatch) => ReactNode }) {
  const items = keywords.filter((k) => k.category !== 'soft');
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><BadgeCheck className="size-4" /> Job requirements</CardTitle>
        <CardDescription>{basis ?? 'Extracted from the job description you provided.'} Strength shows how your resume evidences each one.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        {!items.length && <p className="text-sm text-muted-foreground">No specific requirements were detected.</p>}
        {IMPORTANCE_GROUPS.map((g) => {
          const group = items.filter((k) => k.importance === g.key).slice(0, 14);
          if (!group.length) return null;
          return (
            <div key={g.key}>
              <div className="mb-1.5 flex items-baseline gap-2 text-xs"><span className="font-semibold uppercase tracking-wide">{g.label}</span><span className="text-muted-foreground">{g.hint}</span></div>
              <ul className="grid gap-1.5">
                {group.map((k) => {
                  const st = STRENGTH_LABEL[k.strength];
                  return (
                    <li key={k.term} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                      <span className="min-w-0 truncate">{k.term}</span>
                      <span className="flex items-center gap-1">
                        {renderAction?.(k)}
                        <Badge variant={st.variant} title={k.supporting?.length ? `Supported by ${k.supporting.join(', ')}` : undefined}>{st.label}{k.strength === 'implied' && k.supporting?.length ? ` by ${k.supporting.slice(0, 2).join(', ')}` : ''}</Badge>
                      </span>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </CardContent>
    </Card>
  );
}

export function GeneralRecommendations({ items }: { items: string[] }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><Lightbulb className="size-4" /> General industry recommendations</CardTitle>
        <CardDescription>Common best practice for this kind of role — not requirements from this job description, and not specific to any employer’s ATS.</CardDescription>
      </CardHeader>
      <CardContent>
        {items.length ? <ul className="grid gap-1.5 text-sm">{items.map((x) => <li key={x}>• {x}</li>)}</ul> : <p className="text-sm text-muted-foreground">Nothing to add.</p>}
      </CardContent>
    </Card>
  );
}
