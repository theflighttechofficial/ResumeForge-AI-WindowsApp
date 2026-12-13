/**
 * Stages 3-4 put together: sections -> entries -> fields -> ResumeDocument.
 *
 * Every field value is text taken from the source as written. Entries keep their
 * source order and are never merged. Each decision that could be wrong gets a
 * confidence score so the editor can ask the user to confirm it.
 */
import {
  newId,
  ResumeDocumentSchema,
  SECTION_KEYS,
  type Certification,
  type CustomSection,
  type Education,
  type Experience,
  type Hackathon,
  type Project,
  type ResumeDocument,
  type SectionKey,
  type SkillCategory,
  type Volunteering,
} from '@resumeforge/shared';
import {
  DEGREE_RE,
  extractDateRange,
  extractScore,
  hasRoleWord,
  INSTITUTION_RE,
  isLink,
  isPlace,
  isVenue,
  looksLikeTechList,
  parseCertLine,
  parseDateRange,
  parseDegreeLine,
  parseSkillLine,
  splitAt,
  splitHeader,
  splitSkillItems,
  splitTrailingPlace,
  techLabel,
  type DateRange,
} from './fields';
import { parseHeader, splitSections } from './sections';
import { segmentEntries, toLogical, type Entry } from './segment';
import { joinWrapped, splitTopLevel } from './text';
import type { FieldConfidence, Line, LogicalLine, SectionKind } from './types';

export interface BuildResult {
  document: ResumeDocument;
  confidence: FieldConfidence[];
  /** source lines used as section headings (not content) */
  headingLines: Line[];
  /** structural labels consumed while parsing ("Tech:", "Email:") */
  consumedLabels: string[];
  /** section kinds in source order */
  sectionKinds: SectionKind[];
  notes: string[];
  /** decisions an optional AI classifier may revisit (labels and indices only) */
  ambiguous: {
    /** entry headers split in source order because no part reads like a job title */
    titles: Array<{ key: string; parts: string[] }>;
    /** headings kept as custom sections (line index into the extracted lines, first lines below it) */
    headings: Array<{ index: number; title: string; preview: string[] }>;
  };
}

/** Classification decisions applied on top of the deterministic rules. */
export interface BuildOverrides {
  /** heading line index -> section kind */
  headingKinds?: Record<number, SectionKind>;
  /** entry key ("experience:0") -> index of the header part that is the job title */
  titlePart?: Record<string, number>;
}

interface Ctx {
  conf: FieldConfidence[];
  labels: string[];
  overrides: BuildOverrides;
  titles: BuildResult['ambiguous']['titles'];
  /** key of the entry being built */
  key: string;
}

const note = (ctx: Ctx, path: string, value: string, confidence: number, reason: string) => {
  if (value) ctx.conf.push({ path, value, confidence, reason });
};

/** Full text of a logical line: the left text, then right-column cells. */
const fullText = (l: LogicalLine) => [l.leftText, ...l.rightParts].filter(Boolean).join(' ');

// ---- experience-shaped entries ---------------------------------------------------------------

interface ExpFields {
  company: string;
  role: string;
  subtitle: string;
  location: string;
  venue: string;
  date: DateRange | null;
  bullets: string[];
}

function classifyCells(cells: string[], f: ExpFields, extra: string[]) {
  for (const c of cells) {
    const d = parseDateRange(c);
    if (d && !f.date) f.date = d;
    else if (isVenue(c) && !f.venue) f.venue = c;
    else if ((isPlace(c) || /^[\p{Lu}][\p{L}.'-]+$/u.test(c)) && !f.location) f.location = c;
    else extra.push(c);
  }
}

function experienceFields(e: Entry, kind: SectionKind, path: string, ctx: Ctx): ExpFields {
  const f: ExpFields = { company: '', role: '', subtitle: '', location: '', venue: '', date: null, bullets: [] };
  const extra: string[] = [];
  const h = e.header;
  if (h) {
    let text = h.leftText;
    let rights = h.rightParts;
    // date-first layouts: "May 2025 – Jul 2025" on the left, the details in the next cell
    if (parseDateRange(text) && rights.length) {
      f.date = parseDateRange(text);
      text = rights[0];
      rights = rights.slice(1);
    }
    classifyCells(rights, f, extra);
    if (!f.date) {
      const inText = extractDateRange(text);
      if (inText && (inText.before || inText.after)) {
        f.date = inText.date;
        text = [inText.before, inText.after].filter(Boolean).join(' | ');
      }
    }
    let parts = splitHeader(text);
    const textual: string[] = [];
    for (const p of parts) {
      const d = parseDateRange(p);
      if (d && !f.date) f.date = d;
      else if (isVenue(p) && kind === 'research' && !f.venue && parts.length > 1) f.venue = p;
      else if (isPlace(p) && parts.length > 1 && !f.location) f.location = p;
      else textual.push(p);
    }
    parts = textual;
    if (parts.length === 1) {
      const at = splitAt(parts[0]);
      const commas = splitTopLevel(parts[0], [',']);
      if (at) {
        [f.role, f.company] = at;
        note(ctx, `${path}:role`, f.role, 0.85, '"title at company"');
      } else if (kind === 'research') {
        f.role = parts[0];
        note(ctx, `${path}:role`, f.role, 0.85, 'research title');
      } else if (commas.length === 2 && hasRoleWord(commas[0]) !== hasRoleWord(commas[1])) {
        // "Data Science Intern, Acme Analytics" (no separator other than a comma)
        const roleFirst = hasRoleWord(commas[0]);
        f.role = roleFirst ? commas[0] : commas[1];
        f.company = roleFirst ? commas[1] : commas[0];
        note(ctx, `${path}:role`, f.role, 0.8, 'split at a comma');
        note(ctx, `${path}:company`, f.company, 0.8, 'split at a comma');
      } else if (hasRoleWord(parts[0])) {
        f.role = parts[0];
        note(ctx, `${path}:role`, f.role, 0.85, 'job-title words');
      } else {
        f.company = parts[0];
        note(ctx, `${path}:company`, f.company, 0.75, 'single header part, no job-title words');
      }
    } else if (parts.length >= 2) {
      const roleIdx = parts.map((p, k) => (hasRoleWord(p) ? k : -1)).filter((k) => k >= 0);
      const forced = ctx.overrides.titlePart?.[ctx.key];
      const decided = roleIdx.length === 1 || (forced !== undefined && forced < parts.length);
      if (roleIdx.length !== 1) ctx.titles.push({ key: ctx.key, parts: [...parts] });
      const r = forced !== undefined && forced < parts.length ? forced : decided ? roleIdx[0] : 1;
      f.role = parts[r];
      const others = parts.filter((_, k) => k !== r);
      f.company = others[0];
      if (others.length > 1) f.subtitle = others.slice(1).join(' | ');
      const c = decided ? 0.95 : 0.7;
      note(ctx, `${path}:role`, f.role, c, decided ? 'job-title words' : 'source order (no clear job title)');
      note(ctx, `${path}:company`, f.company, c, decided ? 'the other header part' : 'source order (no clear job title)');
    }
  }
  // lines under the header, before the bullets
  e.lines.forEach((l, k) => {
    const cells: string[] = [];
    classifyCells(l.rightParts, f, cells);
    let text = l.leftText;
    const d = parseDateRange(text);
    if (d) {
      if (!f.date) f.date = d;
      else f.bullets.push(text);
    } else if (k === 0 && kind !== 'research' && (!f.company || !f.role) && !/^[^:]{1,30}:\s/.test(text)) {
      const inText = extractDateRange(text);
      if (inText && !f.date && (inText.before || inText.after)) {
        f.date = inText.date;
        text = [inText.before, inText.after].filter(Boolean).join(' | ');
      }
      const parts = splitHeader(text);
      const main = parts.shift() ?? '';
      for (const p of parts) {
        if (isPlace(p) && !f.location) f.location = p;
        else f.subtitle = f.subtitle ? `${f.subtitle} | ${p}` : p;
      }
      if (!f.company) {
        const tp = splitTrailingPlace(main);
        if (tp && !f.location) {
          f.company = tp.org;
          f.location = tp.place;
        } else f.company = main;
        note(ctx, `${path}:company`, f.company, 0.85, 'line under the job title');
      } else {
        f.role = main;
        note(ctx, `${path}:role`, f.role, 0.85, 'line under the company');
      }
    } else if (!f.subtitle) {
      f.subtitle = text;
      note(ctx, `${path}:subtitle`, f.subtitle, 0.85, 'second line of the entry');
    } else f.bullets.push(text);
    if (cells.length) f.subtitle = [f.subtitle, ...cells].filter(Boolean).join(' | ');
  });
  if (extra.length) f.subtitle = [f.subtitle, ...extra].filter(Boolean).join(' | ');
  f.bullets.push(...e.bullets.map(fullText), ...e.after.map(fullText));
  if (f.date) note(ctx, `${path}:dates`, f.date.raw, 0.95, 'date parser');
  if (f.location) note(ctx, `${path}:location`, f.location, isPlace(f.location) ? 0.9 : 0.75, isPlace(f.location) ? 'place in the right column' : 'single word in the right column');
  if (f.venue) note(ctx, `${path}:venue`, f.venue, 0.9, 'submitted/accepted/published wording');
  return f;
}

function toExperience(f: ExpFields, prefix: string): Experience {
  return {
    id: newId(prefix),
    company: f.company,
    role: f.role,
    subtitle: f.subtitle,
    location: f.location,
    startDate: f.date?.start ?? '',
    endDate: f.date?.end ?? '',
    endNote: f.date?.endNote ?? '',
    current: f.date?.current ?? false,
    venue: f.venue,
    bullets: f.bullets,
  };
}

// ---- education -------------------------------------------------------------------------------

function educationEntry(e: Entry, path: string, ctx: Ctx): Education {
  const labels = ctx.labels;
  const ed: Education = { id: newId('edu'), institution: '', degree: '', field: '', location: '', startDate: '', endDate: '', endNote: '', gpa: '', scoreLabel: '', details: [] };
  let date: DateRange | null = null;
  // indented lines under the header are part of the entry too (no glyphs in education)
  const lines = [e.header, ...e.lines, ...e.after].filter((l): l is LogicalLine => Boolean(l));
  let first = true;
  for (const l of lines) {
    // date-first rows ("2022 – 2026" | "B.Tech in ...") read the next cell as text
    const dateFirst = Boolean(parseDateRange(l.leftText)) && l.rightParts.length > 0;
    const segs = [{ t: l.leftText, right: false }, ...l.rightParts.map((t) => ({ t, right: !dateFirst }))];
    for (const seg of segs) {
      let t = seg.t;
      const pure = parseDateRange(t);
      if (pure) {
        if (!date) date = pure;
        else ed.details.push(t);
        continue;
      }
      if (seg.right) {
        if (!ed.location && (isPlace(t) || /^[\p{Lu}][\p{L}.'-]+$/u.test(t))) ed.location = t;
        else ed.details.push(t);
        continue;
      }
      const inText = extractDateRange(t);
      if (inText && !date && (inText.before || inText.after)) {
        date = inText.date;
        t = [inText.before, inText.after].filter(Boolean).join(' | ');
      }
      const sc = extractScore(t);
      if (sc && !ed.gpa) {
        ed.scoreLabel = sc.label;
        ed.gpa = sc.value;
        t = [sc.before, sc.after].filter(Boolean).join(' | ');
        if (!t.trim()) continue;
      }
      for (const part of splitTopLevel(t, ['|', ' — ', ';'])) {
        if (DEGREE_RE.test(part) && !ed.degree) {
          const dl = parseDegreeLine(part);
          if (dl.joiner) labels.push(dl.joiner);
          ed.degree = dl.degree;
          ed.field = dl.field;
          if (dl.score && !ed.gpa) {
            ed.gpa = dl.score;
            ed.scoreLabel = dl.scoreLabel;
          }
          ed.details.push(...dl.rest);
        } else if (!ed.institution && (INSTITUTION_RE.test(part) || first)) {
          const tp = splitTrailingPlace(part);
          if (tp && !ed.location) {
            ed.institution = tp.org;
            ed.location = tp.place;
          } else ed.institution = part;
        } else if (isPlace(part) && !ed.location) ed.location = part;
        else ed.details.push(part);
        first = false;
      }
    }
  }
  ed.details.push(...e.bullets.map(fullText));
  const d = date as DateRange | null;
  if (d) {
    ed.startDate = d.start;
    ed.endDate = d.end;
    ed.endNote = d.endNote;
    note(ctx, `${path}:dates`, d.raw, 0.95, 'date parser');
  }
  note(ctx, `${path}:institution`, ed.institution, INSTITUTION_RE.test(ed.institution) ? 0.9 : 0.7, INSTITUTION_RE.test(ed.institution) ? 'university/institute/college wording' : 'first line of the entry');
  note(ctx, `${path}:degree`, ed.degree, 0.9, 'degree wording');
  note(ctx, `${path}:field`, ed.field, 0.85, 'text after the degree');
  note(ctx, `${path}:gpa`, ed.gpa, 0.95, 'score label');
  return ed;
}

// ---- projects --------------------------------------------------------------------------------

function projectEntry(e: Entry, kind: SectionKind, path: string, ctx: Ctx): Project & Partial<Hackathon> {
  const p: Project & Partial<Hackathon> = { id: newId(kind === 'hackathons' ? 'hack' : kind === 'openSource' ? 'oss' : 'proj'), name: '', description: '', technologies: [], link: '', context: '', bullets: [] };
  if (kind === 'hackathons') Object.assign(p, { event: '', date: '', result: '' });
  const context: string[] = [];
  const takeCells = (cells: string[]) => {
    for (const c of cells) {
      if (isLink(c) && !p.link) p.link = c;
      else if (kind === 'hackathons' && parseDateRange(c) && !p.date) p.date = c;
      else context.push(c);
    }
  };
  const h = e.header;
  if (h) {
    takeCells(h.rightParts);
    let text = h.leftText;
    if (kind !== 'hackathons' || p.date) {
      const inText = extractDateRange(text);
      if (inText && inText.before) {
        context.push(inText.date.raw.trim().replace(/^\(|\)$/g, ''));
        text = [inText.before, inText.after].filter(Boolean).join(' | ');
      }
    }
    const parts = splitHeader(text);
    p.name = parts.shift() ?? '';
    for (const part of parts) {
      const capitalised = splitSkillItems(part).filter((i) => /^[\p{Lu}\d.]|[.+#]/u.test(i)).length / Math.max(1, splitSkillItems(part).length);
      if (isLink(part) && !p.link) p.link = part;
      else if (!p.technologies.length && looksLikeTechList(part) && capitalised >= 0.6) {
        p.technologies = splitSkillItems(part);
        note(ctx, `${path}:technologies`, part, 0.8, 'comma list in the header');
      } else if (!p.description) p.description = part;
      else p.description = `${p.description} | ${part}`;
    }
    note(ctx, `${path}:name`, p.name, parts.length || h.leadBold ? 0.95 : 0.8, 'entry header');
  }
  e.lines.forEach((l, k) => {
    takeCells(l.rightParts);
    const lab = techLabel(l.leftText);
    if (lab && !p.technologies.length) {
      ctx.labels.push(lab.label);
      p.technologies = splitSkillItems(lab.list);
      note(ctx, `${path}:technologies`, lab.list, 0.95, `"${lab.label}" label`);
    } else if (k === 0 && !p.technologies.length && (l.italic || looksLikeTechList(l.leftText)) && splitSkillItems(l.leftText).length >= 2 && !/[.!?]$/.test(l.leftText)) {
      p.technologies = splitSkillItems(l.leftText);
      note(ctx, `${path}:technologies`, l.leftText, l.italic ? 0.9 : 0.8, l.italic ? 'italic list under the header' : 'comma list under the header');
    } else if (!p.description) {
      p.description = l.leftText;
      note(ctx, `${path}:description`, p.description, 0.8, 'line under the header');
    } else p.bullets.push(l.leftText);
  });
  p.bullets.push(...e.bullets.map(fullText), ...e.after.map(fullText));
  if (kind === 'hackathons') {
    p.event = context.join(' | ');
  } else p.context = context.join(' | ');
  if (p.link) note(ctx, `${path}:link`, p.link, 0.95, 'link');
  if (p.context) note(ctx, `${path}:context`, p.context, 0.85, 'right column');
  return p;
}

// ---- list sections -----------------------------------------------------------------------------

function skillCategories(ls: LogicalLine[], ctx: Ctx, path: string): SkillCategory[] {
  const out: SkillCategory[] = [];
  for (let i = 0; i < ls.length; i++) {
    const l = ls[i];
    const text = fullText(l);
    const next = ls[i + 1];
    const labelOnly = !/[,:;|]/.test(text) && text.split(/\s+/).length <= 4 && next && !/^[^:,()|]{1,48}:/.test(next.leftText) && splitSkillItems(fullText(next)).length >= 1 && (l.bold || l.fontSize > next.fontSize + 0.2 || splitSkillItems(fullText(next)).length >= 2);
    if (labelOnly) {
      out.push({ id: newId('skc'), label: text, items: splitSkillItems(fullText(next)) });
      note(ctx, `${path}:${out[out.length - 1].id}:label`, text, 0.85, 'label on its own line');
      i++;
      continue;
    }
    for (const row of parseSkillLine(text)) {
      if (!row.items.length && !row.label) continue;
      const cat = { id: newId('skc'), label: row.label, items: row.items };
      out.push(cat);
      note(ctx, `${path}:${cat.id}:label`, row.label || row.items.join(', '), row.label ? 0.95 : 0.8, row.label ? '"Label:" row' : 'unlabeled list');
    }
  }
  return out;
}

function certifications(ls: LogicalLine[], ctx: Ctx, path: string): Certification[] {
  const out: Certification[] = [];
  for (const l of ls) {
    const items = parseCertLine(l.leftText);
    const dateCells = l.rightParts.filter((c) => parseDateRange(c));
    if (items.length === 1 && dateCells.length === 1 && !items[0].date) items[0].date = dateCells[0];
    const rest = l.rightParts.filter((c) => !dateCells.includes(c) || items.length !== 1);
    for (const c of items) {
      const cert: Certification = { id: newId('cert'), name: c.name, issuer: c.issuer, date: c.date, url: '' };
      out.push(cert);
      note(ctx, `${path}:${cert.id}:name`, c.name, c.issuer && !/:/.test(l.leftText) && !/[–—]/.test(l.leftText) ? 0.8 : 0.9, c.issuer ? 'name and issuer split' : 'one segment');
    }
    for (const c of rest.filter((x) => !(items.length === 1 && dateCells.includes(x)))) {
      if (isLink(c) && out.length) out[out.length - 1].url = c;
      else out.push({ id: newId('cert'), name: c, issuer: '', date: '', url: '' });
    }
  }
  return out;
}

const COURSEWORK_RE = /^((?:relevant\s+|related\s+|key\s+)?course(?:work|s)?)\s*:\s*/i;

const SECTION_KEY: Partial<Record<SectionKind, SectionKey>> = {
  custom: 'customSections',
  summary: 'summary',
  experience: 'experience',
  internships: 'internships',
  education: 'education',
  projects: 'projects',
  skills: 'skills',
  certifications: 'certifications',
  achievements: 'achievements',
  research: 'research',
  volunteering: 'volunteering',
  leadership: 'leadership',
  hackathons: 'hackathons',
  openSource: 'openSource',
  coursework: 'coursework',
};

// ---- whole document ----------------------------------------------------------------------------

export function buildDocument(lines: Line[], overrides: BuildOverrides = {}): BuildResult {
  const ctx: Ctx = { conf: [], labels: [], overrides, titles: [], key: '' };
  const { header, sections } = splitSections(lines, overrides.headingKinds);
  const contactLines = sections.filter((s) => s.kind === 'contact').flatMap((s) => s.lines);
  const hf = parseHeader(header, contactLines);
  const doc: ResumeDocument = ResumeDocumentSchema.parse({});
  doc.personal = { name: hf.name, headline: hf.headline, email: hf.email, phone: hf.phone, location: hf.location, linkedin: hf.linkedin, github: hf.github, portfolio: hf.portfolio };
  note(ctx, 'personal::name', hf.name, hf.nameConfidence, 'largest text on page 1');
  note(ctx, 'personal::headline', hf.headline, 0.9, 'line under the name');
  const notes: string[] = [];
  const summaryParts: string[] = [];
  const headerExtra = [...hf.extra];
  if (!doc.personal.headline && headerExtra.length && headerExtra[0].split(/\s+/).length <= 15) {
    doc.personal.headline = headerExtra.shift()!;
    note(ctx, 'personal::headline', doc.personal.headline, 0.7, 'header line that is not contact details');
  }

  for (const s of sections) {
    const ls = toLogical(s.lines, s.kind);
    const base = SECTION_KEY[s.kind];
    if (s.confidence < 0.8) notes.push(`The heading "${s.title}" was recognised with low confidence.`);
    switch (s.kind) {
      case 'contact':
        break;
      case 'summary':
        summaryParts.push(ls.map(fullText).reduce((a, b) => joinWrapped(a, b), ''));
        break;
      case 'experience':
      case 'internships':
      case 'research':
      case 'leadership':
      case 'volunteering': {
        const entries = segmentEntries(ls);
        entries.forEach((e, n) => {
          ctx.key = `${s.kind}:${n}`;
          const target = s.kind === 'volunteering' ? doc.volunteering : doc[s.kind as 'experience' | 'internships' | 'research' | 'leadership'];
          const id = newId(s.kind.slice(0, 4));
          const path = `${base}:${id}`;
          const f = experienceFields(e, s.kind, path, ctx);
          if (s.kind === 'volunteering') {
            const v: Volunteering = { id, organization: f.company, role: f.role, location: f.location, subtitle: [f.subtitle, f.venue].filter(Boolean).join(' | '), startDate: f.date?.start ?? '', endDate: f.date?.end ?? '', bullets: f.bullets };
            (target as Volunteering[]).push(v);
          } else (target as Experience[]).push({ ...toExperience(f, s.kind), id });
        });
        break;
      }
      case 'education':
        segmentEntries(ls).forEach((e) => {
          const id = newId('edu');
          const ed = { ...educationEntry(e, `education:${id}`, ctx), id };
          // "Relevant coursework: A, B" under a degree fills the coursework list
          ed.details = ed.details.filter((d) => {
            const m = COURSEWORK_RE.exec(d);
            if (!m) return true;
            ctx.labels.push(m[1]);
            doc.coursework.push(...splitSkillItems(d.slice(m[0].length)));
            return false;
          });
          doc.education.push(ed);
        });
        break;
      case 'projects':
      case 'hackathons':
      case 'openSource':
        segmentEntries(ls).forEach((e) => {
          const id = newId('proj');
          const p = { ...projectEntry(e, s.kind, `${base}:${id}`, ctx), id };
          (doc[s.kind as 'projects' | 'hackathons' | 'openSource'] as Array<Project | Hackathon>).push(p as Hackathon);
        });
        break;
      case 'skills':
        doc.skills.categories.push(...skillCategories(ls, ctx, 'skills'));
        break;
      case 'certifications':
        doc.certifications.push(...certifications(ls, ctx, 'certifications'));
        break;
      case 'achievements':
        for (const l of ls) doc.achievements.push({ id: newId('ach'), text: fullText(l) });
        break;
      case 'coursework':
        for (const l of ls) {
          const lab = COURSEWORK_RE.exec(l.leftText);
          if (lab) ctx.labels.push(lab[1]);
          doc.coursework.push(...splitSkillItems(lab ? l.leftText.slice(lab[0].length) : fullText(l)));
        }
        break;
      case 'custom': {
        const cs: CustomSection = { id: newId('cus'), title: s.title, lines: ls.map(fullText) };
        doc.customSections.push(cs);
        note(ctx, `customSections:${cs.id}:title`, s.title, 0.7, 'section with no dedicated form');
        break;
      }
    }
  }
  if (headerExtra.length) {
    if (!summaryParts.length && headerExtra.some((x) => x.split(/\s+/).length > 12)) {
      summaryParts.unshift(headerExtra.join(' '));
      note(ctx, 'summary::', headerExtra.join(' '), 0.7, 'paragraph above the first heading');
    } else doc.customSections.unshift({ id: newId('cus'), title: '', lines: headerExtra });
  }
  doc.summary = summaryParts.filter(Boolean).join('\n\n');

  // section order follows the source
  const order: SectionKey[] = [];
  for (const s of sections) {
    const k = SECTION_KEY[s.kind];
    if (k && !order.includes(k)) order.push(k);
  }
  // untitled lines above the first heading come first
  if (doc.customSections.some((c) => !c.title) && !order.includes('customSections')) order.unshift('customSections');
  doc.layout.sectionOrder = [...order, ...SECTION_KEYS.filter((k) => !order.includes(k))];

  return {
    document: fitSchema(doc, notes),
    confidence: ctx.conf,
    headingLines: sections.filter((s) => s.headingIndex >= 0).map((s) => lines[s.headingIndex]),
    consumedLabels: ctx.labels,
    sectionKinds: sections.map((s) => s.kind),
    notes,
    ambiguous: { titles: ctx.titles, headings: sections.filter((s) => s.kind === 'custom' && s.headingIndex >= 0).map((s) => ({ index: s.headingIndex, title: s.title, preview: s.lines.slice(0, 3).map((l) => l.text.slice(0, 120)) })) },
  };
}

/**
 * Keeps the document inside the schema's limits. A value that is too long is cut (the
 * fidelity guard then reports the cut words as unplaced); nothing else changes.
 */
function fitSchema(doc: ResumeDocument, notes: string[]): ResumeDocument {
  const res = ResumeDocumentSchema.safeParse(doc);
  if (res.success) return res.data;
  const fixed = structuredClone(doc) as unknown as Record<string, unknown>;
  for (const issue of res.error.issues) {
    let target: unknown = fixed;
    const path = issue.path;
    for (const k of path.slice(0, -1)) target = (target as Record<string | number, unknown>)?.[k];
    const last = path[path.length - 1];
    const obj = target as Record<string | number, unknown> | undefined;
    if (!obj) continue;
    if (issue.code === 'too_big' && typeof obj[last] === 'string') {
      obj[last] = (obj[last] as string).slice(0, Number(issue.maximum));
      notes.push(`A long value in ${path.join('.')} was cut to fit.`);
    } else if (issue.code === 'too_big' && Array.isArray(obj[last])) {
      obj[last] = (obj[last] as unknown[]).slice(0, Number(issue.maximum));
      notes.push(`Some items in ${path.join('.')} were left out (too many).`);
    }
  }
  const again = ResumeDocumentSchema.safeParse(fixed);
  return again.success ? again.data : doc;
}

