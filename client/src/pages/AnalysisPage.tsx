import { useEffect, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { History, PencilLine, Play, Target, Wand2 } from 'lucide-react';
import { toast } from 'sonner';
import type { AnalysisRecord, AnalysisReport } from '@resumeforge/shared';
import { api, errorMessage } from '@/lib/api';
import { useAnalyses, useJobs, useResume, useRunAnalysis } from '@/lib/queries';
import { cn, scoreTone, timeAgo, toneText } from '@/lib/utils';
import { PageHeader } from '@/components/layout/PageHeader';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/select';
import { EmptyState, Skeleton } from '@/components/ui/misc';
import { AnalysisReportView } from '@/components/analysis/AnalysisReportView';
import { ExportMenu } from '@/components/resume/LayoutControls';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

export default function AnalysisPage() {
  const { id } = useParams();
  const [params, setParams] = useSearchParams();
  const resume = useResume(id);
  const jobs = useJobs();
  const history = useAnalyses(id, 10);
  const run = useRunAnalysis();
  const [jobId, setJobId] = useState(params.get('job') ?? '');
  const [report, setReport] = useState<AnalysisReport | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const autoRan = useRef(false);

  const latestId = selected ?? history.data?.[0]?.id ?? null;
  const stored = useQuery({
    queryKey: ['analysis', latestId],
    queryFn: () => api<{ analysis: AnalysisRecord }>(`/analysis/${latestId}`).then((r) => r.analysis),
    enabled: Boolean(latestId) && !report,
  });

  useEffect(() => {
    if (!jobId && resume.data?.jobId) setJobId(resume.data.jobId);
  }, [resume.data?.jobId, jobId]);

  const analyze = async () => {
    if (!id) return;
    try {
      const r = await run.mutateAsync({ versionId: id, jobId: jobId || undefined });
      setReport(r.report);
      setSelected(null);
      toast.success(`Analysis complete — ATS ${r.report.scores.ats}/100`);
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  useEffect(() => {
    if (params.get('run') && id && !autoRan.current && resume.data) {
      autoRan.current = true;
      params.delete('run');
      setParams(params, { replace: true });
      void analyze();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resume.data]);

  const shown = report ?? stored.data?.report ?? null;
  const v = resume.data;

  return (
    <div>
      <PageHeader
        eyebrow="ATS Analyzer"
        title={v ? v.name : <Skeleton className="h-8 w-64" />}
        description="A transparent, deterministic analysis of how an ATS and a recruiter will read this resume."
        actions={v && (<>
          <Button variant="outline" size="sm" asChild><Link to={`/resumes/${v.id}/edit`}><PencilLine /> Edit</Link></Button>
          <Button variant="outline" size="sm" asChild><Link to={`/optimize?resume=${v.id}${jobId ? `&job=${jobId}` : ''}`}><Wand2 /> Optimize</Link></Button>
          <ExportMenu versionId={v.id} />
        </>)}
      />

      <Card className="mb-6">
        <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
          <Target className="hidden size-4 text-muted-foreground sm:block" />
          <div className="flex-1 sm:max-w-sm">
            <Select value={jobId} onValueChange={setJobId} ariaLabel="Target job" placeholder="Compare against a saved job (optional)"
              options={[{ value: '', label: 'No job — baseline ATS check' }, ...(jobs.data ?? []).map((j) => ({ value: j.id, label: j.role || 'Untitled role', hint: j.company }))]} />
          </div>
          <Button variant="link" size="sm" asChild><Link to={`/match?resume=${id}`}>Paste a new job description</Link></Button>
          <Button className="sm:ml-auto" onClick={analyze} loading={run.isPending}><Play /> {shown ? 'Re-run analysis' : 'Run analysis'}</Button>
        </CardContent>
      </Card>

      {shown ? (
        <div className="grid gap-6 xl:grid-cols-[1fr_260px]">
          <AnalysisReportView report={shown} />
          <Card className="h-fit">
            <CardHeader><CardTitle className="flex items-center gap-2"><History className="size-4" /> History</CardTitle></CardHeader>
            <CardContent>
              <ul className="grid gap-1">
                {history.data?.map((a) => (
                  <li key={a.id}>
                    <button onClick={() => { setReport(null); setSelected(a.id); }} className={cn('flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted cursor-pointer', latestId === a.id && !report && 'bg-muted')}>
                      <span className={cn('w-7 font-semibold tabular-nums', toneText[scoreTone(a.atsScore)])}>{a.atsScore}</span>
                      <span className="min-w-0 flex-1"><span className="block truncate text-xs">{a.jobLabel ? `vs ${a.jobLabel}` : 'Baseline'}</span><span className="block text-[11px] text-muted-foreground">{timeAgo(a.createdAt)}</span></span>
                    </button>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        </div>
      ) : stored.isLoading || run.isPending || resume.isLoading ? (
        <div className="grid gap-4"><Skeleton className="h-40" /><Skeleton className="h-72" /></div>
      ) : (
        <EmptyState icon={Play} title="No analysis yet" description="Run an analysis to get your ATS score, a full breakdown and specific fixes. Select a job above for keyword and skills matching." action={<Button onClick={analyze} loading={run.isPending}><Play /> Run analysis</Button>} />
      )}
    </div>
  );
}
