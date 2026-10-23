import { BarChart3, Briefcase, CheckCheck, KeyRound, ScanSearch } from 'lucide-react';
import { useAnalytics } from '@/lib/queries';
import { cn, scoreTone, toneText } from '@/lib/utils';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { EmptyState, Skeleton } from '@/components/ui/misc';
import { ScoreHistoryChart } from '@/components/analysis/ScoreHistoryChart';

function Stat({ icon: Icon, label, value, suffix, tone }: { icon: typeof BarChart3; label: string; value: number | null; suffix?: string; tone?: boolean }) {
  return (
    <Card>
      <CardContent className="p-5">
        <div className="flex items-center gap-2 text-sm text-muted-foreground"><Icon className="size-4" />{label}</div>
        <div className={cn('mt-2 text-3xl font-semibold tabular-nums tracking-tight', tone && toneText[scoreTone(value)])}>{value ?? '—'}{value !== null && suffix}</div>
      </CardContent>
    </Card>
  );
}

export default function Analytics() {
  const a = useAnalytics();
  if (a.isLoading) return <div className="grid gap-4"><Skeleton className="h-28" /><Skeleton className="h-64" /></div>;
  const d = a.data;
  if (!d || d.analysesRun === 0) return (<><PageHeader title="Resume performance" /><EmptyState icon={BarChart3} title="No data yet" description="Run analyses on your resumes to track scores and improvement over time." /></>);
  const hist = d.scoreHistory;
  const trail = hist.slice(-6).map((h) => h.ats);
  const pipeline = (['saved', 'applied', 'interview', 'offer', 'rejected'] as const).map((s) => ({ s, n: d.statusCounts[s] ?? 0 }));
  const maxN = Math.max(1, ...pipeline.map((p) => p.n));
  return (
    <div>
      <PageHeader title="Resume performance" description="Track how your resumes improve as you analyze and optimize them." />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat icon={ScanSearch} label="Average ATS score" value={d.averageAts} tone />
        <Stat icon={Briefcase} label="Jobs analyzed" value={d.jobsAnalyzed} />
        <Stat icon={KeyRound} label="Average job match" value={d.averageMatch} suffix="%" tone />
        <Stat icon={CheckCheck} label="Optimizations applied" value={d.suggestionsFixed} />
      </div>
      <div className="mt-4 grid gap-4 lg:grid-cols-[1.6fr_1fr]">
        <Card>
          <CardHeader>
            <CardTitle>ATS score over time</CardTitle>
            <CardDescription>{trail.length > 1 ? `Recent: ${trail.join(' → ')}` : 'Across all resume versions'}</CardDescription>
          </CardHeader>
          <CardContent><ScoreHistoryChart points={hist} /></CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Application pipeline</CardTitle><CardDescription>From your job workspace.</CardDescription></CardHeader>
          <CardContent className="grid gap-3">
            {pipeline.map((p) => (
              <div key={p.s} className="grid grid-cols-[80px_1fr_28px] items-center gap-3 text-sm" title={`${p.n} ${p.s}`}>
                <span className="capitalize">{p.s}</span>
                <div className="h-2 rounded-full bg-muted"><div className="h-full rounded-full bg-chart" style={{ width: `${(p.n / maxN) * 100}%` }} /></div>
                <span className="text-right tabular-nums">{p.n}</span>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>
      <Card className="mt-4">
        <CardHeader><CardTitle>Recent analyses</CardTitle></CardHeader>
        <CardContent className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="border-b text-left text-xs text-muted-foreground"><th className="py-2 font-medium">Date</th><th className="font-medium">Resume</th><th className="text-right font-medium">ATS</th><th className="text-right font-medium">Overall</th></tr></thead>
            <tbody>
              {[...hist].reverse().slice(0, 12).map((h, i) => (
                <tr key={i} className="border-b last:border-0"><td className="py-2 text-muted-foreground">{new Date(h.date).toLocaleString()}</td><td>{h.versionName}</td><td className={cn('text-right font-semibold tabular-nums', toneText[scoreTone(h.ats)])}>{h.ats}</td><td className="text-right tabular-nums">{h.overall}</td></tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>
    </div>
  );
}
