import { motion } from 'framer-motion';
import { cn, scoreTone, toneLabel, toneText } from '@/lib/utils';

const STROKE: Record<string, string> = { good: 'var(--color-success)', ok: 'var(--color-primary)', warn: 'var(--color-warning)', bad: 'var(--color-danger)', none: 'var(--color-muted-foreground)' };

/** Hero number with a single-value ring. The label always names the score (never color alone). */
export function ScoreRing({ value, size = 132, label = 'ATS Readiness', sublabel, caption, className }: { value: number | null; size?: number; label?: string; sublabel?: string; caption?: string; className?: string }) {
  const tone = scoreTone(value);
  const r = size / 2 - 9;
  const c = 2 * Math.PI * r;
  const v = value ?? 0;
  return (
    <div className={cn('relative inline-flex flex-col items-center', className)} role="img" aria-label={`${label}: ${value ?? 'not analyzed'} out of 100`}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--color-muted)" strokeWidth={8} />
        <motion.circle
          cx={size / 2} cy={size / 2} r={r} fill="none" stroke={STROKE[tone]} strokeWidth={8} strokeLinecap="round"
          strokeDasharray={c} initial={{ strokeDashoffset: c }} animate={{ strokeDashoffset: c - (c * v) / 100 }} transition={{ duration: 0.9, ease: 'easeOut' }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center" style={{ height: size }}>
        <div className={cn('font-semibold tabular-nums tracking-tight', size >= 120 ? 'text-3xl' : 'text-xl')}>{value ?? '—'}<span className="text-sm font-normal text-muted-foreground">/100</span></div>
        <div className={cn('text-xs font-medium', toneText[tone])}>{caption ?? toneLabel[tone]}</div>
      </div>
      <div className="mt-2 text-sm font-medium">{label}</div>
      {sublabel && <div className="text-xs text-muted-foreground">{sublabel}</div>}
    </div>
  );
}
