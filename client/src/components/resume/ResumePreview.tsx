import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { buildRenderModel, headingText, type RenderEntry, type ResumeDocument } from '@resumeforge/shared';
import { cn } from '@/lib/utils';

const PAPER = { A4: { w: 794, h: 1123 }, LETTER: { w: 816, h: 1056 } } as const;
const PX_PER_PT = 96 / 72; // margins come from the render model in points, like the PDF exporter

function Entry({ e, base, lineGap }: { e: RenderEntry; base: number; lineGap: number }) {
  return (
    <div style={{ marginBottom: 6 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'baseline' }}>
        <div style={{ fontSize: `${base + 0.5}pt` }}>
          <strong>{e.heading}</strong>
          {e.sub && <span> | {e.sub}</span>}
        </div>
        {e.right && <div style={{ fontSize: `${base}pt`, color: '#444', whiteSpace: 'nowrap' }}>{e.right}</div>}
      </div>
      {(e.line2 || e.right2) && (
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'baseline', fontStyle: 'italic', color: '#444', fontSize: `${base - 0.5}pt` }}>
          <div>{e.line2}</div>
          {e.right2 && <div style={{ whiteSpace: 'nowrap' }}>{e.right2}</div>}
        </div>
      )}
      {e.meta && <div style={{ fontStyle: 'italic', color: '#444', fontSize: `${base - 0.5}pt` }}>{e.meta}</div>}
      {e.description && <div style={{ marginTop: 1 }}>{e.description}</div>}
      {e.bullets.length > 0 && (
        <ul style={{ marginTop: 2 }}>
          {e.bullets.map((b, i) => (
            <li key={i} style={{ display: 'flex', gap: 6, marginBottom: lineGap }}>
              <span aria-hidden>•</span>
              <span>{b}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Live, single-column ATS-safe preview rendered from the same model as the PDF/DOCX exporters. */
export function ResumePreview({ doc, className, fit = true, showPageBreaks = true }: { doc: ResumeDocument; className?: string; fit?: boolean; showPageBreaks?: boolean }) {
  const model = useMemo(() => buildRenderModel(doc), [doc]);
  const t = model.template;
  const paper = PAPER[model.paper];
  const outer = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const [height, setHeight] = useState<number>(paper.h);

  useLayoutEffect(() => {
    const ro = new ResizeObserver(() => {
      if (outer.current && fit) setScale(Math.min(1, outer.current.clientWidth / paper.w));
      if (inner.current) setHeight(Math.max(paper.h, inner.current.scrollHeight));
    });
    if (outer.current) ro.observe(outer.current);
    if (inner.current) ro.observe(inner.current);
    return () => ro.disconnect();
  }, [fit, paper.w, paper.h]);

  const pages = Math.max(1, Math.ceil((height - 2) / paper.h));
  const empty = !model.name && model.sections.length === 0;

  return (
    <div ref={outer} className={cn('w-full', className)}>
      <div style={{ height: pages * paper.h * scale, width: paper.w * scale }} className="relative mx-auto">
        <div
          ref={inner}
          className="resume-paper resume-print absolute left-0 top-0 origin-top-left rounded-sm shadow-[0_1px_3px_rgba(0,0,0,0.12),0_8px_30px_rgba(0,0,0,0.08)]"
          style={{
            width: paper.w,
            minHeight: pages * paper.h,
            transform: `scale(${scale})`,
            padding: `${Math.max(30, model.margin - 8) * PX_PER_PT}px ${model.margin * PX_PER_PT}px`,
            fontFamily: t.cssFont,
            fontSize: `${t.baseSize}pt`,
            lineHeight: 1.32,
          }}
          aria-label="Resume preview"
        >
          {empty && <div style={{ color: '#999', textAlign: 'center', marginTop: 200, fontFamily: 'Inter, sans-serif', fontSize: 14 }}>Start filling in your details — the preview updates as you type.</div>}
          {model.name && <div style={{ fontSize: `${t.nameSize}pt`, fontWeight: 700, textAlign: t.nameAlign, lineHeight: 1.15 }}>{model.name}</div>}
          {model.headline && <div style={{ fontSize: `${t.baseSize + 1.5}pt`, color: '#444', textAlign: t.nameAlign, marginTop: 2 }}>{model.headline}</div>}
          {model.contact.length > 0 && <div style={{ fontSize: `${t.baseSize - 0.5}pt`, color: '#444', textAlign: t.nameAlign, marginTop: 4 }}>{model.contact.join('  |  ')}</div>}
          {model.sections.map((s) => (
            <section key={s.id} style={{ marginTop: t.sectionGap * 1.33 }}>
              {s.title && <h2 style={{ fontSize: `${t.headingSize}pt`, fontWeight: 700, color: t.accent, letterSpacing: t.headingCase === 'upper' ? '0.06em' : 0, borderBottom: t.headingRule ? '0.8px solid #9a9a9a' : 'none', paddingBottom: t.headingRule ? 2 : 0, marginBottom: 5 }}>
                {headingText(s.title, t)}
              </h2>}
              {s.items.map((it, i) => {
                if (it.kind === 'text') return <p key={i}>{it.text}</p>;
                if (it.kind === 'kv') return <p key={i} style={{ marginBottom: 2 }}><strong>{it.label}:</strong> {it.value}</p>;
                if (it.kind === 'bullets') return <ul key={i}>{it.items.map((b, j) => <li key={j} style={{ display: 'flex', gap: 6, marginBottom: t.lineGap }}><span aria-hidden>•</span><span>{b}</span></li>)}</ul>;
                return <Entry key={i} e={it} base={t.baseSize} lineGap={t.lineGap} />;
              })}
            </section>
          ))}
          {showPageBreaks && Array.from({ length: pages - 1 }, (_, i) => (
            <div key={i} aria-hidden className="pointer-events-none absolute left-0 right-0 border-t border-dashed border-rose-300" style={{ top: (i + 1) * paper.h }}>
              <span className="absolute right-2 -top-4 bg-white px-1 font-sans text-[10px] text-rose-400">Page {i + 2}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
