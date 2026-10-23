import { useMemo, useState } from 'react';

/** Single-series line (ATS score over time). Crosshair + tooltip on hover; no legend needed. */
export function ScoreHistoryChart({ points, height = 200 }: { points: Array<{ date: string; ats: number; versionName: string }>; height?: number }) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 640;
  const pad = { l: 34, r: 12, t: 12, b: 26 };
  const data = useMemo(() => points.slice(-30), [points]);
  if (data.length < 2) return <p className="py-10 text-center text-sm text-muted-foreground">Run at least two analyses to see your score trend.</p>;
  const x = (i: number) => pad.l + (i * (W - pad.l - pad.r)) / (data.length - 1);
  const y = (v: number) => pad.t + ((100 - v) * (height - pad.t - pad.b)) / 100;
  const path = data.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.ats).toFixed(1)}`).join(' ');
  const h = hover !== null ? data[hover] : null;
  return (
    <div className="relative">
      <svg viewBox={`0 0 ${W} ${height}`} className="w-full" role="img" aria-label={`ATS score trend: ${data.map((d) => d.ats).join(', ')}`}
        onMouseLeave={() => setHover(null)}
        onMouseMove={(e) => {
          const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
          const px = ((e.clientX - r.left) / r.width) * W;
          const i = Math.round(((px - pad.l) / (W - pad.l - pad.r)) * (data.length - 1));
          setHover(Math.max(0, Math.min(data.length - 1, i)));
        }}>
        {[0, 25, 50, 75, 100].map((g) => (
          <g key={g}>
            <line x1={pad.l} x2={W - pad.r} y1={y(g)} y2={y(g)} stroke="var(--color-border)" strokeWidth={1} />
            <text x={pad.l - 8} y={y(g) + 4} textAnchor="end" fontSize={10} fill="var(--color-muted-foreground)">{g}</text>
          </g>
        ))}
        <path d={`${path} L${x(data.length - 1)},${y(0)} L${x(0)},${y(0)} Z`} fill="var(--color-chart)" opacity={0.08} />
        <path d={path} fill="none" stroke="var(--color-chart)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
        {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={pad.t} y2={height - pad.b} stroke="var(--color-muted-foreground)" strokeDasharray="3 3" />}
        {data.map((p, i) => (i === data.length - 1 || i === hover) && (
          <circle key={i} cx={x(i)} cy={y(p.ats)} r={4.5} fill="var(--color-chart)" stroke="var(--color-card)" strokeWidth={2} />
        ))}
        <text x={x(data.length - 1)} y={y(data[data.length - 1].ats) - 10} textAnchor="end" fontSize={11} fontWeight={600} fill="var(--color-foreground)">{data[data.length - 1].ats}</text>
        <text x={pad.l} y={height - 6} fontSize={10} fill="var(--color-muted-foreground)">{new Date(data[0].date).toLocaleDateString()}</text>
        <text x={W - pad.r} y={height - 6} textAnchor="end" fontSize={10} fill="var(--color-muted-foreground)">{new Date(data[data.length - 1].date).toLocaleDateString()}</text>
      </svg>
      {h && (
        <div className="pointer-events-none absolute top-0 rounded-md border bg-popover px-2.5 py-1.5 text-xs shadow-md" style={{ left: `${(x(hover!) / W) * 100}%`, transform: 'translateX(-50%)' }}>
          <div className="font-semibold">ATS {h.ats}</div>
          <div className="text-muted-foreground">{h.versionName} · {new Date(h.date).toLocaleDateString()}</div>
        </div>
      )}
    </div>
  );
}
