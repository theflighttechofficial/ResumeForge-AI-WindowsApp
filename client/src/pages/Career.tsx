import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Briefcase, Compass, GraduationCap, TrendingUp } from 'lucide-react';
import type { CareerIntelligence, CareerSkill } from '@resumeforge/shared';
import { api } from '@/lib/api';
import { useResumes } from '@/lib/queries';
import { PageHeader } from '@/components/layout/PageHeader';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Select } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { EmptyState, ProgressBar, Skeleton } from '@/components/ui/misc';
import { LearnMoreButton } from '@/components/learn/LearnMore';
import { useApp } from '@/lib/app';

interface CareerResponse { versionId: string | null; versionName: string | null; intelligence: CareerIntelligence }

const STRENGTH: Record<CareerSkill['resumeStrength'], { label: string; variant: 'success' | 'primary' | 'warning' | 'danger' }> = {
  strong: { label: 'Demonstrated', variant: 'success' },
  implied: { label: 'Implied', variant: 'primary' },
  listed: { label: 'Listed only', variant: 'warning' },
  mentioned: { label: 'Mentioned', variant: 'warning' },
  missing: { label: 'Not on resume', variant: 'danger' },
};

export default function Career() {
  const resumes = useResumes();
  const [versionId, setVersionId] = useState('');
  const q = useQuery({
    queryKey: ['career', versionId],
    queryFn: () => api<CareerResponse>(`/career/intelligence${versionId ? `?versionId=${versionId}` : ''}`),
  });
  const ci = q.data?.intelligence;
  const { profile } = useApp();
  const student = profile?.preferences.studentMode === 'on';
  const topRequested = ci ? ci.skills.slice(0, 3).map((s) => s.term) : [];
  const biggestGap = ci?.opportunity?.skill ?? ci?.gaps[0] ?? null;

  return (
    <div>
      <PageHeader
        eyebrow="Career Intelligence"
        title="What your target jobs keep asking for"
        description="Aggregated across every job description you saved, compared with your resume. Calculated on this computer."
        actions={
          <div className="w-64">
            <Select value={versionId || q.data?.versionId || ''} onValueChange={setVersionId} ariaLabel="Compare with resume" placeholder="Compare with resume"
              options={(resumes.data ?? []).map((r) => ({ value: r.id, label: r.name, hint: r.isMaster ? 'Master' : 'Tailored' }))} />
          </div>
        }
      />
      {q.isLoading && <div className="grid gap-4"><Skeleton className="h-32" /><Skeleton className="h-64" /></div>}
      {ci && ci.jobsAnalyzed === 0 && (
        <EmptyState icon={Briefcase} title="No jobs analyzed yet" description="Save a few job descriptions you’re interested in. Career intelligence shows which skills appear most often and where your resume has gaps."
          action={<Button asChild><Link to="/applications">Open applications</Link></Button>} />
      )}
      {ci && ci.jobsAnalyzed > 0 && (
        <div className="grid gap-6">
          <Card>
            <CardContent className="flex flex-wrap items-center justify-between gap-3 pt-6 text-sm">
              <p className="max-w-3xl">
                You analyzed <span className="font-semibold">{ci.jobsAnalyzed} job{ci.jobsAnalyzed === 1 ? '' : 's'}</span>.
                {topRequested.length > 0 && <> Most requested: <span className="font-semibold">{topRequested.join(', ')}</span>.</>}
                {biggestGap && <> Your biggest recurring skill gap is <span className="font-semibold text-danger">{biggestGap.term}</span> ({biggestGap.jobs} of {ci.jobsAnalyzed} jobs).</>}
              </p>
              {ci.gaps.length > 0 && (
                <LearnMoreButton kind="roadmap" label="Build a career roadmap" variant="outline" size="sm"
                  context={{ student, gaps: ci.gaps.map((g) => g.term), strengths: ci.strengths.map((g) => g.term) }} />
              )}
            </CardContent>
          </Card>
          {ci.opportunity ? (
            <Card className="border-primary/30 bg-accent/30">
              <CardHeader>
                <CardTitle className="flex items-center gap-2"><TrendingUp className="size-4" /> Biggest opportunity: {ci.opportunity.skill.term}</CardTitle>
                <CardDescription className="text-foreground/80">{ci.opportunity.message}</CardDescription>
              </CardHeader>
              <CardContent className="grid gap-3 text-sm">
                <p>{ci.opportunity.advice}</p>
                <div><LearnMoreButton kind="missing-skill" variant="outline" context={{ skill: ci.opportunity.skill.term, jobsAsking: ci.opportunity.skill.jobs, totalJobs: ci.jobsAnalyzed, student }} /></div>
                {ci.opportunity.learningPath && (
                  <div>
                    <div className="mb-1 flex items-center gap-2 font-medium"><GraduationCap className="size-4" /> Suggested learning path</div>
                    <ol className="grid gap-1 text-muted-foreground">{ci.opportunity.learningPath.map((s, i) => <li key={s}>{i + 1}. {s}</li>)}</ol>
                    <p className="mt-2 text-xs text-muted-foreground">General guidance — not taken from any job posting.</p>
                  </div>
                )}
              </CardContent>
            </Card>
          ) : (
            <Card><CardHeader><CardTitle className="flex items-center gap-2"><Compass className="size-4" /> No major gaps</CardTitle><CardDescription>Every skill that appears in two or more of your saved jobs is already represented on your resume.</CardDescription></CardHeader></Card>
          )}

          <Card>
            <CardHeader>
              <CardTitle>Skill frequency across {ci.jobsAnalyzed} job{ci.jobsAnalyzed === 1 ? '' : 's'}</CardTitle>
              <CardDescription>Compared with {q.data?.versionName ? `“${q.data.versionName}”` : 'your resume'}.</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="divide-y">
                {ci.skills.map((s) => (
                  <div key={s.term} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-2 text-sm sm:grid-cols-[180px_minmax(0,1fr)_120px]">
                    <span className="truncate font-medium">{s.term}</span>
                    <div className="hidden items-center gap-2 sm:flex"><ProgressBar value={s.pct} tone="primary" label={s.term} /><span className="w-24 shrink-0 text-xs tabular-nums text-muted-foreground">{s.pct}% ({s.jobs}/{ci.jobsAnalyzed})</span></div>
                    <Badge variant={STRENGTH[s.resumeStrength].variant} className="justify-self-end">{STRENGTH[s.resumeStrength].label}</Badge>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>

          <div className="grid gap-6 md:grid-cols-2">
            <Card>
              <CardHeader><CardTitle>Your strengths</CardTitle><CardDescription>Frequently requested and demonstrated in your experience or projects.</CardDescription></CardHeader>
              <CardContent className="flex flex-wrap gap-1.5">{ci.strengths.length ? ci.strengths.map((s) => <Badge key={s.term} variant="success">{s.term} · {s.pct}%</Badge>) : <p className="text-sm text-muted-foreground">None yet.</p>}</CardContent>
            </Card>
            <Card>
              <CardHeader><CardTitle>Gaps</CardTitle><CardDescription>Requested repeatedly but not on your resume. Add only what you can genuinely demonstrate.</CardDescription></CardHeader>
              <CardContent className="flex flex-wrap gap-1.5">{ci.gaps.length ? ci.gaps.map((s) => <Badge key={s.term} variant="danger">{s.term} · {s.pct}%</Badge>) : <p className="text-sm text-muted-foreground">No repeated gaps.</p>}</CardContent>
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}
