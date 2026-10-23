import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { motion } from 'framer-motion';
import { ArrowRight, Check, CheckCheck, Info, PencilLine, Sparkles, Undo2, Wand2, X } from 'lucide-react';
import { toast } from 'sonner';
import type { OptimizationPlan, ResumeVersionRecord, Suggestion } from '@resumeforge/shared';
import { api, errorMessage } from '@/lib/api';
import { qk, useInvalidate, useJobs, useResumes } from '@/lib/queries';
import { cn, scoreTone, toneText } from '@/lib/utils';
import { PageHeader } from '@/components/layout/PageHeader';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Select } from '@/components/ui/select';
import { Input, Textarea } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { EmptyState, Skeleton } from '@/components/ui/misc';
import { SuggestionCard } from '@/components/analysis/SuggestionCard';
import { TruthBadge } from '@/components/analysis/TruthBadge';
import { scrollContentToTop } from '@/components/layout/AppShell';

type Decision = { action: 'accept' | 'reject' | 'edit'; editedText?: string };

function OpportunityActions({ s, decision, onDecide }: { s: Suggestion; decision?: Decision; onDecide: (d: Decision | null) => void }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(s.suggested ?? s.original ?? '');
  const editable = s.patch && (s.patch.op === 'replace_text' || s.patch.op === 'set_summary');
  if (!s.patch) {
    return (
      <div className="flex items-start gap-2 rounded-lg bg-muted/60 p-3 text-xs text-muted-foreground">
        <Info className="mt-0.5 size-3.5 shrink-0" />
        {s.truthStatus === 'UNSUPPORTED' && s.type !== 'keyword' ? 'Blocked by TruthGuard — this rewrite introduces facts that are not in your resume, so it can’t be applied.' : 'Needs your input — only you can confirm this. Edit the resume directly if it applies to you.'}
      </div>
    );
  }
  if (decision) {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant={decision.action === 'reject' ? 'muted' : 'success'}>{decision.action === 'accept' ? <><Check /> Accepted</> : decision.action === 'edit' ? <><PencilLine /> Edited</> : <><X /> Rejected</>}</Badge>
        {decision.action === 'edit' && <span className="text-xs text-muted-foreground">“{decision.editedText}”</span>}
        <Button size="xs" variant="ghost" onClick={() => onDecide(null)}><Undo2 /> Undo</Button>
      </div>
    );
  }
  if (editing) {
    return (
      <div className="grid w-full gap-2">
        <Textarea value={text} onChange={(e) => setText(e.target.value)} rows={3} aria-label="Edit suggestion" />
        <div className="flex gap-2">
          <Button size="sm" onClick={() => { onDecide({ action: 'edit', editedText: text.trim() }); setEditing(false); }} disabled={!text.trim()}>Save edit</Button>
          <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>Cancel</Button>
        </div>
        <p className="text-xs text-muted-foreground">Your own wording is applied as written — you are the source of truth for your experience.</p>
      </div>
    );
  }
  return (
    <>
      <Button size="sm" variant={s.truthStatus === 'SUPPORTED' ? 'default' : 'secondary'} onClick={() => onDecide({ action: 'accept' })}><Check /> {s.truthStatus === 'INFERRED' ? 'I verified — accept' : 'Accept'}</Button>
      <Button size="sm" variant="outline" onClick={() => onDecide({ action: 'reject' })}><X /> Reject</Button>
      {editable && <Button size="sm" variant="ghost" onClick={() => setEditing(true)}><PencilLine /> Edit</Button>}
    </>
  );
}

export default function Optimizer({ embedded = false }: { embedded?: boolean }) {
  const [params] = useSearchParams();
  const resumes = useResumes();
  const jobs = useJobs();
  const inv = useInvalidate();
  const [versionId, setVersionId] = useState(params.get('resume') ?? '');
  const [jobId, setJobId] = useState(params.get('job') ?? '');
  const [plan, setPlan] = useState<OptimizationPlan | null>(null);
  const [loading, setLoading] = useState(false);
  const [decisions, setDecisions] = useState<Record<string, Decision>>({});
  const [saveMode, setSaveMode] = useState<'new' | 'update'>('new');
  const [newName, setNewName] = useState('');
  const [applying, setApplying] = useState(false);
  const [result, setResult] = useState<{ version: ResumeVersionRecord; newScore: number | null; previousScore: number | null; applied: number; skipped: Array<{ id: string; reason?: string }> } | null>(null);
  const [summaryChoice, setSummaryChoice] = useState<string | null>(null);

  useEffect(() => { if (!versionId && resumes.data?.length) setVersionId((resumes.data.find((r) => r.isMaster) ?? resumes.data[0]).id); }, [resumes.data, versionId]);
  const version = resumes.data?.find((r) => r.id === versionId);
  // the master resume is never overwritten
  useEffect(() => { if (version?.isMaster) setSaveMode('new'); }, [version?.isMaster]);
  useEffect(() => {
    const job = jobs.data?.find((j) => j.id === jobId);
    if (version) setNewName(`${version.name.replace(/ — optimized.*$/, '')} — optimized${job?.company ? ` for ${job.company}` : ''}`.slice(0, 120));
  }, [version, jobId, jobs.data]);

  const find = async () => {
    if (!versionId) return;
    setLoading(true);
    setPlan(null);
    setResult(null);
    setDecisions({});
    try {
      const r = await api<{ plan: OptimizationPlan }>('/optimize/resume', { body: { versionId, jobId: jobId || undefined, useAI: true } });
      setPlan(r.plan);
      setSummaryChoice(null);
      await inv(['analyses'], qk.resumes);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setLoading(false);
    }
  };

  const opportunities = useMemo(() => {
    if (!plan) return [];
    return plan.opportunities.map((o) => {
      if (o.type !== 'summary' || !summaryChoice || !o.alternatives) return o;
      const alt = o.alternatives.find((a) => a.label === summaryChoice);
      if (!alt || alt.truthStatus === 'UNSUPPORTED') return o;
      return { ...o, suggested: alt.text, truthStatus: alt.truthStatus, truthReasons: alt.truthReasons, patch: o.patch ? { ...o.patch, value: alt.text } : o.patch };
    });
  }, [plan, summaryChoice]);

  const actionable = opportunities.filter((o) => o.patch);
  const needsInput = opportunities.filter((o) => !o.patch);
  const counts = {
    summary: opportunities.filter((o) => o.type === 'summary' && o.patch).length,
    skills: opportunities.filter((o) => o.type === 'skills' && o.patch).length,
    bullets: opportunities.filter((o) => ['bullet', 'impact', 'quantification'].includes(o.type) && o.patch).length,
    redundancy: opportunities.filter((o) => o.type === 'redundancy').length,
    keywords: opportunities.filter((o) => o.type === 'keyword').length,
    bulletAdvice: opportunities.filter((o) => ['bullet', 'impact', 'quantification'].includes(o.type) && !o.patch).length,
  };
  const decided = Object.values(decisions);
  const nAccept = decided.filter((d) => d.action !== 'reject').length;

  const applyAllSupported = () => {
    const next = { ...decisions };
    for (const o of actionable) if (o.truthStatus === 'SUPPORTED' && !next[o.id]) next[o.id] = { action: 'accept' };
    setDecisions(next);
    toast.success('All supported changes accepted — review the rest, then apply.');
  };

  const apply = async () => {
    if (!plan) return;
    setApplying(true);
    try {
      const r = await api<{ version: ResumeVersionRecord; results: Array<{ id: string; applied: boolean; reason?: string }>; newScore: number | null; previousScore: number | null }>('/optimize/apply', {
        body: {
          versionId: plan.versionId,
          analysisId: plan.analysisId,
          decisions: Object.entries(decisions).map(([suggestionId, d]) => ({ suggestionId, ...d })),
          suggestions: opportunities.filter((o) => decisions[o.id]),
          saveAs: saveMode === 'new' ? { name: newName.trim() || 'Optimized resume' } : undefined,
        },
      });
      setPlan(null);
      setDecisions({});
      setResult({ version: r.version, newScore: r.newScore, previousScore: r.previousScore, applied: r.results.filter((x) => x.applied).length, skipped: r.results.filter((x) => !x.applied) });
      await inv(qk.resumes, ['analyses'], qk.analytics, qk.resume(r.version.id));
      scrollContentToTop();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setApplying(false);
    }
  };

  return (
    <div className="pb-4">
      {!embedded && <PageHeader eyebrow="Resume Optimizer" title="Optimize with truth-checked changes" description="Every change is classified as Supported, Inferred or Unsupported. Only you decide what gets applied — and unsupported claims never are." />}

      <Card className="mb-6">
        <CardContent className="grid gap-3 p-4 md:grid-cols-[1fr_1fr_auto]">
          <Select value={versionId} onValueChange={(v) => { setVersionId(v); setPlan(null); }} ariaLabel="Resume" placeholder="Choose a resume" options={(resumes.data ?? []).map((r) => ({ value: r.id, label: r.name }))} />
          <Select value={jobId} onValueChange={(v) => { setJobId(v); setPlan(null); }} ariaLabel="Target job" placeholder="Target job (optional)" options={[{ value: '', label: 'No target job' }, ...(jobs.data ?? []).map((j) => ({ value: j.id, label: j.role || 'Untitled role', hint: j.company }))]} />
          <Button onClick={find} loading={loading} disabled={!versionId}><Sparkles /> Find opportunities</Button>
        </CardContent>
      </Card>

      {result && (
        <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
          <Card className="mb-6 border-success/40">
            <CardContent className="flex flex-col gap-4 p-5 md:flex-row md:items-center">
              <div className="flex items-center gap-4">
                <div className="text-center"><div className="text-xs text-muted-foreground">Before</div><div className={cn('text-3xl font-semibold tabular-nums', toneText[scoreTone(result.previousScore)])}>{result.previousScore ?? '—'}</div></div>
                <ArrowRight className="size-5 text-muted-foreground" />
                <div className="text-center"><div className="text-xs text-muted-foreground">After</div><div className={cn('text-3xl font-semibold tabular-nums', toneText[scoreTone(result.newScore)])}>{result.newScore ?? '—'}</div></div>
              </div>
              <div className="flex-1 text-sm">
                <div className="font-medium">{result.applied} change{result.applied === 1 ? '' : 's'} applied to “{result.version.name}”.</div>
                {result.skipped.length > 0 && <div className="text-muted-foreground">{result.skipped.length} skipped: {result.skipped.map((s) => s.reason).filter(Boolean).slice(0, 2).join(' · ')}</div>}
                <div className="text-xs text-muted-foreground">A snapshot of the previous state is kept in version history.</div>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" asChild><Link to={`/resumes/${result.version.id}/edit`}>Open in builder</Link></Button>
                <Button asChild><Link to={`/resumes/${result.version.id}/preview`}>Preview & export</Link></Button>
              </div>
            </CardContent>
          </Card>
        </motion.div>
      )}

      {loading && <div className="grid gap-3"><Skeleton className="h-32" /><Skeleton className="h-24" /><Skeleton className="h-24" /></div>}
      {!plan && !loading && !result && <EmptyState icon={Wand2} title="Find what to improve" description="We’ll analyze the resume (against the job, if selected), then propose specific changes you can accept, reject or edit." />}

      {plan && (
        <div className="grid gap-6">
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">{plan.counts.total} optimization opportunit{plan.counts.total === 1 ? 'y' : 'ies'} found</CardTitle>
              <CardDescription>{plan.aiUsed ? `AI rewrites by ${plan.aiProvider}, verified by TruthGuard.` : 'Rule-based optimizations.'} {plan.counts.autoApplicable} supported · {plan.counts.needsReview} need verification · {needsInput.length} need your input{plan.counts.blocked ? ` · ${plan.counts.blocked} blocked by TruthGuard` : ''}</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4">
              {plan.notice && <div className="flex gap-2 rounded-lg bg-muted/70 p-3 text-sm text-muted-foreground"><Info className="mt-0.5 size-4 shrink-0" />{plan.notice}</div>}
              <ul className="grid gap-1.5 text-sm sm:grid-cols-2">
                {[
                  [counts.summary > 0, 'Improve professional summary'],
                  [counts.skills > 0, `Add missing verified skills (${counts.skills} group${counts.skills === 1 ? '' : 's'})`],
                  [counts.bullets > 0, `Rewrite ${counts.bullets} weak bullet${counts.bullets === 1 ? '' : 's'}`],
                  [counts.redundancy > 0, `Reduce redundancy (${counts.redundancy})`],
                  [counts.keywords > 0, `Review ${counts.keywords} missing keyword${counts.keywords === 1 ? '' : 's'} (only if true)`],
                  [counts.bulletAdvice > 0, `${counts.bulletAdvice} bullet${counts.bulletAdvice === 1 ? '' : 's'} need a measurable result only you can add`],
                ].filter(([on]) => on).map(([, label]) => <li key={label as string} className="flex items-center gap-2"><Check className="size-4 text-success" />{label as string}</li>)}
              </ul>
              <div className="flex flex-wrap gap-2">
                <Button onClick={applyAllSupported} disabled={!actionable.some((o) => o.truthStatus === 'SUPPORTED')}><CheckCheck /> Accept all supported</Button>
                <Button variant="outline" onClick={() => document.getElementById('review')?.scrollIntoView({ behavior: 'smooth' })}>Review changes</Button>
              </div>
            </CardContent>
          </Card>

          <section id="review" className="grid gap-3">
            <h2 className="text-sm font-semibold">Proposed changes ({actionable.length})</h2>
            {actionable.length === 0 && <p className="text-sm text-muted-foreground">No automatic changes to propose.</p>}
            {actionable.map((s) => (
              <div key={s.id} className="grid gap-2">
                <SuggestionCard s={{ ...s, status: decisions[s.id] ? (decisions[s.id].action === 'reject' ? 'rejected' : 'accepted') : 'open' }} defaultOpen actions={<OpportunityActions s={s} decision={decisions[s.id]} onDecide={(d) => setDecisions((cur) => { const n = { ...cur }; if (d) n[s.id] = d; else delete n[s.id]; return n; })} />} />
                {s.type === 'summary' && s.alternatives && s.alternatives.length > 1 && !decisions[s.id] && (
                  <div className="ml-4 grid gap-2 rounded-xl border bg-subtle p-3">
                    <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Choose a summary variant</div>
                    {s.alternatives.map((a) => (
                      <label key={a.label} className={cn('flex cursor-pointer gap-3 rounded-lg border bg-card p-3 text-sm', a.truthStatus === 'UNSUPPORTED' && 'cursor-not-allowed opacity-50', (summaryChoice ?? '') === a.label && 'border-primary')}>
                        <input type="radio" name="summary" disabled={a.truthStatus === 'UNSUPPORTED'} checked={summaryChoice === a.label || (!summaryChoice && s.suggested === a.text)} onChange={() => setSummaryChoice(a.label)} />
                        <div className="grid gap-1"><div className="flex items-center gap-2"><span className="font-medium">{a.label}</span><TruthBadge status={a.truthStatus} reasons={a.truthReasons} /></div><p className="text-muted-foreground">{a.text}</p></div>
                      </label>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </section>

          {needsInput.length > 0 && (
            <section className="grid gap-3">
              <h2 className="text-sm font-semibold">Needs your input ({needsInput.length})</h2>
              <p className="-mt-2 text-sm text-muted-foreground">These can’t be applied automatically — they depend on facts only you know. Missing keywords should be added only if you have real experience.</p>
              {needsInput.map((s) => <SuggestionCard key={s.id} s={s} actions={<OpportunityActions s={s} onDecide={() => {}} />} />)}
              <div><Button variant="outline" asChild><Link to={`/resumes/${versionId}/edit`}>Open builder to add details</Link></Button></div>
            </section>
          )}
        </div>
      )}

      {plan && decided.length > 0 && !result && (
        <div className="acrylic sticky bottom-3 z-30 rounded-xl border shadow-[var(--shadow-flyout)]">
          <div className="flex flex-col gap-3 px-4 py-3 md:flex-row md:items-center">
            <div className="text-sm"><span className="font-semibold">{nAccept}</span> to apply · <span className="text-muted-foreground">{decided.length - nAccept} rejected</span></div>
            <div className="flex flex-1 flex-wrap items-center gap-2 md:justify-end">
              <div className="flex gap-1 rounded-lg bg-muted p-1 text-xs">
                <button onClick={() => setSaveMode('new')} className={cn('rounded-md px-2.5 py-1 cursor-pointer', saveMode === 'new' ? 'bg-background font-medium shadow-sm' : 'text-muted-foreground')}>Save as new version</button>
                {!version?.isMaster && <button onClick={() => setSaveMode('update')} className={cn('rounded-md px-2.5 py-1 cursor-pointer', saveMode === 'update' ? 'bg-background font-medium shadow-sm' : 'text-muted-foreground')}>Update this version</button>}
              </div>
              {saveMode === 'new' && <Input value={newName} onChange={(e) => setNewName(e.target.value)} className="h-8 w-64" aria-label="New version name" />}
              <Button onClick={apply} loading={applying} disabled={nAccept === 0}><Wand2 /> Apply {nAccept} change{nAccept === 1 ? '' : 's'}</Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
