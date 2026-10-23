import { useMemo } from 'react';
import { cn } from '@/lib/utils';

type Op = { t: 'same' | 'add' | 'del'; w: string };

/** Word-level LCS diff — small inputs (bullets/summaries) only. */
export function diffWords(a: string, b: string): Op[] {
  const A = a.split(/(\s+)/).filter(Boolean);
  const B = b.split(/(\s+)/).filter(Boolean);
  const n = A.length, m = B.length;
  const dp = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = A[i] === B[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const out: Op[] = [];
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (A[i] === B[j]) { out.push({ t: 'same', w: A[i] }); i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) out.push({ t: 'del', w: A[i++] });
    else out.push({ t: 'add', w: B[j++] });
  }
  while (i < n) out.push({ t: 'del', w: A[i++] });
  while (j < m) out.push({ t: 'add', w: B[j++] });
  return out;
}

export function DiffViewer({ before, after, className, mode = 'split' }: { before: string; after: string; className?: string; mode?: 'split' | 'inline' }) {
  const ops = useMemo(() => diffWords(before, after), [before, after]);
  if (mode === 'inline') {
    return (
      <p className={cn('text-sm leading-relaxed', className)}>
        {ops.map((o, k) => <span key={k} className={o.t === 'add' ? 'rounded-sm bg-success/15 text-success' : o.t === 'del' ? 'rounded-sm bg-danger/10 text-danger line-through' : ''}>{o.w}</span>)}
      </p>
    );
  }
  return (
    <div className={cn('grid gap-2 md:grid-cols-2', className)}>
      <div className="rounded-lg border bg-danger/[0.03] p-3">
        <div className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Before</div>
        <p className="text-sm leading-relaxed">{ops.filter((o) => o.t !== 'add').map((o, k) => <span key={k} className={o.t === 'del' ? 'rounded-sm bg-danger/12 text-danger line-through decoration-danger/50' : ''}>{o.w}</span>)}</p>
      </div>
      <div className="rounded-lg border bg-success/[0.03] p-3">
        <div className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">After</div>
        <p className="text-sm leading-relaxed">{ops.filter((o) => o.t !== 'del').map((o, k) => <span key={k} className={o.t === 'add' ? 'rounded-sm bg-success/15 text-success' : ''}>{o.w}</span>)}</p>
      </div>
    </div>
  );
}
