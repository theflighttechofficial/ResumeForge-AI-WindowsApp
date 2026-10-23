import { useState } from 'react';
import * as Popover from '@radix-ui/react-popover';
import { Check, MapPin, X } from 'lucide-react';
import { KEYWORD_CATEGORY_LABELS, type Evidence, type KeywordCategory, type KeywordMatch } from '@resumeforge/shared';
import { cn } from '@/lib/utils';

const IMPORTANCE = { critical: 'Critical', important: 'Important', nice: 'Nice to have' } as const;

export function EvidenceList({ evidence }: { evidence: Evidence[] }) {
  if (!evidence.length) return <p className="text-sm text-muted-foreground">Not found anywhere in your resume.</p>;
  return (
    <ul className="grid gap-2">
      {evidence.map((e) => (
        <li key={e.label + e.snippet} className="text-sm">
          <div className="flex items-center gap-1.5 font-medium"><MapPin className="size-3.5 text-muted-foreground" />{e.label}</div>
          <p className="ml-5 mt-0.5 text-xs text-muted-foreground">“{e.snippet}”</p>
        </li>
      ))}
    </ul>
  );
}

export function KeywordChip({ k }: { k: KeywordMatch }) {
  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <button
          className={cn(
            'inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs font-medium transition-colors cursor-pointer',
            k.matched ? 'border-success/30 bg-success/8 text-foreground hover:bg-success/15' : 'border-dashed border-warning/50 bg-warning/5 text-foreground hover:bg-warning/10',
          )}
          aria-label={`${k.term}: ${k.matched ? 'found in your resume' : 'missing from your resume'}, ${IMPORTANCE[k.importance]}`}
        >
          {k.matched ? <Check className="size-3 text-success" /> : <X className="size-3 text-warning" />}
          {k.term}
          {k.importance === 'critical' && <span className="ml-0.5 size-1.5 rounded-full bg-danger" aria-hidden />}
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content sideOffset={6} className="z-50 w-80 rounded-xl border bg-popover p-4 text-popover-foreground shadow-lg">
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="font-semibold">{k.term}</span>
            <span className="text-xs text-muted-foreground">{IMPORTANCE[k.importance]} · {k.frequency}× in JD</span>
          </div>
          {k.matched ? (
            <><div className="mb-1.5 text-xs font-medium uppercase tracking-wide text-muted-foreground">Found in</div><EvidenceList evidence={k.evidence} /></>
          ) : (
            <p className="text-sm text-muted-foreground">
              {k.required ? 'Listed as a requirement' : k.preferred ? 'Listed as a preferred skill' : 'Appears in the job description'} but not in your resume.{' '}
              <span className="text-foreground">Add it only if you have relevant experience.</span>
            </p>
          )}
          <Popover.Arrow className="fill-popover" />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

export function KeywordPanel({ keywords }: { keywords: KeywordMatch[] }) {
  const [filter, setFilter] = useState<'all' | 'matched' | 'missing'>('all');
  const groups = new Map<KeywordCategory, KeywordMatch[]>();
  for (const k of keywords) {
    if (filter === 'matched' && !k.matched) continue;
    if (filter === 'missing' && k.matched) continue;
    groups.set(k.category, [...(groups.get(k.category) ?? []), k]);
  }
  const matched = keywords.filter((k) => k.matched).length;
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="text-sm"><span className="font-semibold text-success">Matched: {matched}</span><span className="mx-2 text-muted-foreground">·</span><span className="font-semibold text-warning">Missing: {keywords.length - matched}</span></div>
        <div className="ml-auto flex gap-1 rounded-lg bg-muted p-1 text-xs">
          {(['all', 'matched', 'missing'] as const).map((f) => (
            <button key={f} onClick={() => setFilter(f)} className={cn('rounded-md px-2.5 py-1 capitalize cursor-pointer', filter === f ? 'bg-background font-medium shadow-sm' : 'text-muted-foreground')}>{f}</button>
          ))}
        </div>
      </div>
      {[...groups.entries()].map(([cat, ks]) => (
        <div key={cat}>
          <div className="mb-1.5 text-xs font-medium text-muted-foreground">{KEYWORD_CATEGORY_LABELS[cat]}</div>
          <div className="flex flex-wrap gap-1.5">{ks.map((k) => <KeywordChip key={k.term} k={k} />)}</div>
        </div>
      ))}
      {groups.size === 0 && <p className="text-sm text-muted-foreground">No keywords in this view.</p>}
      <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><span className="size-1.5 rounded-full bg-danger" /> Critical keyword · click any keyword to see where it appears.</p>
    </div>
  );
}
