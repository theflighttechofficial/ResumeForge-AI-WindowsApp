import { CheckCircle2, Info, TriangleAlert, XCircle } from 'lucide-react';
import type { FormattingCheck } from '@resumeforge/shared';
import { Tooltip } from '@/components/ui/misc';

const ICON = { pass: { i: CheckCircle2, c: 'text-success', l: 'Pass' }, warn: { i: TriangleAlert, c: 'text-warning', l: 'Warning' }, fail: { i: XCircle, c: 'text-danger', l: 'Problem' }, info: { i: Info, c: 'text-muted-foreground', l: 'Info' } };

export function FormattingChecklist({ checks }: { checks: FormattingCheck[] }) {
  const order = { fail: 0, warn: 1, info: 2, pass: 3 } as const;
  return (
    <ul className="grid gap-1.5">
      {[...checks].sort((a, b) => order[a.status] - order[b.status]).map((c) => {
        const m = ICON[c.status];
        return (
          <li key={c.id} className="flex items-start gap-2.5 rounded-lg px-2 py-1.5 hover:bg-muted/50">
            <m.i className={`mt-0.5 size-4 shrink-0 ${m.c}`} aria-label={m.l} />
            <div className="min-w-0 text-sm">
              <span className="font-medium">{c.label}</span> <span className="text-muted-foreground">— {c.message}</span>
              {c.why && c.status !== 'pass' && (
                <Tooltip content={c.why}><span tabIndex={0} className="ml-1 cursor-help text-xs text-primary underline decoration-dotted">why?</span></Tooltip>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
