import { BadgeCheck, FlaskConical, TrendingUp } from 'lucide-react';
import type { SuggestionImpact } from '@resumeforge/shared';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Tooltip } from '@/components/ui/misc';

const fmt = (n: number) => `${n > 0 ? '+' : ''}${Number.isInteger(n) ? n : n.toFixed(1)}`;

/**
 * Measured effect of one recommendation: the change was applied to a copy of the resume
 * and the copy was scored again with the same engine. "Potential" = only if you really
 * have that skill (the app never adds it for you).
 */
export function ImpactChips({ impact, className }: { impact?: SuggestionImpact; className?: string }) {
  if (!impact) return null;
  const items: Array<[string, number]> = [['ATS', impact.ats], ['Overall', impact.overall]];
  if (impact.match !== null && impact.match !== 0) items.push(['Match', impact.match]);
  const shown = items.filter(([, v]) => Math.abs(v) >= 0.1);
  if (!shown.length && !impact.unlocksReady) return null;
  const potential = impact.kind === 'potential';
  return (
    <span className={cn('inline-flex flex-wrap items-center gap-1', className)}>
      {impact.unlocksReady && <Badge variant="success"><BadgeCheck /> Unlocks ATS Ready</Badge>}
      {shown.map(([k, v]) => (
        <Tooltip key={k} content={potential ? `If you really have this skill, adding it would change ${k} by ${fmt(v)}.` : `Measured: applying this change moves ${k} by ${fmt(v)} points.`}>
          <span className={cn('inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[11px] font-semibold tabular-nums', v > 0 ? (potential ? 'bg-info/10 text-info' : 'bg-success/12 text-success') : 'bg-danger/10 text-danger')}>
            {potential ? <FlaskConical className="size-3" /> : <TrendingUp className="size-3" />}{fmt(v)} {k}
          </span>
        </Tooltip>
      ))}
    </span>
  );
}
