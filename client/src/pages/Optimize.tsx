import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CheckCheck, Download, GitBranch, ListChecks, PencilLine, Sparkles, Wand2 } from 'lucide-react';
import { toast } from 'sonner';
import type { AutoOptimizeResult, OptimizationChange } from '@resumeforge/shared';
import { api, errorMessage } from '@/lib/api';
import { aiAvailable, useApp } from '@/lib/app';
import { qk, useInvalidate, useJobs, useResumes } from '@/lib/queries';
import { cn } from '@/lib/utils';
import { PageHeader } from '@/components/layout/PageHeader';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Field, Textarea } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { EmptyState, Skeleton, Switch } from '@/components/ui/misc';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Badge } from '@/components/ui/badge';
import { DiffViewer } from '@/components/analysis/DiffViewer';
import { BeforeAfter, BlockerList, ChangeList, ClaimBadge, SmartQuestions } from '@/components/readiness/ReadinessViews';
import { AIUnavailableNote } from '@/components/ai/AIStatus';
import Optimizer from './Optimizer';
import { scrollContentToTop } from '@/components/layout/AppShell';

type StudentMode = 'auto' | 'on' | 'off';

const STOP: Record<AutoOptimizeResult['stoppedBecause'], string> = {
  ready: 'The proposed changes reach the ATS Ready benchmark and pass every critical check.',
  'no-safe-changes': 'No more changes can be made safely without your input — see the questions below.',
  'no-improvement': 'Further automatic changes did not improve the benchmark.',
  'max-passes': 'Stopped after the maximum of 3 optimization passes.',
  applied: 'Your approved changes were applied and the resume was re-checked.',
};

function ChangePicker({ changes, selected, toggle, setAll }: { changes: OptimizationChange[]; selected: Set<string>; toggle: (id: string) => void; setAll: (on: boolean) => void }) {
  const applicable = changes.filter((c) => c.patch);
  return (
    <Card>
      <CardHeader className="flex-row flex-wrap items-start justify-between gap-3">
        <div>
          <CardTitle className="flex items-center gap-2"><ListChecks className="size-4" /> Proposed changes ({applicable.length})</CardTitle>
          <CardDescription>Nothing is saved yet. Untick anything you don’t want. Each change is labelled with where its content came from — nothing is invented.</CardDescription>
        </div>
        <div className="flex gap-2">
          <Button size="xs" variant="outline" onClick={() => setAll(true)}>Select all</Button>
          <Button size="xs" variant="ghost" onClick={() => setAll(false)}>Select none</Button>
        </div>
      </CardHeader>
      <CardContent className="grid gap-3">
        {applicable.map((c) => {
          const key = `${c.id}:${c.pass}`;
          const on = selected.has(key);
          return (
            <label key={key} className={cn('flex cursor-pointer gap-3 rounded-lg border p-3 transition-colors', on ? 'border-primary/40 bg-accent/20' : 'opacity-70')}>
              <input type="checkbox" checked={on} onChange={() => toggle(key)} className="mt-1 size-4 accent-[var(--primary)]" aria-label={`Apply: ${c.title}`} />
              <div className="min-w-0 flex-1">
                <div className="mb-2 flex flex-wrap items-center gap-2 text-sm">
                  <span className="font-medium">{c.context}</span>
                  <span className="text-muted-foreground">· {c.title}</span>
                  <ClaimBadge c={c.claimClass} />
                  {c.source === 'ai' && <Badge variant="muted">Local AI</Badge>}
                  {c.pass > 1 && <Badge variant="outline">Pass {c.pass}</Badge>}
                </div>
                {c.before ? <DiffViewer before={c.before} after={c.after} mode="inline" /> : <p className="text-sm">{c.after}</p>}
              </div>
            </label>
          );
        })}
      </CardContent>
    </Card>
  );
}

function Guided() {
  const [params] = useSearchParams();
  const { ai, profile } = useApp();
  const resumes = useResumes();
  const jobs = useJobs();
  const inv = useInvalidate();
  const [versionId, setVersionId] = useState(params.get('resume') ?? '');
  const [jobId, setJobId] = useState(params.get('job') ?? '');
  const [description, setDescription] = useState('');
  const [studentMode, setStudentMode] = useState<StudentMode>(profile?.preferences.studentMode ?? 'auto');
  const [useAI, setUseAI] = useState(true);
  const [preview, setPreview] = useState<AutoOptimizeResult | null>(null);
  const [applied, setApplied] = useState<AutoOptimizeResult | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<'preview' | 'apply' | null>(null);
  const aiReady = aiAvailable(ai);

  useEffect(() => { if (!versionId && resumes.data?.length) setVersionId((resumes.data.find((r) => r.isMaster) ?? resumes.data[0]).id); }, [resumes.data, versionId]);
  const version = resumes.data?.find((r) => r.id === versionId);
  const selectedJob = jobs.data?.find((j) => j.id === jobId);
  const canRun = Boolean(versionId) && (jobId ? (selectedJob?.description.trim().length ?? 0) >= 40 : description.trim().length >= 40);

  const propose = async () => {
    setBusy('preview');
    setApplied(null);
    try {
      const body = { versionId, studentMode, useAI: useAI && aiReady, preview: true, ...(jobId ? { jobId } : { description, saveJob: true }) };
      const r = await api<AutoOptimizeResult>('/readiness/optimize', { body });
      setPreview(r);
      if (r.jobId && !jobId) { setJobId(r.jobId); setDescription(''); await inv(qk.jobs); }
      setSelected(new Set(r.changes.filter((c) => c.patch).map((c) => `${c.id}:${c.pass}`)));
      if (r.notice) toast.info(r.notice);
      if (!r.changes.some((c) => c.patch)) toast.info('No safe automatic changes were found — see the remaining issues and questions.');
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const apply = async () => {
    if (!preview?.jobId) return;
    const changes = preview.changes
      .filter((c) => c.patch && selected.has(`${c.id}:${c.pass}`))
      .map((c) => ({ id: c.id, pass: c.pass, title: c.title, claimClass: c.claimClass, source: c.source, patch: c.patch! }));
    if (!changes.length) return;
    setBusy('apply');
    try {
      const r = await api<AutoOptimizeResult>('/readiness/apply', { body: { versionId, jobId: preview.jobId, studentMode, before: { readiness: preview.before.readiness, jobMatch: preview.before.jobMatch, quality: preview.before.quality }, changes } });
      setApplied(r);
      setPreview(null);
      await inv(qk.resumes, qk.jobs, ['analyses'], qk.analytics, qk.resume(r.version.id));
      toast.success(r.createdTailored ? `Saved as “${r.version.name}”. Your master resume is unchanged.` : `Updated “${r.version.name}”. The previous state is in version history.`);
      if (r.skipped?.length) toast.info(`${r.skipped.length} change${r.skipped.length === 1 ? ' was' : 's were'} skipped because the resume changed or it could not be verified again.`);
      scrollContentToTop();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const nSelected = useMemo(() => preview?.changes.filter((c) => c.patch && selected.has(`${c.id}:${c.pass}`)).length ?? 0, [preview, selected]);
  const shown = applied ?? preview;

  return (
    <div className="grid gap-6 lg:grid-cols-[340px_minmax(0,1fr)]">
      <div className="grid content-start gap-4 lg:sticky lg:top-6">
        <Card>
          <CardContent className="grid gap-3 pt-6">
            <Field label="Resume">
              <Select value={versionId} onValueChange={(v) => { setVersionId(v); setPreview(null); setApplied(null); }} ariaLabel="Resume" placeholder="Choose a resume"
                options={(resumes.data ?? []).map((x) => ({ value: x.id, label: x.name, hint: x.isMaster ? 'Master' : 'Tailored' }))} />
            </Field>
            {version?.isMaster && <p className="text-xs text-muted-foreground">Approved changes go to a new tailored version — your master resume is never overwritten.</p>}
            <Field label="Target job">
              <Select value={jobId} onValueChange={(v) => { setJobId(v); setPreview(null); setApplied(null); }} ariaLabel="Target job" placeholder={jobs.data?.length ? 'Choose a saved job' : 'No saved jobs'}
                options={[{ value: '', label: 'Paste a new job description' }, ...(jobs.data ?? []).map((j) => ({ value: j.id, label: j.role || 'Untitled role', hint: j.description.trim().length >= 40 ? j.company : `${j.company ? `${j.company} · ` : ''}no job description saved` }))]} />
            </Field>
            {!jobId && (
              <Field label="Job description" hint="Saved to Applications so you can track it.">
                <Textarea value={description} onChange={(e) => setDescription(e.target.value.slice(0, 30000))} rows={6} placeholder="Paste the job description" aria-label="Job description" />
              </Field>
            )}
            <Field label="Student mode">
              <Select value={studentMode} onValueChange={(v) => setStudentMode(v as StudentMode)} ariaLabel="Student mode" options={[{ value: 'auto', label: 'Automatic' }, { value: 'on', label: 'On' }, { value: 'off', label: 'Off' }]} />
            </Field>
            <label className={cn('flex items-center gap-2 text-xs', !aiReady && 'opacity-60')}>
              <Switch checked={useAI && aiReady} disabled={!aiReady} onCheckedChange={setUseAI} /> Local AI bullet rewrites {aiReady ? '(each one verified)' : '(local AI unavailable — rules only)'}
            </label>
            <Button onClick={propose} loading={busy === 'preview'} disabled={!canRun || busy === 'apply'}><Sparkles /> Propose changes</Button>
          </CardContent>
        </Card>
        <AIUnavailableNote feature="AI-assisted rewriting" />
      </div>

      <div className="grid content-start gap-6">
        {busy === 'preview' && <div className="grid gap-3"><Skeleton className="h-40" /><Skeleton className="h-24" /><Skeleton className="h-24" /></div>}
        {!shown && busy !== 'preview' && (
          <EmptyState icon={Wand2} title="Optimize with your approval"
            description="ResumeForge runs up to 3 verified optimization passes against the job, shows every proposed change, and applies only the ones you approve." />
        )}

        {applied && (
          <Card className="border-success/40">
            <CardContent className="flex flex-wrap items-center justify-between gap-3 pt-6">
              <div className="grid gap-1 text-sm">
                <div className="font-medium">{applied.createdTailored ? <>Saved as tailored version “{applied.version.name}”. Your master resume is unchanged.</> : <>Updated “{applied.version.name}”. The previous state is in version history.</>}</div>
                <div className="text-muted-foreground">{STOP[applied.stoppedBecause]}</div>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button asChild size="sm" variant="outline"><Link to={`/resumes/${applied.version.id}/edit`}><PencilLine /> Edit</Link></Button>
                <Button asChild size="sm"><Link to={`/resumes/${applied.version.id}/preview`}><Download /> Preview & export</Link></Button>
              </div>
            </CardContent>
          </Card>
        )}

        {shown && (
          <>
            {preview && <p className="text-sm text-muted-foreground"><span className="font-medium text-foreground">Projected result</span> if you apply every proposed change. {STOP[preview.stoppedBecause]}</p>}
            <BeforeAfter before={shown.before} after={shown.after} deltas={shown.deltas} passes={shown.passes} />
            {preview && preview.changes.some((c) => c.patch) && (
              <>
                <ChangePicker changes={preview.changes} selected={selected}
                  toggle={(k) => setSelected((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; })}
                  setAll={(on) => setSelected(on ? new Set(preview.changes.filter((c) => c.patch).map((c) => `${c.id}:${c.pass}`)) : new Set())} />
                <div className="sticky bottom-4 z-10 flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-background/95 p-3 shadow-lg backdrop-blur">
                  <div className="text-sm"><span className="font-semibold">{nSelected}</span> of {preview.changes.filter((c) => c.patch).length} changes selected</div>
                  <Button onClick={apply} loading={busy === 'apply'} disabled={!nSelected}><CheckCheck /> Apply {nSelected} approved change{nSelected === 1 ? '' : 's'}</Button>
                </div>
              </>
            )}
            {applied && <ChangeList changes={applied.changes} title="Applied changes" />}
            <BlockerList r={shown.readiness} />
            <SmartQuestions key={`${shown.version.id}-${shown.analysisId ?? 'preview'}`} questions={shown.questions} versionId={applied ? applied.version.id : versionId} onApplied={() => void inv(qk.resume(applied ? applied.version.id : versionId))} />
          </>
        )}
      </div>
    </div>
  );
}

export default function Optimize() {
  const [tab, setTab] = useState('guided');
  return (
    <div className="pb-10">
      <PageHeader eyebrow="Optimize Resume" title="Improve your resume — with your approval"
        description="Every change is verified against your own resume. Unsupported claims are never applied, and your master resume is never overwritten." />
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="guided"><GitBranch /> Guided optimization</TabsTrigger>
          <TabsTrigger value="review"><ListChecks /> Line-by-line review</TabsTrigger>
        </TabsList>
        <TabsContent value="guided"><Guided /></TabsContent>
        <TabsContent value="review"><Optimizer embedded /></TabsContent>
      </Tabs>
    </div>
  );
}
