import { MARGIN_PT, SECTION_LABELS, visibleSections, type Experience, type Hackathon, type Project, type ResumeDocument, type SectionKey } from './schema/resume';
import { TEMPLATES, contactLine, formatDateRange, withFont, type TemplateSpec } from './templates';

/**
 * Template-independent render model. The live HTML preview, the PDF exporter and the
 * DOCX exporter all render from this, so content and reading order are identical
 * across preview and exports.
 */
export interface RenderEntry {
  kind: 'entry';
  heading: string;
  sub: string;
  right: string;
  meta: string;
  description: string;
  bullets: string[];
}
export interface RenderKV { kind: 'kv'; label: string; value: string }
export interface RenderText { kind: 'text'; text: string }
export interface RenderBullets { kind: 'bullets'; items: string[] }
export type RenderItem = RenderEntry | RenderKV | RenderText | RenderBullets;

export interface RenderSection {
  key: SectionKey;
  title: string;
  items: RenderItem[];
}

export interface RenderModel {
  template: TemplateSpec;
  paper: 'A4' | 'LETTER';
  /** page margin in points */
  margin: number;
  name: string;
  headline: string;
  contact: string[];
  sections: RenderSection[];
}

const clean = (s: string) => s.replace(/\s+/g, ' ').trim();
const entry = (e: Partial<RenderEntry>): RenderEntry => ({ kind: 'entry', heading: '', sub: '', right: '', meta: '', description: '', bullets: [], ...e });

export function headingText(title: string, spec: TemplateSpec): string {
  return spec.headingCase === 'upper' ? title.toUpperCase() : title;
}

export function buildRenderModel(doc: ResumeDocument): RenderModel {
  const spec = withFont(TEMPLATES[doc.layout.template] ?? TEMPLATES.classic, doc.layout.font ?? 'template');
  const expEntry = (e: Experience) => entry({ heading: clean(e.role) || clean(e.company), sub: e.role ? clean(e.company) : '', right: formatDateRange(e.startDate, e.endDate, e.current), meta: clean(e.location), bullets: e.bullets.map(clean).filter(Boolean) });
  const projEntry = (p: Project, right = '', extra = '') =>
    entry({
      heading: clean(p.name),
      sub: extra,
      right,
      meta: [p.technologies.length ? p.technologies.map(clean).join(', ') : '', clean(p.link).replace(/^https?:\/\//, '')].filter(Boolean).join(' · '),
      description: clean(p.description),
      bullets: p.bullets.map(clean).filter(Boolean),
    });
  const sections: RenderSection[] = [];
  for (const key of visibleSections(doc)) {
    const items: RenderItem[] = [];
    switch (key) {
      case 'summary':
        items.push({ kind: 'text', text: clean(doc.summary) });
        break;
      case 'experience':
      case 'internships':
      case 'research':
      case 'leadership':
        for (const e of doc[key]) items.push(expEntry(e));
        break;
      case 'hackathons':
        for (const h of doc.hackathons as Hackathon[]) items.push(projEntry(h, clean(h.date), [clean(h.event), clean(h.result)].filter(Boolean).join(' — ')));
        break;
      case 'openSource':
        for (const p of doc.openSource) items.push(projEntry(p));
        break;
      case 'coursework':
        items.push({ kind: 'text', text: doc.coursework.map(clean).filter(Boolean).join(', ') });
        break;
      case 'education':
        for (const ed of doc.education) {
          const degree = [ed.degree, ed.field].map(clean).filter(Boolean).join(' in ');
          const meta = [ed.location, ed.gpa && `GPA: ${ed.gpa}`].map((x) => clean(x || '')).filter(Boolean).join(' · ');
          items.push(entry({ heading: degree || clean(ed.institution), sub: degree ? clean(ed.institution) : '', right: formatDateRange(ed.startDate, ed.endDate), meta, bullets: ed.details.map(clean).filter(Boolean) }));
        }
        break;
      case 'skills': {
        const s = doc.skills;
        if (s.technical.length) items.push({ kind: 'kv', label: 'Technical', value: s.technical.map(clean).join(', ') });
        if (s.tools.length) items.push({ kind: 'kv', label: 'Tools', value: s.tools.map(clean).join(', ') });
        if (s.softSkills.length) items.push({ kind: 'kv', label: 'Soft skills', value: s.softSkills.map(clean).join(', ') });
        break;
      }
      case 'projects':
        for (const p of doc.projects) items.push(projEntry(p));
        break;
      case 'certifications':
        items.push({ kind: 'bullets', items: doc.certifications.filter((c) => c.name.trim()).map((c) => [clean(c.name), clean(c.issuer)].filter(Boolean).join(' — ') + (c.date ? ` (${clean(c.date)})` : '')) });
        break;
      case 'achievements':
        items.push({ kind: 'bullets', items: doc.achievements.map((a) => clean(a.text)).filter(Boolean) });
        break;
      case 'publications':
        items.push({ kind: 'bullets', items: doc.publications.filter((p) => p.title.trim()).map((p) => [clean(p.title), clean(p.authors), clean(p.venue), clean(p.date)].filter(Boolean).join('. ') + '.') });
        break;
      case 'volunteering':
        for (const v of doc.volunteering) {
          items.push(entry({ heading: clean(v.role) || clean(v.organization), sub: v.role ? clean(v.organization) : '', right: formatDateRange(v.startDate, v.endDate), bullets: v.bullets.map(clean).filter(Boolean) }));
        }
        break;
    }
    if (items.length) sections.push({ key, title: SECTION_LABELS[key], items });
  }
  return {
    template: spec,
    paper: doc.layout.paper,
    margin: MARGIN_PT[doc.layout.margins ?? 'normal'],
    name: clean(doc.personal.name),
    headline: clean(doc.personal.headline),
    contact: contactLine(doc.personal),
    sections,
  };
}
