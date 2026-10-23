import { useState } from 'react';
import { Link } from 'react-router-dom';
import { BrainCircuit, CheckCircle2, CircleDashed, Copy, FilePenLine, HelpCircle, Lightbulb, ListChecks, Microscope, ThumbsDown, ThumbsUp, Tag } from 'lucide-react';
import { toast } from 'sonner';
import type { EvidenceResult, ReviewAction, ReviewResult } from '@resumeforge/shared';
import { api, errorMessage } from '@/lib/api';
import { aiAvailable, useApp } from '@/lib/app';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { AIUnavailableNote } from './AIStatus';
import { ImpactChips } from '@/components/analysis/ImpactChips';
import { DiffViewer } from '@/components/analysis/DiffViewer';
import { TruthBadge } from '@/components/analysis/TruthBadge';

function List({ icon: Icon, title, items, tone }: { icon: typeof ThumbsUp; title: string; items: string[]; tone: string }) {
  if (!items.length) return null;
  return (
    <div>
      <div className={cn('mb-1.5 flex items-center gap-1.5 text-sm font-medium', tone)}><Icon className="size-4" /> {title}</div>
      <ul className="grid gap-1 text-sm">{items.map((x) => <li key={x} className="flex gap-2"><span className="text-muted-foreground">•</span><span>{x}</span></li>)}</ul>
    </div>
  );
}

/** One concrete line edit from the review, with its measured score effect. */
function ReviewActionCard({ a, versionId }: { a: ReviewAction; versionId: string }) {
  const copy = async () => {
    try { await navigator.clipboard.writeText(a.rewrite ?? ''); toast.success('Rewrite copied — paste it in the builder.'); } catch { toast.error('Could not copy.'); }
  };
  return (
    <li className="grid gap-2 rounded-lg border bg-background/50 p-3 text-sm">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-xs font-medium text-muted-foreground">{a.where}</span>
        {a.truthStatus && <TruthBadge status={a.truthStatus} reasons={a.truthReasons} />}
        <ImpactChips impact={a.impact} />
      </div>
      <div><span className="font-medium">{a.problem}</span> <span className="text-muted-foreground">{a.change}</span></div>
      {a.original && a.rewrite && <DiffViewer before={a.original} after={a.rewrite} />}
      <div className="flex flex-wrap gap-2">
        {a.rewrite && <Button size="xs" variant="outline" onClick={copy}><Copy /> Copy rewrite</Button>}
        <Button size="xs" variant="ghost" asChild><Link to={`/resumes/${versionId}/edit`}><FilePenLine /> Open in builder</Link></Button>
      </div>
    </li>
  );
}

/** Qualitative review written by the AI (never affects the score). */
export function AIReviewPanel({ versionId, jobId }: { versionId: string; jobId?: string | null }) {
  const { ai } = useApp();
  const [r, setR] = useState<ReviewResult | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try {
      const res = await api<ReviewResult>('/analyze/review', { body: { versionId, jobId: jobId || undefined } });
      setR(res);
      if (res.notice) toast.info(res.notice);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card>
      <CardHeader className="flex-row flex-wrap items-start justify-between gap-3">
        <div>
          <CardTitle className="flex items-center gap-2"><BrainCircuit className="size-4" /> {ai?.provider === 'cloud' ? `AI review · ${ai.online.providerLabel ?? 'Online AI'}` : 'Local AI review'}</CardTitle>
          <CardDescription>A recruiter-style read of your resume, grounded in the engine’s findings. Line edits are checked against your resume and measured before you see them. Advice only — the AI never sets your score.</CardDescription>
        </div>
        <Button size="sm" variant={r ? 'outline' : 'default'} onClick={run} loading={busy} disabled={!aiAvailable(ai)}>{r ? 'Review again' : 'Get AI review'}</Button>
      </CardHeader>
      <CardContent className="grid gap-4">
        <AIUnavailableNote feature="The AI review" />
        {busy && !r && <p className="text-sm text-muted-foreground">{ai?.provider === 'cloud' ? 'Your online AI is reading your resume…' : 'The local AI is reading your resume. This can take up to a minute on computers without a GPU.'}</p>}
        {r && (
          <>
            <div className="grid gap-4 md:grid-cols-2">
              <List icon={ThumbsUp} title="Strengths" items={r.strengths} tone="text-success" />
              <List icon={ThumbsDown} title="Weaknesses" items={r.weaknesses} tone="text-warning" />
            </div>
            {r.actions?.length > 0 && (
              <div>
                <div className="mb-1.5 flex items-center gap-1.5 text-sm font-medium text-primary"><ListChecks className="size-4" /> Line-by-line fixes, biggest gain first</div>
                <ol className="grid gap-2">{r.actions.map((a) => <ReviewActionCard key={a.id} a={a} versionId={versionId} />)}</ol>
              </div>
            )}
            <List icon={Lightbulb} title="Suggestions" items={r.suggestions} tone="text-primary" />
            {r.missingKeywords.length > 0 && (
              <div>
                <div className="mb-1.5 flex items-center gap-1.5 text-sm font-medium"><Tag className="size-4" /> Missing from your resume</div>
                <div className="flex flex-wrap gap-1.5">{r.missingKeywords.map((k) => <Badge key={k} variant="danger">{k}</Badge>)}</div>
              </div>
            )}
            <List icon={HelpCircle} title="Questions to answer so your resume can be improved truthfully" items={r.questionsForUser} tone="text-foreground" />
            <p className="text-xs text-muted-foreground">
              {r.disclaimer} Model: {r.aiModel}.{r.filtered ? ` ${r.filtered} suggestion${r.filtered === 1 ? ' was' : 's were'} removed because ${r.filtered === 1 ? 'it' : 'they'} introduced numbers not in your resume.` : ''}
            </p>
          </>
        )}
      </CardContent>
    </Card>
  );
}

const SEMANTIC: Record<EvidenceResult['items'][number]['semantic'], { label: string; variant: 'success' | 'primary' | 'muted' }> = {
  strong: { label: 'Strong evidence', variant: 'success' },
  supporting: { label: 'Supporting evidence', variant: 'primary' },
  none: { label: 'No evidence found', variant: 'muted' },
};

/** Semantic evidence matching: where in the resume each requirement is demonstrated. */
export function EvidencePanel({ versionId, jobId }: { versionId: string; jobId: string }) {
  const { ai } = useApp();
  const [r, setR] = useState<EvidenceResult | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try {
      const res = await api<EvidenceResult>('/analyze/evidence', { body: { versionId, jobId } });
      setR(res);
      if (res.notice) toast.info(res.notice);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card>
      <CardHeader className="flex-row flex-wrap items-start justify-between gap-3">
        <div>
          <CardTitle className="flex items-center gap-2"><Microscope className="size-4" /> Semantic evidence</CardTitle>
          <CardDescription>The local AI checks whether your experience demonstrates each requirement — even when the exact keyword is missing — and shows where.</CardDescription>
        </div>
        <Button size="sm" variant={r ? 'outline' : 'default'} onClick={run} loading={busy} disabled={!aiAvailable(ai)}>{r ? 'Check again' : 'Find evidence'}</Button>
      </CardHeader>
      <CardContent className="grid gap-3">
        <AIUnavailableNote feature="Semantic evidence matching" />
        {r && (
          <>
            <ul className="grid gap-2">
              {r.items.map((it) => {
                const m = SEMANTIC[it.semantic];
                return (
                  <li key={it.term} className="rounded-lg border p-3 text-sm">
                    <div className="flex flex-wrap items-center gap-2">
                      {it.semantic === 'none' ? <CircleDashed className="size-4 text-muted-foreground" /> : <CheckCircle2 className={cn('size-4', it.semantic === 'strong' ? 'text-success' : 'text-primary')} />}
                      <span className="font-medium">{it.term}</span>
                      <Badge variant="outline" className="capitalize">{it.importance === 'nice' ? 'Nice to have' : it.importance}</Badge>
                      <Badge variant={m.variant}>{m.label}</Badge>
                      <span className="ml-auto text-xs text-muted-foreground">Keyword match: {it.deterministic.matched ? it.deterministic.strength : 'missing'}</span>
                    </div>
                    {it.note && <p className="mt-1 text-muted-foreground">{it.note}</p>}
                    {it.evidence.length > 0 && (
                      <ul className="mt-2 grid gap-1">
                        {it.evidence.map((e, i) => <li key={i} className="rounded-md bg-muted px-2.5 py-1.5 text-xs"><span className="font-medium">{e.label}:</span> {e.text}</li>)}
                      </ul>
                    )}
                  </li>
                );
              })}
            </ul>
            <p className="text-xs text-muted-foreground">{r.disclaimer} Model: {r.aiModel}.</p>
          </>
        )}
      </CardContent>
    </Card>
  );
}
