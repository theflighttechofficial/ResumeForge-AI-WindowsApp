import { MARGIN_PT, SECTION_LABELS, visibleSections, type Experience, type Hackathon, type Project, type ResumeDocument, type SectionKey } from './schema/resume';
import { TEMPLATES, contactLine, formatDateRange, withFont, type TemplateSpec } from './templates';

/**
 * Template-independent render model. The live HTML preview, the PDF exporter and the
 * DOCX exporter all render from this, so content and reading order are identical
 * across preview and exports.
 */
/**
 * One entry, laid out the way most resumes are:
 *   heading | sub ............................ right
 *   line2 (italic) ........................... right2
 *   meta (italic)
 *   description
 *   • bullets
 */
export interface RenderEntry {
  kind: 'entry';
  heading: string;
  sub: string;
  right: string;
  line2: string;
  right2: string;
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
  /** unique per section (custom sections share one key) */
  id: string;
  /** '' = no heading (lines written above the first heading of an imported file) */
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
const entry = (e: Partial<RenderEntry>): RenderEntry => ({ kind: 'entry', heading: '', sub: '', right: '', line2: '', right2: '', meta: '', description: '', bullets: [], ...e });

export function headingText(title: string, spec: TemplateSpec): string {
  return spec.headingCase === 'upper' ? title.toUpperCase() : title;
}

export function buildRenderModel(doc: ResumeDocument): RenderModel {
  const spec = withFont(TEMPLATES[doc.layout.template] ?? TEMPLATES.classic, doc.layout.font ?? 'template');
  /** the date range, then a note written after it, e.g. "(expected)" */
  const dates = (start: string, end: string, current: boolean | undefined, note: string) => [formatDateRange(start, end, current), clean(note)].filter(Boolean).join(' ');
  const expEntry = (e: Experience) => {
    const when = dates(e.startDate, e.endDate, e.current, e.endNote);
    // a venue (research) takes the date column when there are no dates
    const right = when || clean(e.venue);
    return entry({
      heading: clean(e.role) || clean(e.company),
      sub: e.role ? clean(e.company) : '',
      right,
      line2: clean(e.subtitle),
      right2: [clean(e.location), when ? clean(e.venue) : ''].filter(Boolean).join(' · '),
      bullets: e.bullets.map(clean).filter(Boolean),
    });
  };
  const projEntry = (p: Project, right = '', extra = '') => {
    const link = clean(p.link).replace(/^https?:\/\//, '');
    const context = clean(p.context);
    const r = right || link || context;
    const rest = [link, context].filter((x) => x && x !== r);
    return entry({
      heading: clean(p.name),
      sub: [extra, clean(p.description)].filter(Boolean).join(' — '),
      right: r,
      line2: p.technologies.map(clean).filter(Boolean).join(', '),
      right2: rest.join(' · '),
      bullets: p.bullets.map(clean).filter(Boolean),
    });
  };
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
          const degree = [ed.degree, ed.field].map(clean).filter(Boolean).join(', ');
          const score = ed.gpa.trim() ? `${clean(ed.scoreLabel) || 'GPA'}: ${clean(ed.gpa)}` : '';
          const when = dates(ed.startDate, ed.endDate, false, ed.endNote);
          const location = clean(ed.location);
          // institution and location on the first row, degree, score and dates on the second
          // (dates move up to the first row when there is no location)
          items.push(entry({
            heading: clean(ed.institution) || degree,
            right: location || when,
            line2: [ed.institution.trim() ? degree : '', score].filter(Boolean).join(' | '),
            right2: location ? when : '',
            bullets: ed.details.map(clean).filter(Boolean),
          }));
        }
        break;
      case 'skills': {
        const s = doc.skills;
        for (const c of s.categories) {
          const value = c.items.map(clean).filter(Boolean).join(', ');
          if (value) items.push(c.label.trim() ? { kind: 'kv', label: clean(c.label), value } : { kind: 'text', text: value });
        }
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
          items.push(entry({ heading: clean(v.role) || clean(v.organization), sub: v.role ? clean(v.organization) : '', right: formatDateRange(v.startDate, v.endDate), line2: clean(v.subtitle), right2: clean(v.location), bullets: v.bullets.map(clean).filter(Boolean) }));
        }
        break;
      case 'customSections':
        // each custom section keeps its own title; untitled ones (text above the first heading) come first
        for (const c of [...doc.customSections].sort((a, b) => Number(Boolean(a.title)) - Number(Boolean(b.title)))) {
          const lines = c.lines.map(clean).filter(Boolean);
          if (lines.length) sections.push({ key, id: c.id, title: clean(c.title), items: lines.map((text) => ({ kind: 'text', text })) });
        }
        continue;
    }
    if (items.length) sections.push({ key, id: key, title: SECTION_LABELS[key], items });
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
