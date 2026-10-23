import { useState } from 'react';
import { ArrowDown, ArrowUp, Plus, Trash2, Wand2 } from 'lucide-react';
import { extractMetrics, findWeakPhrase, STRONG_VERBS } from '@resumeforge/shared';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Tooltip } from '@/components/ui/misc';
import { AutoTextarea } from './fields';
import { BulletImproveDialog } from './AssistDialogs';

/** Instant, local (no network) bullet check — AI is only called when the user clicks Improve. */
export function quickBulletCheck(text: string): { tone: 'good' | 'warn' | 'bad' | 'none'; tips: string[] } {
  const t = text.trim();
  if (!t) return { tone: 'none', tips: [] };
  const tips: string[] = [];
  const weak = findWeakPhrase(t);
  const first = t.split(/\s+/)[0]?.toLowerCase().replace(/[^a-z]/g, '') ?? '';
  if (weak) tips.push(`Weak opening: “${weak}”`);
  else if (!STRONG_VERBS.has(first)) tips.push('Start with an action verb');
  if (!extractMetrics(t).length) tips.push('No measurable result');
  if (t.split(/\s+/).length < 6) tips.push('Very short');
  return { tone: weak ? 'bad' : tips.length >= 2 ? 'warn' : tips.length === 1 ? 'warn' : 'good', tips };
}

const DOT = { good: 'bg-success', warn: 'bg-warning', bad: 'bg-danger', none: 'bg-muted-foreground/30' };

export function BulletListEditor({ bullets, onChange, versionId, itemId, jobId, flush, placeholder = 'Developed …' }: {
  bullets: string[]; onChange: (b: string[]) => void; versionId: string; itemId: string; jobId?: string | null; flush: () => Promise<void>; placeholder?: string;
}) {
  const [improving, setImproving] = useState<number | null>(null);
  const set = (i: number, v: string) => onChange(bullets.map((b, j) => (j === i ? v : b)));
  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= bullets.length) return;
    const next = [...bullets];
    [next[i], next[j]] = [next[j], next[i]];
    onChange(next);
  };
  return (
    <div className="grid gap-1.5">
      {bullets.map((b, i) => {
        const q = quickBulletCheck(b);
        return (
          <div key={i} className="group flex items-start gap-1.5">
            <Tooltip content={q.tips.length ? q.tips.join(' · ') : q.tone === 'good' ? 'Strong bullet' : 'Empty'}>
              <span tabIndex={0} className={cn('mt-3 size-2 shrink-0 rounded-full', DOT[q.tone])} aria-label={q.tips.join(', ') || 'Bullet looks good'} />
            </Tooltip>
            <AutoTextarea value={b} onChange={(v) => set(i, v.replace(/\n/g, ' '))} placeholder={placeholder} aria-label={`Bullet ${i + 1}`}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); onChange([...bullets.slice(0, i + 1), '', ...bullets.slice(i + 1)]); } }} />
            <div className="flex shrink-0 items-center opacity-70 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100">
              <Tooltip content="Improve with AI (truth-checked)"><Button type="button" variant="ghost" size="icon-sm" disabled={!b.trim()} onClick={() => setImproving(i)} aria-label="Improve bullet"><Wand2 className="text-primary" /></Button></Tooltip>
              <div className="hidden flex-col sm:flex">
                <button type="button" className="rounded p-0.5 text-muted-foreground hover:bg-muted disabled:opacity-30 cursor-pointer" onClick={() => move(i, -1)} disabled={i === 0} aria-label="Move up"><ArrowUp className="size-3" /></button>
                <button type="button" className="rounded p-0.5 text-muted-foreground hover:bg-muted disabled:opacity-30 cursor-pointer" onClick={() => move(i, 1)} disabled={i === bullets.length - 1} aria-label="Move down"><ArrowDown className="size-3" /></button>
              </div>
              <Button type="button" variant="ghost" size="icon-sm" onClick={() => onChange(bullets.filter((_, j) => j !== i))} aria-label="Delete bullet"><Trash2 className="text-muted-foreground" /></Button>
            </div>
          </div>
        );
      })}
      <div><Button type="button" variant="ghost" size="xs" onClick={() => onChange([...bullets, ''])}><Plus /> Add bullet</Button></div>
      {improving !== null && bullets[improving] !== undefined && (
        <BulletImproveDialog
          open
          onOpenChange={(o) => !o && setImproving(null)}
          bullet={bullets[improving]}
          versionId={versionId}
          itemId={itemId}
          jobId={jobId}
          beforeRequest={flush}
          onApply={(t) => set(improving, t)}
        />
      )}
    </div>
  );
}
