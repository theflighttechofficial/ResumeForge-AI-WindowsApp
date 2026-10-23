import { useEffect, useState } from 'react';
import { Info, Sparkles, Wand2 } from 'lucide-react';
import { toast } from 'sonner';
import type { BulletImprovement, SummaryVariants } from '@resumeforge/shared';
import { api, errorMessage } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/misc';
import { TruthBadge } from '@/components/analysis/TruthBadge';
import { DiffViewer } from '@/components/analysis/DiffViewer';
import { LearnMoreButton } from '@/components/learn/LearnMore';

function AiNotice({ aiUsed, notice, model }: { aiUsed: boolean; notice?: string | null; model?: string | null }) {
  if (aiUsed && !notice) return model ? <p className="text-xs text-muted-foreground">Suggestions by the local AI ({model}), verified against your resume.</p> : null;
  return (
    <div className="flex gap-2 rounded-lg bg-muted/70 p-3 text-xs text-muted-foreground">
      <Info className="mt-0.5 size-3.5 shrink-0" />
      {notice ?? 'Local AI unavailable. Please start Ollama or check your local model installation.'}{!aiUsed ? ' Suggestions are limited to safe rule-based restructuring of your own words.' : ''}
    </div>
  );
}

export function BulletImproveDialog({ open, onOpenChange, bullet, versionId, itemId, jobId, beforeRequest, onApply }: {
  open: boolean; onOpenChange: (o: boolean) => void; bullet: string; versionId: string; itemId?: string; jobId?: string | null;
  beforeRequest?: () => Promise<void>; onApply: (text: string) => void;
}) {
  const [data, setData] = useState<BulletImprovement | null>(null);
  const [loading, setLoading] = useState(false);
  const [confirmed, setConfirmed] = useState<Record<number, boolean>>({});

  const run = async () => {
    setLoading(true);
    setData(null);
    setConfirmed({});
    try {
      await beforeRequest?.();
      setData(await api<BulletImprovement>('/improve/bullet', { body: { bullet, versionId, itemId, jobId: jobId ?? undefined } }));
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open) void run();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent wide title="Improve bullet" description="Action + Task + Technology + Impact — using only facts already in your resume.">
        <div className="rounded-lg border bg-muted/40 p-3 text-sm"><span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Current</span><p className="mt-1">{bullet}</p></div>
        {loading && <div className="grid gap-2"><Skeleton className="h-16" /><Skeleton className="h-16" /></div>}
        {data && (
          <div className="grid gap-3">
            {data.analysis.issues.length > 0 && (
              <div>
                <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Why improve this?</div>
                <ul className="grid gap-0.5 text-sm">{data.analysis.issues.map((i) => <li key={i}>• {i}</li>)}</ul>
              </div>
            )}
            <AiNotice aiUsed={data.aiUsed} notice={data.notice} model={data.aiModel} />
            <div><LearnMoreButton kind="bullet" context={{ bullet }} label="Learn how to strengthen it" /></div>
            {data.suggestions.length === 0 && <p className="text-sm text-muted-foreground">No safe rewrite available for this bullet. Try leading with a strong verb that describes what you actually did.</p>}
            {data.suggestions.map((s, i) => (
              <div key={i} className="grid gap-2 rounded-xl border p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-muted-foreground">Option {i + 1}</span>
                  <TruthBadge status={s.truthStatus} reasons={s.truthReasons} />
                </div>
                <DiffViewer before={bullet} after={s.text} mode="inline" />
                {s.rationale && <p className="text-xs text-muted-foreground">{s.rationale}</p>}
                {s.truthStatus === 'UNSUPPORTED' ? (
                  <p className="text-xs text-danger">Blocked: {s.truthReasons[0]}</p>
                ) : (
                  <div className="flex flex-wrap items-center gap-3">
                    {s.truthStatus === 'INFERRED' && (
                      <label className="flex items-center gap-2 text-xs">
                        <input type="checkbox" checked={Boolean(confirmed[i])} onChange={(e) => setConfirmed({ ...confirmed, [i]: e.target.checked })} />
                        I confirm this is accurate
                      </label>
                    )}
                    <Button size="sm" disabled={s.truthStatus === 'INFERRED' && !confirmed[i]} onClick={() => { onApply(s.text); onOpenChange(false); toast.success('Bullet updated'); }}>Use this</Button>
                  </div>
                )}
              </div>
            ))}
            {data.needsMetric && (
              <div className="rounded-lg border border-warning/30 bg-warning/5 p-3 text-sm">
                <div className="font-medium">Impact opportunity</div>
                <p className="mt-1 text-muted-foreground">This bullet describes what you did but not the result. Consider adding a measurable result here if you have one — performance gains, users affected, dataset size, time saved, accuracy, cost reduction or scale. Never estimate numbers you can’t back up.</p>
              </div>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

export function SummaryGeneratorDialog({ versionId, jobId, beforeRequest, onApply, current }: { versionId: string; jobId?: string | null; beforeRequest?: () => Promise<void>; onApply: (text: string) => void; current: string }) {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<SummaryVariants | null>(null);
  const [loading, setLoading] = useState(false);
  const run = async () => {
    setLoading(true);
    setData(null);
    try {
      await beforeRequest?.();
      setData(await api<SummaryVariants>('/generate/summary', { body: { versionId, jobId: jobId ?? undefined } }));
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setLoading(false);
    }
  };
  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (o) void run(); }}>
      <Button type="button" size="xs" variant="secondary" onClick={() => setOpen(true)}><Sparkles /> Generate summary</Button>
      <DialogContent wide title="Professional summary" description="Generated only from information already in your resume.">
        <div className="rounded-lg border bg-muted/40 p-3 text-sm"><span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Current</span><p className="mt-1">{current || <span className="text-muted-foreground">No summary yet.</span>}</p></div>
        {loading && <div className="grid gap-2"><Skeleton className="h-20" /><Skeleton className="h-20" /><Skeleton className="h-20" /></div>}
        {data && <AiNotice aiUsed={data.aiUsed} notice={data.notice} model={data.aiModel} />}
        {data?.variants.map((v) => (
          <div key={v.label} className="grid gap-2 rounded-xl border p-3">
            <div className="flex items-center justify-between gap-2"><Badge variant="primary">{v.label}</Badge><TruthBadge status={v.truthStatus} reasons={v.truthReasons} /></div>
            <p className="text-sm">{v.text}</p>
            {v.truthStatus === 'UNSUPPORTED' ? <p className="text-xs text-danger">Blocked: {v.truthReasons[0]}</p> : (
              <div><Button size="sm" variant={v.truthStatus === 'SUPPORTED' ? 'default' : 'secondary'} onClick={() => { onApply(v.text); setOpen(false); toast.success('Summary updated'); }}><Wand2 /> Use this version</Button></div>
            )}
          </div>
        ))}
      </DialogContent>
    </Dialog>
  );
}
