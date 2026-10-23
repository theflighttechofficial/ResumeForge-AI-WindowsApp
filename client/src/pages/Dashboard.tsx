import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, BadgeCheck, Briefcase, Compass, FilePlus2, FileText, FlaskConical, Gauge, GraduationCap, ScanSearch, ShieldCheck, Target, TrendingUp, Upload, Wand2 } from 'lucide-react';
import { JOB_STATUS_LABELS } from '@resumeforge/shared';
import { useApp } from '@/lib/app';
import { useAnalytics, useJobs, useResumes } from '@/lib/queries';
import { cn, scoreTone, timeAgo, toneText } from '@/lib/utils';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { EmptyState, Skeleton } from '@/components/ui/misc';
import { NewResumeDialog, useLoadDemo } from '@/components/resume/NewResumeDialog';
import { AIStatusDetails } from '@/components/ai/AIStatus';

function Metric({ icon: Icon, label, value, hint, to, tone }: { icon: typeof Gauge; label: string; value: React.ReactNode; hint?: string; to?: string; tone?: string }) {
  const body = (
    <div className="flex h-full flex-col gap-2 rounded-xl border bg-card p-4 transition-colors hover:border-primary/40">
      <div className="flex items-center gap-2 text-xs text-muted-foreground"><Icon className="size-3.5" /> {label}</div>
      <div className={cn('text-2xl font-semibold tabular-nums tracking-tight', tone)}>{value}</div>
      {hint && <div className="text-xs text-muted-foreground">{hint}</div>}
    </div>
  );
  return to ? <Link to={to} className="block h-full">{body}</Link> : body;
}

export default function Dashboard() {
  const { profile, account } = useApp();
  const resumes = useResumes();
  const jobs = useJobs();
  const stats = useAnalytics();
  const demo = useLoadDemo();
  const nav = useNavigate();
  const master = resumes.data?.find((r) => r.isMaster) ?? resumes.data?.[0];
  const first = (profile?.fullName || account?.name || '').split(' ')[0];
  const s = stats.data;

  const actions = [
    { title: 'Create resume', text: 'Start in the builder', icon: FilePlus2, render: (c: React.ReactNode) => <NewResumeDialog trigger={c} /> },
    { title: 'Import resume', text: 'PDF, DOCX or TXT', icon: Upload, to: '/resumes/import' },
    { title: 'ATS Analyzer', text: 'Readiness for a job', icon: ShieldCheck, to: `/ats${master ? `?resume=${master.id}` : ''}` },
    { title: 'Job Matcher', text: 'Compare to a JD', icon: Target, to: `/match${master ? `?resume=${master.id}` : ''}` },
    { title: 'Optimize', text: 'Approve safe fixes', icon: Wand2, to: `/optimize${master ? `?resume=${master.id}` : ''}` },
    { title: 'Learn', text: 'Guides & prompts', icon: GraduationCap, to: '/learn' },
  ];

  return (
    <div>
      <PageHeader
        title={`Welcome${first ? `, ${first}` : ''}`}
        description="Your resumes, applications and skill gaps — all stored on this computer."
        actions={<NewResumeDialog trigger={<Button><FilePlus2 /> New resume</Button>} />}
      />

      {resumes.isLoading ? (
        <div className="grid gap-4 md:grid-cols-5"><Skeleton className="h-28" /><Skeleton className="h-28" /><Skeleton className="h-28" /><Skeleton className="h-28" /><Skeleton className="h-28" /></div>
      ) : !master ? (
        <EmptyState
          icon={FileText}
          title="No resumes yet"
          description="Create a resume, import an existing one, or load sample data to explore every feature."
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <NewResumeDialog trigger={<Button><FilePlus2 /> Create resume</Button>} />
              <Button variant="outline" asChild><Link to="/resumes/import"><Upload /> Import resume</Link></Button>
              <Button variant="ghost" loading={demo.busy} onClick={async () => { const r = await demo.run(); if (r) nav(`/ats?resume=${r.id}`); }}><FlaskConical /> Load sample data</Button>
            </div>
          }
        />
      ) : (
        <div className="grid gap-6">
          <section aria-label="Key numbers" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <Metric icon={BadgeCheck} label="ATS Ready resumes" value={s ? `${s.atsReadyResumes} / ${s.resumes}` : '—'} hint="Latest check passed every gate" to="/resumes" tone={s?.atsReadyResumes ? 'text-success' : undefined} />
            <Metric icon={Gauge} label="Average ATS Readiness" value={s?.averageReadiness ?? '—'} hint={s?.averageReadiness == null ? 'Run an ATS check' : 'Across your latest checks'} to="/ats" tone={toneText[scoreTone(s?.averageReadiness ?? null)]} />
            <Metric icon={Briefcase} label="Applications" value={s?.applications ?? '—'} hint={s ? `${s.statusCounts.interview ?? 0} interview · ${s.statusCounts.offer ?? 0} offer` : undefined} to="/applications" />
            <Metric icon={ScanSearch} label="Jobs analyzed" value={s?.jobsAnalyzed ?? '—'} hint="Saved job descriptions" to="/career" />
            <Metric icon={Compass} label="Top skill gap" value={<span className="text-lg">{s?.topSkillGap?.skill ?? '—'}</span>} hint={s?.topSkillGap ? `Requested in ${s.topSkillGap.jobs} of ${s.topSkillGap.total} jobs` : 'Analyze a few jobs to see it'} to="/career" />
          </section>

          <section aria-label="Quick actions" className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {actions.map((a) => {
              const inner = (
                <button className="group flex h-full w-full flex-col items-start gap-3 rounded-xl border bg-card p-4 text-left transition-colors hover:border-primary/50 hover:bg-accent/30 cursor-pointer">
                  <div className="flex size-9 items-center justify-center rounded-lg bg-accent"><a.icon className="size-4 text-accent-foreground" /></div>
                  <div><div className="text-sm font-medium">{a.title}</div><div className="text-xs text-muted-foreground">{a.text}</div></div>
                </button>
              );
              return <div key={a.title}>{a.render ? a.render(inner) : <Link to={a.to!} className="block h-full">{inner}</Link>}</div>;
            })}
          </section>

          <div className="grid gap-4 lg:grid-cols-3">
            <Card className="lg:col-span-2">
              <CardHeader className="flex-row items-center justify-between">
                <div><CardTitle>My resumes</CardTitle><CardDescription>{resumes.data!.length} version{resumes.data!.length === 1 ? '' : 's'} · score = latest ATS Readiness</CardDescription></div>
                <Button variant="ghost" size="sm" asChild><Link to="/resumes">View all <ArrowRight /></Link></Button>
              </CardHeader>
              <CardContent>
                <ul className="divide-y">
                  {resumes.data!.slice(0, 6).map((r) => (
                    <li key={r.id} className="flex items-center gap-3 py-2.5">
                      <FileText className="size-4 shrink-0 text-muted-foreground" />
                      <Link to={`/resumes/${r.id}/edit`} className="min-w-0 flex-1 truncate text-sm font-medium hover:underline">{r.name}</Link>
                      {r.isMaster ? <Badge variant="primary">Master</Badge> : <Badge variant="muted">Tailored</Badge>}
                      <span className={cn('w-10 text-right text-sm font-semibold tabular-nums', toneText[scoreTone(r.latestScore)])}>{r.latestScore ?? '—'}</span>
                      <span className="hidden w-28 text-right text-xs text-muted-foreground sm:block">{timeAgo(r.updatedAt)}</span>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
            <Card>
              <CardHeader><CardTitle>Local AI</CardTitle><CardDescription>Runs on this computer with Ollama.</CardDescription></CardHeader>
              <CardContent><AIStatusDetails compact /></CardContent>
            </Card>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader className="flex-row items-center justify-between">
                <div><CardTitle>Applications</CardTitle><CardDescription>Where each application stands.</CardDescription></div>
                <Button variant="ghost" size="sm" asChild><Link to="/applications">Open <ArrowRight /></Link></Button>
              </CardHeader>
              <CardContent>
                {jobs.data?.length ? (
                  <ul className="divide-y">
                    {jobs.data.slice(0, 5).map((j) => (
                      <li key={j.id} className="flex items-center gap-3 py-2.5 text-sm">
                        <div className="min-w-0 flex-1"><div className="truncate font-medium">{j.role || 'Untitled role'}</div><div className="truncate text-xs text-muted-foreground">{j.company || '—'}</div></div>
                        <Badge variant={j.status === 'offer' ? 'success' : j.status === 'rejected' ? 'danger' : j.status === 'interview' || j.status === 'online_assessment' ? 'primary' : 'muted'}>{JOB_STATUS_LABELS[j.status]}</Badge>
                        <span className={cn('w-8 text-right font-semibold tabular-nums', toneText[scoreTone(j.atsScore)])}>{j.atsScore ?? '—'}</span>
                      </li>
                    ))}
                  </ul>
                ) : <p className="text-sm text-muted-foreground">Save job descriptions to match your resume and track applications.</p>}
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="flex-row items-center justify-between">
                <div><CardTitle>Progress</CardTitle><CardDescription>ATS Readiness over time.</CardDescription></div>
                <Button variant="ghost" size="sm" asChild><Link to="/analytics"><TrendingUp /> Details</Link></Button>
              </CardHeader>
              <CardContent>
                {s?.scoreHistory.length ? (
                  <ul className="divide-y">
                    {s.scoreHistory.slice(-5).reverse().map((h, i) => (
                      <li key={i} className="flex items-center gap-3 py-2.5 text-sm">
                        <span className={cn('w-8 font-semibold tabular-nums', toneText[scoreTone(h.ats)])}>{h.ats}</span>
                        <span className="min-w-0 flex-1 truncate">{h.versionName}</span>
                        <span className="text-xs text-muted-foreground">{timeAgo(h.date)}</span>
                      </li>
                    ))}
                  </ul>
                ) : <p className="text-sm text-muted-foreground">Run an ATS check to start tracking progress.</p>}
              </CardContent>
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}
