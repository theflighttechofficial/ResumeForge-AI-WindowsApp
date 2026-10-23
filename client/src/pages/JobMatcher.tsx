import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { BookmarkPlus, Brain, CheckCircle2, ClipboardPaste, ShieldCheck, Target, TriangleAlert, Wand2 } from 'lucide-react';
import { toast } from 'sonner';
import type { AnalysisRecord, AnalysisReport, JobIntelligence, JobRecord } from '@resumeforge/shared';
import { api, errorMessage } from '@/lib/api';
import { aiAvailable, useApp } from '@/lib/app';
import { EvidencePanel } from '@/components/ai/AIPanels';
import { LearnMoreButton } from '@/components/learn/LearnMore';
import { qk, useAnalyzeJob, useInvalidate, useJobs, useResume, useResumes } from '@/lib/queries';
import { PageHeader } from '@/components/layout/PageHeader';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Field, Input, Textarea } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Switch, EmptyState } from '@/components/ui/misc';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { JobIntelligenceCard, MatchBars, ResponsibilityCoverage, SkillGapPanel, StrongMatches } from '@/components/analysis/MatchViews';
import { KeywordChip } from '@/components/analysis/Keywords';
import { ScoreBreakdown } from '@/components/analysis/ScoreBreakdown';

export default function JobMatcher() {
  const [params] = useSearchParams();
  const { ai } = useApp();
  const resumes = useResumes();
  const jobs = useJobs();
  const inv = useInvalidate();
  const analyzeJob = useAnalyzeJob();
  const [versionId, setVersionId] = useState(params.get('resume') ?? '');
  const [source, setSource] = useState<'paste' | 'saved'>(params.get('job') ? 'saved' : 'paste');
  const [jobId, setJobId] = useState(params.get('job') ?? '');
  const [company, setCompany] = useState('');
  const [role, setRole] = useState('');
  const [description, setDescription] = useState('');
  const [useAI, setUseAI] = useState(true);
  const [intel, setIntel] = useState<JobIntelligence | null>(null);
  const [report, setReport] = useState<AnalysisReport | null>(null);
  const [matching, setMatching] = useState(false);
  const [saving, setSaving] = useState(false);
  const resume = useResume(versionId || undefined);
  const aiReady = aiAvailable(ai);

  useEffect(() => { if (!versionId && resumes.data?.length) setVersionId((resumes.data.find((r) => r.isMaster) ?? resumes.data[0]).id); }, [resumes.data, versionId]);
  const savedJob = jobs.data?.find((j) => j.id === jobId);
  useEffect(() => { if (source === 'saved' && savedJob?.intelligence) setIntel(savedJob.intelligence); }, [source, savedJob]);

  const runJobAnalysis = async () => {
    try {
      const r = await analyzeJob.mutateAsync({ description, company: company || undefined, role: role || undefined, useAI: useAI && aiReady });
      setIntel(r.intelligence);
      if (r.notice) toast.info(r.notice);
      if (!role && r.intelligence.role !== 'Untitled role') setRole(r.intelligence.role);
      if (!company && r.intelligence.company) setCompany(r.intelligence.company);
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  const saveJob = async (): Promise<JobRecord | null> => {
    setSaving(true);
    try {
      const r = await api<{ job: JobRecord }>(`/jobs${useAI && aiReady ? '?ai=1' : ''}`, { body: { company, role, description, status: 'saved' } });
      await inv(qk.jobs);
      setSource('saved');
      setJobId(r.job.id);
      setIntel(r.job.intelligence);
      toast.success('Job saved to your workspace');
      return r.job;
    } catch (e) {
      toast.error(errorMessage(e));
      return null;
    } finally {
      setSaving(false);
    }
  };

  const match = async () => {
    if (!versionId) { toast.error('Choose a resume first.'); return; }
    setMatching(true);
    try {
      const body = source === 'saved' ? { versionId, jobId } : { versionId, description };
      const r = await api<{ analysis: AnalysisRecord | null; report: AnalysisReport }>('/analyze/match', { body });
      setReport(r.report);
      if (!intel && r.report.job) setIntel(r.report.job);
      await inv(qk.resumes, ['analyses'], qk.analytics, qk.jobs);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setMatching(false);
    }
  };

  const canMatch = Boolean(versionId) && (source === 'saved' ? Boolean(jobId) && (savedJob?.description.trim().length ?? 0) >= 40 : description.trim().length >= 40);
  const resumeSkills = resume.data ? resume.data.document.skills.technical.length + resume.data.document.skills.tools.length + resume.data.document.skills.softSkills.length : 0;

  return (
    <div>
      <PageHeader eyebrow="Job Matcher" title="Compare your resume to a job" description="Paste a job description to extract its requirements, then see exactly where your resume matches — and where it doesn’t." />
      <div className="grid gap-6 lg:grid-cols-[380px_minmax(0,1fr)]">
        <div className="grid content-start gap-4">
          <Card>
            <CardHeader><CardTitle>1. Resume</CardTitle></CardHeader>
            <CardContent>
              <Select value={versionId} onValueChange={(v) => { setVersionId(v); setReport(null); }} ariaLabel="Resume" placeholder="Choose a resume" options={(resumes.data ?? []).map((r) => ({ value: r.id, label: r.name, hint: r.isMaster ? 'Master' : 'Tailored' }))} />
            </CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle>2. Job description</CardTitle></CardHeader>
            <CardContent className="grid gap-3">
              <Tabs value={source} onValueChange={(v) => { setSource(v as 'paste' | 'saved'); setReport(null); setIntel(null); }}>
                <TabsList className="grid w-full grid-cols-2"><TabsTrigger value="paste"><ClipboardPaste /> Paste</TabsTrigger><TabsTrigger value="saved"><BookmarkPlus /> Saved jobs</TabsTrigger></TabsList>
                <TabsContent value="paste" className="grid gap-3">
                  <div className="grid grid-cols-2 gap-2">
                    <Field label="Company"><Input value={company} onChange={(e) => setCompany(e.target.value)} placeholder="Optional" /></Field>
                    <Field label="Role"><Input value={role} onChange={(e) => setRole(e.target.value)} placeholder="Optional" /></Field>
                  </div>
                  <Field label="Job description" hint={`${description.length.toLocaleString()} / 30,000 characters`}>
                    <Textarea value={description} onChange={(e) => setDescription(e.target.value.slice(0, 30000))} rows={10} placeholder="Paste the full job description — responsibilities, requirements and nice-to-haves." aria-label="Job description" />
                  </Field>
                  <label className={`flex items-center gap-2 text-xs ${aiReady ? '' : 'opacity-60'}`}><Switch checked={useAI && aiReady} disabled={!aiReady} onCheckedChange={setUseAI} /> Local AI enrichment {aiReady ? '(verified against the JD text)' : '(local AI unavailable)'}</label>
                  <div className="flex flex-wrap gap-2">
                    <Button variant="secondary" onClick={runJobAnalysis} loading={analyzeJob.isPending} disabled={description.trim().length < 40}><Brain /> Analyze job</Button>
                    <Button variant="ghost" onClick={saveJob} loading={saving} disabled={description.trim().length < 40}><BookmarkPlus /> Save job</Button>
                  </div>
                </TabsContent>
                <TabsContent value="saved">
                  <Select value={jobId} onValueChange={(v) => { setJobId(v); setReport(null); }} ariaLabel="Saved job" placeholder={jobs.data?.length ? 'Choose a saved job' : 'No saved jobs yet'}
                    options={(jobs.data ?? []).map((j) => ({ value: j.id, label: j.role || 'Untitled role', hint: j.description.trim().length >= 40 ? j.company : `${j.company ? `${j.company} · ` : ''}no job description saved` }))} />
                </TabsContent>
              </Tabs>
            </CardContent>
          </Card>
          <Button size="lg" onClick={match} loading={matching} disabled={!canMatch}><Target /> Match resume to job</Button>
        </div>

        <div className="grid content-start gap-6">
          {!intel && !report && (
            <EmptyState icon={Target} title="Results appear here" description="Analyze a job to see its requirements, then match your resume to see strong matches, gaps and evidence." />
          )}
          {report?.match && (
            <>
              <div className="grid gap-6 md:grid-cols-2">
                <Card><CardHeader><CardTitle>Job Match</CardTitle><CardDescription>A separate score: how well your resume covers this job’s requirements.</CardDescription></CardHeader><CardContent><MatchBars match={report.match} /></CardContent></Card>
                <Card><CardHeader><CardTitle>ATS Readiness vs this job: {report.scores.ats}/100</CardTitle><CardDescription>{report.readiness.statusLabel} · an optimization benchmark, not a guarantee of progression.</CardDescription></CardHeader><CardContent><ScoreBreakdown scores={report.scores} /></CardContent></Card>
              </div>
              <div className="grid gap-6 md:grid-cols-2">
                <Card>
                  <CardHeader><CardTitle className="flex items-center gap-2"><CheckCircle2 className="size-4 text-success" /> Strong matches</CardTitle><CardDescription>Expand to see exactly where each appears.</CardDescription></CardHeader>
                  <CardContent><StrongMatches items={report.match.strong} /></CardContent>
                </Card>
                <Card>
                  <CardHeader><CardTitle className="flex items-center gap-2"><TriangleAlert className="size-4 text-warning" /> Missing / weak matches</CardTitle><CardDescription>Add only what you genuinely have.</CardDescription></CardHeader>
                  <CardContent className="grid gap-3">
                    {(['critical', 'important', 'nice'] as const).map((imp) => {
                      const items = report.match!.missing.filter((k) => k.importance === imp);
                      if (!items.length) return null;
                      return (
                        <div key={imp}>
                          <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{imp === 'nice' ? 'Nice to have' : imp}</div>
                          <div className="flex flex-wrap gap-1.5">{items.map((k) => <KeywordChip key={k.term} k={k} />)}</div>
                        </div>
                      );
                    })}
                    {!report.match.missing.length && <p className="text-sm text-muted-foreground">Nothing missing.</p>}
                    {report.match.missing.some((k) => k.importance !== 'nice') && (
                      <div className="flex flex-wrap items-center gap-1 border-t pt-2 text-xs text-muted-foreground">
                        Learn:
                        {report.match.missing.filter((k) => k.importance !== 'nice').slice(0, 4).map((k) => (
                          <LearnMoreButton key={k.term} kind="missing-skill" label={k.term} doc={resume.data?.document} context={{ skill: k.term, role: report.job?.role, company: report.job?.company }} />
                        ))}
                      </div>
                    )}
                  </CardContent>
                </Card>
              </div>
              {source === 'saved' && jobId ? <EvidencePanel versionId={versionId} jobId={jobId} /> : (
                <p className="rounded-lg border border-dashed p-3 text-sm text-muted-foreground">Save this job to check <span className="font-medium text-foreground">semantic evidence</span> — the local AI shows where your experience demonstrates each requirement.</p>
              )}
              <Card><CardHeader><CardTitle>Skill gap analysis</CardTitle></CardHeader><CardContent><SkillGapPanel match={report.match} resumeSkillCount={resumeSkills} /></CardContent></Card>
              {report.match.responsibilities.length > 0 && <Card><CardHeader><CardTitle>Responsibilities coverage</CardTitle><CardDescription>Which of the job’s responsibilities your bullets already demonstrate.</CardDescription></CardHeader><CardContent><ResponsibilityCoverage match={report.match} /></CardContent></Card>}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-accent/40 p-4">
                <div className="text-sm"><span className="font-medium">Ready to close the gaps?</span> <span className="text-muted-foreground">Run the full ATS Readiness check, or review truth-checked changes one by one.</span></div>
                <div className="flex flex-wrap gap-2">
                  {source === 'saved' && jobId && <Button asChild variant="outline"><Link to={`/ats?resume=${versionId}&job=${jobId}`}><ShieldCheck /> ATS Readiness</Link></Button>}
                  <Button asChild><Link to={`/optimize?resume=${versionId}${source === 'saved' && jobId ? `&job=${jobId}` : ''}`}><Wand2 /> Optimize for this job</Link></Button>
                </div>
              </div>
              {source === 'paste' && <p className="text-xs text-muted-foreground">Tip: save this job to track the application and optimize a tailored version against it.</p>}
            </>
          )}
          {intel && <Card><CardHeader><CardTitle>Job intelligence</CardTitle></CardHeader><CardContent><JobIntelligenceCard job={intel} /></CardContent></Card>}
        </div>
      </div>
    </div>
  );
}
