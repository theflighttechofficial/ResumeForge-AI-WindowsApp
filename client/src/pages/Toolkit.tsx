import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation } from '@tanstack/react-query';
import { Check, ClipboardCopy, Download, FileText, MessagesSquare, SpellCheck, Wand2 } from 'lucide-react';
import { toast } from 'sonner';
import {
  entryItems,
  ITEM_LABELS,
  projectItems,
  type CoverLetterResult,
  type InterviewPrepResult,
  type ResumeVersionRecord,
  type SectionRewriteResult,
  type WritingCheckResult,
} from '@resumeforge/shared';
import { api, errorMessage } from '@/lib/api';
import { saveBytes } from '@/lib/bridge';
import { qk, useInvalidate, useJobs, useResume, useResumes } from '@/lib/queries';
import { PageHeader } from '@/components/layout/PageHeader';
import { TruthBadge } from '@/components/analysis/TruthBadge';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Field, Input } from '@/components/ui/input';
import { EmptyState, ProgressBar } from '@/components/ui/misc';
import { Select } from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';

const TABS = ['cover-letter', 'rewrite', 'writing', 'interview'] as const;
type Tab = (typeof TABS)[number];

function AiNote({ aiUsed, aiModel, notice }: { aiUsed: boolean; aiModel?: string | null; notice?: string | null }) {
  return (
    <p className="text-xs text-muted-foreground">
      {aiUsed ? `Written by ${aiModel ?? 'AI'}, checked against your resume.` : 'Composed on this computer from your resume.'}
      {notice ? ` ${notice}` : ''}
    </p>
  );
}

const copy = async (text: string) => {
  try { await navigator.clipboard.writeText(text); toast.success('Copied.'); } catch { toast.error('Could not copy.'); }
};

// ---------------------------------------------------------------------------
// Cover letter
// ---------------------------------------------------------------------------
function CoverLetter({ versionId, jobId }: { versionId: string; jobId: string }) {
  const [tone, setTone] = useState<'professional' | 'warm' | 'concise'>('professional');
  const [manager, setManager] = useState('');
  const [text, setText] = useState('');
  const gen = useMutation({
    mutationFn: () => api<CoverLetterResult>('/tools/cover-letter', { body: { versionId, jobId: jobId || undefined, tone, hiringManager: manager || undefined } }),
    onSuccess: (r) => setText([r.greeting, ...r.paragraphs, r.signoff].join('\n\n')),
    onError: (e) => toast.error(errorMessage(e)),
  });
  const save = async () => {
    const r = await saveBytes({ defaultName: 'cover-letter.txt', data: new TextEncoder().encode(text).buffer as ArrayBuffer, filters: [{ name: 'Text', extensions: ['txt'] }] });
    if (r.saved) toast.success(r.path ? `Saved to ${r.path}` : 'Saved.');
  };
  return (
    <Card>
      <CardHeader>
        <CardTitle>Cover letter</CardTitle>
        <CardDescription>Uses only facts from your resume. Pick a saved job to target it; edit the result freely.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Tone">
            <Select value={tone} onValueChange={(v) => setTone(v as typeof tone)} ariaLabel="Tone" options={[{ value: 'professional', label: 'Professional' }, { value: 'warm', label: 'Warm' }, { value: 'concise', label: 'Concise' }]} />
          </Field>
          <Field label="Hiring manager (optional)"><Input value={manager} onChange={(e) => setManager(e.target.value)} placeholder="e.g. Ms. Rao" maxLength={80} /></Field>
        </div>
        <div><Button onClick={() => gen.mutate()} loading={gen.isPending} disabled={!versionId}><FileText /> {text ? 'Write again' : 'Write cover letter'}</Button></div>
        {gen.data && (
          <>
            <div className="flex flex-wrap items-center gap-2"><TruthBadge status={gen.data.truthStatus} reasons={gen.data.truthReasons} /><AiNote {...gen.data} /></div>
            <textarea className="min-h-80 w-full rounded-lg border bg-background p-3 text-sm leading-relaxed" value={text} onChange={(e) => setText(e.target.value)} aria-label="Cover letter" />
            <div className="flex gap-2">
              <Button variant="outline" onClick={() => void copy(text)}><ClipboardCopy /> Copy</Button>
              <Button variant="outline" onClick={() => void save()}><Download /> Save as text</Button>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Section rewrite (before / after)
// ---------------------------------------------------------------------------
function SectionRewrite({ versionId, jobId, resume }: { versionId: string; jobId: string; resume: ResumeVersionRecord | undefined }) {
  const invalidate = useInvalidate();
  const items = useMemo(() => {
    if (!resume) return [];
    const d = resume.document;
    return [
      ...entryItems(d).map(({ section, item }) => ({ id: item.id, label: `${ITEM_LABELS[section]} · ${[item.role, item.company].filter(Boolean).join(' at ')}`, count: item.bullets.length })),
      ...projectItems(d).map(({ section, item }) => ({ id: item.id, label: `${ITEM_LABELS[section]} · ${item.name}`, count: item.bullets.length })),
    ].filter((i) => i.count > 0);
  }, [resume]);
  const [itemId, setItemId] = useState('');
  const [picked, setPicked] = useState<Set<number>>(new Set());
  useEffect(() => { if (!items.some((i) => i.id === itemId)) setItemId(items[0]?.id ?? ''); }, [items, itemId]);

  const gen = useMutation({
    mutationFn: () => api<SectionRewriteResult>('/tools/rewrite-section', { body: { versionId, itemId, jobId: jobId || undefined } }),
    onSuccess: (r) => setPicked(new Set(r.changes.filter((c) => c.changed && c.truthStatus === 'SUPPORTED').map((c) => c.index))),
    onError: (e) => toast.error(errorMessage(e)),
  });
  const apply = useMutation({
    mutationFn: () => api<{ applied: number }>('/tools/rewrite-section/apply', {
      body: { versionId, itemId, accepted: (gen.data?.changes ?? []).filter((c) => picked.has(c.index)).map((c) => ({ index: c.index, expected: c.original, value: c.suggested })) },
    }),
    onSuccess: (r) => {
      toast.success(`${r.applied} bullet${r.applied === 1 ? '' : 's'} updated. The previous version is in History.`);
      invalidate(qk.resume(versionId), qk.resumes);
      gen.reset();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  if (resume && !items.length) return <EmptyState icon={Wand2} title="No bullets to rewrite" description="Add experience or project bullets in the Resume Builder first." />;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Rewrite a whole section</CardTitle>
        <CardDescription>Rewrites every bullet of one entry at once. Compare before and after, then keep only the ones you want.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        <div className="flex flex-wrap items-end gap-3">
          <div className="w-80 max-w-full"><Field label="Entry"><Select value={itemId} onValueChange={(v) => { setItemId(v); gen.reset(); }} ariaLabel="Entry" options={items.map((i) => ({ value: i.id, label: i.label, hint: `${i.count} bullets` }))} /></Field></div>
          <Button onClick={() => gen.mutate()} loading={gen.isPending} disabled={!itemId}><Wand2 /> Rewrite</Button>
        </div>
        {gen.data && (
          <>
            <AiNote {...gen.data} />
            <ul className="grid gap-3">
              {gen.data.changes.map((c) => (
                <li key={c.index} className="grid gap-2 rounded-lg border p-3 text-sm">
                  <div className="text-muted-foreground"><span className="mr-2 text-xs font-medium uppercase">Before</span>{c.original}</div>
                  {c.changed ? (
                    <label className="flex cursor-pointer items-start gap-2">
                      <input type="checkbox" className="mt-1" checked={picked.has(c.index)} onChange={(e) => setPicked((s) => { const n = new Set(s); if (e.target.checked) n.add(c.index); else n.delete(c.index); return n; })} />
                      <span><span className="mr-2 text-xs font-medium uppercase text-primary">After</span>{c.suggested}</span>
                    </label>
                  ) : <div className="text-xs text-muted-foreground">No change suggested — already reads well.</div>}
                  {c.changed && <div className="flex flex-wrap items-center gap-2"><TruthBadge status={c.truthStatus} reasons={c.truthReasons} /><span className="text-xs text-muted-foreground">{c.rationale}</span></div>}
                </li>
              ))}
            </ul>
            <div><Button onClick={() => apply.mutate()} loading={apply.isPending} disabled={!picked.size}><Check /> Apply {picked.size} selected</Button></div>
          </>
        )}
      </CardContent>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Writing check
// ---------------------------------------------------------------------------
const SEVERITY = { fail: { label: 'Fix', variant: 'danger' }, warn: { label: 'Improve', variant: 'warning' }, info: { label: 'Tip', variant: 'primary' } } as const;

function WritingCheck({ versionId }: { versionId: string }) {
  const run = useMutation({
    mutationFn: () => api<WritingCheckResult>('/tools/writing-check', { body: { versionId } }),
    onError: (e) => toast.error(errorMessage(e)),
  });
  useEffect(() => { if (versionId) run.mutate(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [versionId]);
  const r = run.data;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Writing check</CardTitle>
        <CardDescription>Checks length, tense, passive voice, first person, repeated verbs, duplicates and missing numbers. Runs offline, instantly.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        {r && (
          <>
            <div className="flex items-center gap-4">
              <div className="text-3xl font-semibold tabular-nums">{r.score}</div>
              <div className="flex-1"><ProgressBar value={r.score} label="Writing score" /><p className="mt-1 text-xs text-muted-foreground">{r.issues.length} findings across {r.bulletCount} bullets</p></div>
              <Button variant="outline" onClick={() => run.mutate()} loading={run.isPending}>Check again</Button>
            </div>
            {!r.issues.length && <p className="text-sm text-success">No writing issues found.</p>}
            <ul className="grid gap-2">
              {r.issues.map((i) => (
                <li key={i.id} className="grid gap-1 rounded-lg border p-3 text-sm">
                  <div className="flex flex-wrap items-center gap-2"><Badge variant={SEVERITY[i.severity].variant}>{SEVERITY[i.severity].label}</Badge>{i.label && <span className="text-xs text-muted-foreground">{i.label}</span>}</div>
                  <div>{i.message}</div>
                  {i.text && <div className="text-muted-foreground">“{i.text}”</div>}
                  {i.fix && <div className="flex items-start gap-2"><span className="text-xs font-medium uppercase text-primary">Try</span><span className="flex-1">{i.fix}</span><Button size="sm" variant="ghost" onClick={() => void copy(i.fix!)}><ClipboardCopy /></Button></div>}
                </li>
              ))}
            </ul>
          </>
        )}
      </CardContent>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Interview prep
// ---------------------------------------------------------------------------
function InterviewPrep({ versionId, jobId }: { versionId: string; jobId: string }) {
  const run = useMutation({
    mutationFn: () => api<InterviewPrepResult>('/tools/interview-prep', { body: { versionId, jobId: jobId || undefined } }),
    onError: (e) => toast.error(errorMessage(e)),
  });
  useEffect(() => { if (versionId) run.mutate(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [versionId, jobId]);
  return (
    <Card>
      <CardHeader>
        <CardTitle>Interview prep{run.data ? ` · ${run.data.role}` : ''}</CardTitle>
        <CardDescription>Likely questions from your resume{jobId ? ' and the selected job' : ''}, with talking points taken from what you wrote. Pick a saved job to add skill and gap questions.</CardDescription>
      </CardHeader>
      <CardContent>
        <ol className="grid gap-3">
          {run.data?.questions.map((q) => (
            <li key={q.id} className="rounded-lg border p-3 text-sm">
              <div className="flex flex-wrap items-center gap-2"><Badge variant="primary">{q.category}</Badge><span className="font-medium">{q.question}</span></div>
              <p className="mt-1 text-xs text-muted-foreground">{q.why}</p>
              {q.talkingPoints.length > 0 && <ul className="mt-2 list-disc pl-5 text-muted-foreground">{q.talkingPoints.map((t, k) => <li key={k}>{t}</li>)}</ul>}
            </li>
          ))}
        </ol>
      </CardContent>
    </Card>
  );
}

// ---------------------------------------------------------------------------

export default function Toolkit() {
  const [params, setParams] = useSearchParams();
  const resumes = useResumes();
  const jobs = useJobs();
  const [versionId, setVersionId] = useState(params.get('resume') ?? '');
  const [jobId, setJobId] = useState(params.get('job') ?? '');
  const tab = (TABS as readonly string[]).includes(params.get('tab') ?? '') ? (params.get('tab') as Tab) : 'cover-letter';
  useEffect(() => { if (!versionId && resumes.data?.length) setVersionId((resumes.data.find((r) => r.isMaster) ?? resumes.data[0]).id); }, [resumes.data, versionId]);
  const resume = useResume(versionId || undefined);

  if (resumes.data && !resumes.data.length) return <EmptyState icon={FileText} title="No resume yet" description="Create or import a resume first, then come back for cover letters, rewrites and interview prep." />;
  return (
    <div>
      <PageHeader
        eyebrow="Toolkit"
        title="Write, polish and prepare"
        description="Cover letters, whole-section rewrites, a writing check and interview prep. Everything works offline; the local AI makes letters and rewrites better when it is running."
        actions={
          <div className="flex flex-wrap gap-2">
            <div className="w-56"><Select value={versionId} onValueChange={setVersionId} ariaLabel="Resume" placeholder="Resume" options={(resumes.data ?? []).map((r) => ({ value: r.id, label: r.name, hint: r.isMaster ? 'Master' : 'Tailored' }))} /></div>
            <div className="w-56"><Select value={jobId || 'none'} onValueChange={(v) => setJobId(v === 'none' ? '' : v)} ariaLabel="Target job" options={[{ value: 'none', label: 'No target job' }, ...(jobs.data ?? []).map((j) => ({ value: j.id, label: [j.role, j.company].filter(Boolean).join(' · ') || 'Saved job' }))]} /></div>
          </div>
        }
      />
      <Tabs value={tab} onValueChange={(v) => setParams((p) => { p.set('tab', v); return p; }, { replace: true })}>
        <TabsList>
          <TabsTrigger value="cover-letter"><FileText className="size-4" /> Cover letter</TabsTrigger>
          <TabsTrigger value="rewrite"><Wand2 className="size-4" /> Rewrite section</TabsTrigger>
          <TabsTrigger value="writing"><SpellCheck className="size-4" /> Writing check</TabsTrigger>
          <TabsTrigger value="interview"><MessagesSquare className="size-4" /> Interview prep</TabsTrigger>
        </TabsList>
        <TabsContent value="cover-letter" className="mt-4"><CoverLetter versionId={versionId} jobId={jobId} /></TabsContent>
        <TabsContent value="rewrite" className="mt-4"><SectionRewrite versionId={versionId} jobId={jobId} resume={resume.data} /></TabsContent>
        <TabsContent value="writing" className="mt-4">{versionId && <WritingCheck key={versionId} versionId={versionId} />}</TabsContent>
        <TabsContent value="interview" className="mt-4">{versionId && <InterviewPrep versionId={versionId} jobId={jobId} />}</TabsContent>
      </Tabs>
    </div>
  );
}
