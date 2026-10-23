import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, CircleAlert, FileText, KeyRound, LayoutList, ListChecks, Repeat, Ruler } from 'lucide-react';
import type { AnalysisReport, BulletInsight, Suggestion } from '@resumeforge/shared';
import { cn, pluralize, scoreTone, toneBg } from '@/lib/utils';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Badge } from '@/components/ui/badge';
import { ScoreRing } from './ScoreRing';
import { ScoreBreakdown, ScoreTiles } from './ScoreBreakdown';
import { SuggestionCard, TYPE_LABEL } from './SuggestionCard';
import { FixPlanCard } from './Impact';
import { FormattingChecklist } from './FormattingChecklist';
import { KeywordPanel } from './Keywords';
import { StatusBadge } from '@/components/readiness/ReadinessViews';

const ISSUE_LABEL: Record<string, string> = {
  weak_phrase: 'Weak phrasing', no_action_verb: 'No action verb', no_metric: 'No metric', too_short: 'Too short', too_long: 'Too long',
  first_person: 'First person', passive_voice: 'Passive voice', no_technology: 'No technology', duplicate: 'Duplicate',
};

export function BulletList({ bullets }: { bullets: BulletInsight[] }) {
  if (!bullets.length) return <p className="text-sm text-muted-foreground">No experience or project bullets found.</p>;
  return (
    <ul className="divide-y rounded-xl border">
      {bullets.map((b, i) => (
        <li key={i} className="flex items-start gap-3 p-3">
          <span className={cn('mt-1.5 size-2 shrink-0 rounded-full', toneBg[scoreTone(b.score)])} aria-label={`Bullet score ${b.score}`} />
          <div className="min-w-0 flex-1">
            <p className="text-sm">{b.text}</p>
            <div className="mt-1 flex flex-wrap items-center gap-1.5">
              <span className="text-xs text-muted-foreground">{b.context}</span>
              {b.issues.map((x) => <Badge key={x} variant={x === 'weak_phrase' ? 'danger' : x === 'no_metric' ? 'warning' : 'muted'}>{ISSUE_LABEL[x]}</Badge>)}
              {b.hasMetric && <Badge variant="success">Quantified</Badge>}
            </div>
          </div>
          <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{b.score}</span>
        </li>
      ))}
    </ul>
  );
}

export function SuggestionList({ suggestions, render }: { suggestions: Suggestion[]; render?: (s: Suggestion) => React.ReactNode }) {
  const [type, setType] = useState<string>('all');
  const types = useMemo(() => [...new Set(suggestions.map((s) => s.type))], [suggestions]);
  const list = type === 'all' ? suggestions : suggestions.filter((s) => s.type === type);
  if (!suggestions.length) return <div className="flex items-center gap-2 rounded-xl border p-6 text-sm"><CheckCircle2 className="size-4 text-success" /> No issues found — nice work.</div>;
  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap gap-1.5">
        {['all', ...types].map((t) => (
          <button key={t} onClick={() => setType(t)} className={cn('rounded-full border px-2.5 py-1 text-xs cursor-pointer', type === t ? 'border-primary bg-accent text-accent-foreground' : 'text-muted-foreground hover:bg-muted')}>
            {t === 'all' ? `All (${suggestions.length})` : `${TYPE_LABEL[t] ?? t} (${suggestions.filter((s) => s.type === t).length})`}
          </button>
        ))}
      </div>
      {list.map((s) => <div key={s.id}>{render ? render(s) : <SuggestionCard s={s} />}</div>)}
    </div>
  );
}

export function AnalysisReportView({ report, title = 'ATS analysis' }: { report: AnalysisReport; title?: string }) {
  const s = report.scores;
  // suggestions arrive ordered by measured impact; show the ones that actually move the score (or are serious)
  const topIssues = report.suggestions
    .filter((x) => x.severity !== 'info' && ((x.impact && (x.impact.overall > 0 || x.impact.ats > 0 || x.impact.unlocksReady)) || x.severity === 'critical' || x.severity === 'high'))
    .slice(0, 4);
  return (
    <div className="grid gap-6">
      <Card>
        <CardContent className="grid gap-6 p-5 md:grid-cols-[auto_1fr]">
          <div className="flex flex-col items-center justify-center">
            <ScoreRing value={s.ats} sublabel={s.mode === 'job' ? `vs ${report.job?.role ?? 'target job'}` : 'Baseline — no job selected'} />
          </div>
          <div className="grid gap-4">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-semibold">{title}</h2>
                <Badge variant="muted">Engine v{report.engineVersion}</Badge>
                <Badge variant={s.mode === 'job' ? 'primary' : 'muted'}>{s.mode === 'job' ? 'Job-targeted' : 'Baseline'}</Badge>
                {report.readiness && s.mode === 'job' && <StatusBadge status={report.readiness.status} label={report.readiness.statusLabel} />}
              </div>
              <p className="text-sm text-muted-foreground">
                Deterministic, explainable scoring. Same resume + same job = same score.
                {s.mode === 'baseline' && <> ATS Readiness status needs a job — <Link className="text-primary underline-offset-2 hover:underline" to="/ats">check against a job description</Link>.</>}
              </p>
            </div>
            <ScoreTiles scores={s} />
          </div>
        </CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-[1.1fr_1fr]">
        <Card>
          <CardHeader><CardTitle>Why this score</CardTitle><CardDescription>Click a component to see exactly how it was calculated.</CardDescription></CardHeader>
          <CardContent><ScoreBreakdown scores={s} /></CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Highest-impact fixes</CardTitle><CardDescription>Ranked by measured score gain · {pluralize(report.suggestions.length, 'recommendation')} in total.</CardDescription></CardHeader>
          <CardContent className="grid gap-2">
            {topIssues.length ? topIssues.map((x) => <SuggestionCard key={x.id} s={x} />) : <div className="flex items-center gap-2 text-sm text-muted-foreground"><CheckCircle2 className="size-4 text-success" /> No change would raise this score — nice work.</div>}
          </CardContent>
        </Card>
      </div>

      <FixPlanCard report={report} />

      <Tabs defaultValue="suggestions">
        <div className="overflow-x-auto scrollbar-thin">
          <TabsList>
            <TabsTrigger value="suggestions"><ListChecks /> Suggestions</TabsTrigger>
            {report.keywords.length > 0 && <TabsTrigger value="keywords"><KeyRound /> Keywords</TabsTrigger>}
            <TabsTrigger value="bullets"><LayoutList /> Bullets</TabsTrigger>
            <TabsTrigger value="formatting"><FileText /> Formatting</TabsTrigger>
            <TabsTrigger value="structure"><Ruler /> Structure & length</TabsTrigger>
            <TabsTrigger value="redundancy"><Repeat /> Redundancy</TabsTrigger>
          </TabsList>
        </div>
        <TabsContent value="suggestions"><SuggestionList suggestions={report.suggestions} /></TabsContent>
        {report.keywords.length > 0 && <TabsContent value="keywords"><Card><CardContent className="p-5"><KeywordPanel keywords={report.keywords} /></CardContent></Card></TabsContent>}
        <TabsContent value="bullets"><BulletList bullets={report.bullets} /></TabsContent>
        <TabsContent value="formatting"><Card><CardContent className="p-5"><FormattingChecklist checks={report.formatting} /></CardContent></Card></TabsContent>
        <TabsContent value="structure">
          <div className="grid gap-4 md:grid-cols-2">
            <Card>
              <CardHeader><CardTitle>Sections</CardTitle></CardHeader>
              <CardContent>
                <ul className="grid gap-1.5">
                  {report.structure.map((x) => (
                    <li key={x.key} className="flex items-center gap-2 text-sm">
                      {x.present ? <CheckCircle2 className="size-4 text-success" /> : <CircleAlert className={cn('size-4', x.required ? 'text-danger' : 'text-muted-foreground')} />}
                      <span>{x.label}</span>
                      {!x.present && <Badge variant={x.required ? 'danger' : 'muted'}>{x.required ? 'Missing' : 'Optional'}</Badge>}
                      {x.note && <span className="text-xs text-muted-foreground">{x.note}</span>}
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
            <Card>
              <CardHeader><CardTitle>Length</CardTitle><CardDescription>{report.length.words} words · ~{report.length.estimatedPages} page(s) · {report.length.experienceLevel} level</CardDescription></CardHeader>
              <CardContent className="grid gap-2 text-sm">
                <p>{report.length.recommendation}</p>
                {report.length.removable.length > 0 && (
                  <div><div className="mb-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">Potentially removable</div><ul className="grid gap-1">{report.length.removable.map((r) => <li key={r}>• {r}</li>)}</ul></div>
                )}
                <div className="mt-1 rounded-lg bg-muted/60 p-3 text-xs text-muted-foreground">Summary: {report.summary.present ? `${report.summary.words} words.` : 'missing.'} {report.summary.issues.join(' ')}</div>
              </CardContent>
            </Card>
          </div>
        </TabsContent>
        <TabsContent value="redundancy">
          <Card>
            <CardContent className="grid gap-4 p-5 text-sm">
              <div>
                <div className="mb-1.5 text-xs font-medium uppercase tracking-wide text-muted-foreground">Repeated opening verbs</div>
                {report.redundancy.verbCounts.length ? <div className="flex flex-wrap gap-1.5">{report.redundancy.verbCounts.map((v) => <Badge key={v.verb} variant="warning">“{v.verb}” × {v.count}</Badge>)}</div> : <p className="text-muted-foreground">No verb is overused.</p>}
              </div>
              <div>
                <div className="mb-1.5 text-xs font-medium uppercase tracking-wide text-muted-foreground">Repeated phrases</div>
                {report.redundancy.repeatedPhrases.length ? <div className="flex flex-wrap gap-1.5">{report.redundancy.repeatedPhrases.map((v) => <Badge key={v.phrase} variant="muted">“{v.phrase}” × {v.count}</Badge>)}</div> : <p className="text-muted-foreground">None.</p>}
              </div>
              <div>
                <div className="mb-1.5 text-xs font-medium uppercase tracking-wide text-muted-foreground">Near-duplicate bullets</div>
                {report.redundancy.duplicateBullets.length ? <ul className="grid gap-2">{report.redundancy.duplicateBullets.map((d) => <li key={d.a + d.b} className="rounded-lg border p-2.5"><div>“{d.a}”</div><div className="text-muted-foreground">≈ “{d.b}” ({Math.round(d.similarity * 100)}% similar)</div></li>)}</ul> : <p className="text-muted-foreground">None.</p>}
              </div>
              <div>
                <div className="mb-1.5 text-xs font-medium uppercase tracking-wide text-muted-foreground">Duplicate skills</div>
                {report.redundancy.repeatedSkills.length ? <p>{report.redundancy.repeatedSkills.join(', ')}</p> : <p className="text-muted-foreground">None.</p>}
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
