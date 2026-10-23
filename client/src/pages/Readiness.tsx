import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { BookmarkPlus, ClipboardPaste, Eye, GitBranch, ShieldCheck, ShieldQuestion, Wand2 } from 'lucide-react';
import { toast } from 'sonner';
import {
  provenanceKey,
  READINESS_DISCLAIMER,
  resumeFragments,
  type ReadinessResult,
  type ResumeDocument,
  type WithFactsResult,
} from '@resumeforge/shared';
import { api, errorMessage } from '@/lib/api';
import { aiAvailable, useApp } from '@/lib/app';
import { AIReviewPanel } from '@/components/ai/AIPanels';
import { LearnMoreButton } from '@/components/learn/LearnMore';
import { qk, useInvalidate, useJobs, useResume, useResumes } from '@/lib/queries';
import { PageHeader } from '@/components/layout/PageHeader';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Field, Input, Textarea } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { EmptyState } from '@/components/ui/misc';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Badge } from '@/components/ui/badge';
import { ScoreBreakdown } from '@/components/analysis/ScoreBreakdown';
import { FixPlanCard, TopRecommendations } from '@/components/analysis/Impact';
import {
  BlockerList,
  CriticalChecklist,
  Disclaimer,
  GeneralRecommendations,
  JobRequirements,
  ProjectFacetsView,
  ReadinessHero,
  SmartQuestions,
} from '@/components/readiness/ReadinessViews';

type StudentMode = 'auto' | 'on' | 'off';


/** Statements generated earlier that still need the user's confirmation. */
function flaggedClaims(doc: ResumeDocument | undefined) {
  if (!doc) return [];
  const frags = new Map(resumeFragments(doc).map((f) => [provenanceKey(f.target), f]));
  return Object.entries(doc.provenance ?? {})
    .filter(([k, c]) => (c === 'needs-verification' || c === 'unsupported') && frags.has(k))
    .map(([k, c]) => ({ key: k, claim: c, label: frags.get(k)!.label, text: frags.get(k)!.text }));
}

export default function Readiness() {
  const [params] = useSearchParams();
  const { ai } = useApp();
  const navigate = useNavigate();
  const resumes = useResumes();
  const jobs = useJobs();
  const inv = useInvalidate();
  const profile = useQuery({ queryKey: qk.profile, queryFn: () => api<{ profile: { preferences: { studentMode?: StudentMode } } }>('/me').then((r) => r.profile) });

  const [versionId, setVersionId] = useState(params.get('resume') ?? '');
  const [source, setSource] = useState<'paste' | 'saved'>(params.get('job') ? 'saved' : 'paste');
  const [jobId, setJobId] = useState(params.get('job') ?? '');
  const [company, setCompany] = useState('');
  const [role, setRole] = useState('');
  const [location, setLocation] = useState('');
  const [url, setUrl] = useState('');
  const [description, setDescription] = useState('');
  const [studentMode, setStudentMode] = useState<StudentMode>('auto');
  const [result, setResult] = useState<ReadinessResult | null>(null);
  const [checking, setChecking] = useState(false);
  const [fixing, setFixing] = useState(false);
  const resume = useResume(versionId || undefined);
  const aiReady = aiAvailable(ai);

  useEffect(() => { if (!versionId && resumes.data?.length) setVersionId((resumes.data.find((r) => r.isMaster) ?? resumes.data[0]).id); }, [resumes.data, versionId]);
  useEffect(() => { if (profile.data?.preferences.studentMode) setStudentMode(profile.data.preferences.studentMode); }, [profile.data]);

  const selectedVersion = resumes.data?.find((r) => r.id === versionId);
  const savedJob = jobs.data?.find((j) => j.id === jobId);
  const savedJobMissingText = source === 'saved' && Boolean(savedJob) && (savedJob?.description.trim().length ?? 0) < 40;
  const canRun = Boolean(versionId) && (source === 'saved' ? Boolean(jobId) && !savedJobMissingText : description.trim().length >= 40);
  const jobBody = () => (source === 'saved' ? { jobId } : { company: company || undefined, role: role || undefined, location: location || undefined, url: url || undefined, description, saveJob: true });

  /** After the first run, a pasted job is saved — reuse it instead of saving duplicates. */
  const adoptJob = (id: string | null) => {
    if (id && source === 'paste') { setSource('saved'); setJobId(id); }
  };

  const check = async (_quiet = false) => {
    if (!canRun) return;
    setChecking(true);
    try {
      const r = await api<ReadinessResult>('/readiness/check', { body: { versionId, studentMode, ...jobBody() } });
      setResult(r);
      adoptJob(r.jobId);
      await inv(qk.resumes, qk.jobs, ['analyses'], qk.analytics, qk.resume(versionId));
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setChecking(false);
    }
  };

  /** Fix All = the approval-based optimization loop on the Optimize page (nothing is changed without approval). */
  const fixAll = async () => {
    if (!canRun) return;
    setFixing(true);
    try {
      let jid = source === 'saved' ? jobId : result?.jobId ?? '';
      if (!jid) {
        const r = await api<ReadinessResult>('/readiness/check', { body: { versionId, studentMode, ...jobBody() } });
        jid = r.jobId ?? '';
        await inv(qk.jobs);
      }
      if (!jid) throw new Error('Save the job first.');
      navigate(`/optimize?resume=${versionId}&job=${jid}`);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setFixing(false);
    }
  };

  const onFactsApplied = async (_r: WithFactsResult) => {
    await inv(qk.resume(versionId));
    await check(true);
  };

  const flagged = useMemo(() => flaggedClaims(resume.data?.document), [resume.data]);
  const confirmClaims = async (keys: string[]) => {
    try {
      await api('/readiness/claims/confirm', { body: { versionId, keys } });
      toast.success('Marked as confirmed by you');
      await inv(qk.resume(versionId));
      await check(true);
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  const r = result?.readiness;
  const report = result?.report;

  return (
    <div>
      <PageHeader
        eyebrow="ATS Analyzer"
        title="ATS Readiness for a specific job"
        description="Checks your resume against the job description you provide: parsing on the exported PDF, keywords, relevance, skills, structure, quality, formatting and completeness."
      />
      <div className="grid gap-6 lg:grid-cols-[380px_minmax(0,1fr)]">
        {/* ---------------- input ---------------- */}
        <div className="grid content-start gap-4 lg:sticky lg:top-6">
          <Card>
            <CardHeader><CardTitle>1. Resume</CardTitle></CardHeader>
            <CardContent className="grid gap-2">
              <Select value={versionId} onValueChange={(v) => { setVersionId(v); setResult(null); }} ariaLabel="Resume" placeholder={resumes.data?.length ? 'Choose a resume' : 'No resumes yet'}
                options={(resumes.data ?? []).map((x) => ({ value: x.id, label: x.name, hint: x.isMaster ? 'Master' : 'Tailored' }))} />
              {selectedVersion?.isMaster && <p className="text-xs text-muted-foreground">Approved optimization changes are saved to a new tailored version — your master resume is never changed.</p>}
              {!resumes.data?.length && !resumes.isLoading && <Button asChild variant="outline" size="sm"><Link to="/">Create or upload a resume</Link></Button>}
            </CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle>2. Target job</CardTitle><CardDescription>ATS Readiness is always measured against a specific job description.</CardDescription></CardHeader>
            <CardContent className="grid gap-3">
              <Tabs value={source} onValueChange={(v) => { setSource(v as 'paste' | 'saved'); setResult(null); }}>
                <TabsList className="grid w-full grid-cols-2"><TabsTrigger value="paste"><ClipboardPaste /> New job</TabsTrigger><TabsTrigger value="saved"><BookmarkPlus /> Saved jobs</TabsTrigger></TabsList>
                <TabsContent value="paste" className="grid gap-3">
                  <div className="grid grid-cols-2 gap-2">
                    <Field label="Company"><Input value={company} onChange={(e) => setCompany(e.target.value)} placeholder="e.g. Google" maxLength={160} /></Field>
                    <Field label="Role"><Input value={role} onChange={(e) => setRole(e.target.value)} placeholder="e.g. ML Engineer" maxLength={160} /></Field>
                    <Field label="Location"><Input value={location} onChange={(e) => setLocation(e.target.value)} placeholder="Optional" maxLength={160} /></Field>
                    <Field label="Job URL"><Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="Optional" maxLength={500} /></Field>
                  </div>
                  <Field label="Job description" hint={`${description.length.toLocaleString()} / 30,000 characters`}>
                    <Textarea value={description} onChange={(e) => setDescription(e.target.value.slice(0, 30000))} rows={9} placeholder="Paste the full job description — responsibilities, requirements and nice-to-haves." aria-label="Job description" />
                  </Field>
                  <p className="text-xs text-muted-foreground">The job is saved to your job workspace so you can track the application.</p>
                </TabsContent>
                <TabsContent value="saved">
                  <Select value={jobId} onValueChange={(v) => { setJobId(v); setResult(null); }} ariaLabel="Saved job" placeholder={jobs.data?.length ? 'Choose a saved job' : 'No saved jobs yet'}
                    options={(jobs.data ?? []).map((j) => ({ value: j.id, label: j.role || 'Untitled role', hint: j.description.trim().length >= 40 ? j.company : `${j.company ? `${j.company} · ` : ''}no job description saved` }))} />
                  {savedJobMissingText && <p className="mt-2 text-xs text-warning">This saved job has no job description. Add it in <Link to="/applications" className="font-medium underline">Applications</Link>, or paste it under “New job”.</p>}
                </TabsContent>
              </Tabs>
            </CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle>3. Options</CardTitle></CardHeader>
            <CardContent className="grid gap-3">
              <Field label="Student / fresh graduate mode">
                <Select value={studentMode} onValueChange={(v) => setStudentMode(v as StudentMode)} ariaLabel="Student mode"
                  options={[{ value: 'auto', label: 'Automatic', hint: 'Detected from your resume' }, { value: 'on', label: 'On', hint: 'Projects & internships count' }, { value: 'off', label: 'Off' }]} />
              </Field>
            </CardContent>
          </Card>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-1">
            <Button size="lg" onClick={() => check()} loading={checking} disabled={!canRun || fixing}><ShieldCheck /> Check ATS Readiness</Button>
            <Button size="lg" variant="secondary" onClick={fixAll} loading={fixing} disabled={!canRun || checking}><GitBranch /> Optimize with approval</Button>
          </div>
        </div>

        {/* ---------------- results ---------------- */}
        <div className="grid content-start gap-6">
          {!r && (
            <EmptyState icon={ShieldCheck} title="Your ATS Readiness report appears here"
              description="Choose a resume and a job, then check readiness. You’ll see the score, the critical checks, exactly what blocks 80+, and the changes that can be made safely." />
          )}
          {r && report && (
            <>
              <ReadinessHero r={r} />

              <FixPlanCard report={report} action={!r.ready || (report.fixPlan?.steps.length ?? 0) > 0 ? <Button onClick={fixAll} loading={fixing}><Wand2 /> Review &amp; apply</Button> : undefined} />

              <BlockerList r={r} onFixAll={r.ready ? undefined : fixAll} fixing={fixing}
                renderAction={(b) => <LearnMoreButton kind="ats" doc={resume.data?.document} context={{ issue: b.title, detail: b.detail, role: r.jobContext?.role, company: r.jobContext?.company, student: r.studentMode }} />} />

              {flagged.length > 0 && (
                <Card>
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2"><ShieldQuestion className="size-4 text-warning" /> Statements that need your confirmation</CardTitle>
                    <CardDescription>These were generated earlier and are not directly supported by your resume. Confirm only what is accurate — otherwise edit or remove the line in the builder.</CardDescription>
                  </CardHeader>
                  <CardContent className="grid gap-2">
                    {flagged.map((f) => (
                      <div key={f.key} className="flex flex-wrap items-start justify-between gap-2 rounded-lg border p-3 text-sm">
                        <div className="min-w-0"><div className="text-xs text-muted-foreground">{f.label}</div><div>{f.text}</div></div>
                        <div className="flex gap-2">
                          <Button size="xs" variant="outline" onClick={() => confirmClaims([f.key])}>It’s accurate</Button>
                          <Button size="xs" variant="ghost" asChild><Link to={`/resumes/${versionId}/edit`}>Edit</Link></Button>
                        </div>
                      </div>
                    ))}
                  </CardContent>
                </Card>
              )}

              <SmartQuestions key={`${versionId}-${result?.analysis?.id ?? ''}`} questions={result.questions} versionId={versionId} onApplied={onFactsApplied} />

              <TopRecommendations suggestions={report.suggestions} />

              <div className="grid gap-6 xl:grid-cols-2">
                <CriticalChecklist checks={r.criticalChecks} />
                <Card>
                  <CardHeader><CardTitle>Score breakdown</CardTitle><CardDescription>Eight categories, frozen weights. Expand any row to see exactly how it was scored.</CardDescription></CardHeader>
                  <CardContent><ScoreBreakdown scores={report.scores} /></CardContent>
                </Card>
              </div>

              <div className="grid gap-6 xl:grid-cols-2">
                <JobRequirements keywords={report.keywords} basis={r.jobContext?.basis}
                  renderAction={(k) => (k.matched ? null : <LearnMoreButton kind="missing-skill" label="Learn" doc={resume.data?.document} context={{ skill: k.term, role: r.jobContext?.role, company: r.jobContext?.company, student: r.studentMode }} />)} />
                <GeneralRecommendations items={r.generalRecommendations} />
              </div>

              <ProjectFacetsView projects={result.projects} renderAction={(p) => {
                const item = resume.data ? [...resume.data.document.projects, ...resume.data.document.hackathons, ...resume.data.document.openSource].find((x) => x.id === p.itemId) : undefined;
                return <LearnMoreButton kind="project" label="Learn" doc={resume.data?.document} context={{ projectName: p.name, projectDescription: item?.description, technologies: item?.technologies, role: r.jobContext?.role, student: r.studentMode }} />;
              }} />

              <AIReviewPanel versionId={versionId} jobId={result.jobId} />

              <Card>
                <CardHeader><CardTitle>Prepare for the interview</CardTitle><CardDescription>Get a ready-made prompt for interview practice based on this job’s requirements.</CardDescription></CardHeader>
                <CardContent className="flex flex-wrap gap-2">
                  <LearnMoreButton kind="interview" variant="outline" size="sm" doc={resume.data?.document}
                    context={{ role: r.jobContext?.role, company: r.jobContext?.company, student: r.studentMode, requirements: report.keywords.filter((k) => k.importance !== 'nice').map((k) => k.term) }} />
                </CardContent>
              </Card>

              {result.exportValidation && (
                <Card>
                  <CardHeader><CardTitle className="flex items-center gap-2"><Eye className="size-4" /> Exported PDF re-read</CardTitle><CardDescription>We exported your resume and parsed it back, the way an ATS would.</CardDescription></CardHeader>
                  <CardContent className="flex flex-wrap gap-1.5">
                    {result.exportValidation.checks.map((c) => <Badge key={c.id} variant={c.ok ? 'success' : 'danger'} title={c.detail}>{c.label}</Badge>)}
                  </CardContent>
                </Card>
              )}

              <Disclaimer text={r.disclaimer || READINESS_DISCLAIMER} />
            </>
          )}
        </div>
      </div>
    </div>
  );
}
