import { collapseSpacedLetters, EMAIL_RE, isEmail, isPhone, isUrl, normalizeHeading, splitTopLevel } from './text';
import type { Line, Section, SectionKind } from './types';

/**
 * Stage 2: section detection and the header block.
 *
 * A heading is a short line (<= 4 words) that is styled like a heading (bold, all
 * caps, larger than the body text, or a Word heading style / rule) and matches the
 * synonym table after normalisation ("EXP ERIENC E" -> "EXPERIENCE"). A line that is
 * styled exactly like the recognised headings but has an unknown name becomes a custom
 * section that keeps its original title.
 */

const SYNONYMS: Array<[SectionKind, string[]]> = [
  ['summary', ['summary', 'profile', 'about', 'about me', 'objective', 'career objective', 'professional summary', 'professional profile', 'career summary', 'executive summary', 'personal statement', 'profile summary', 'overview']],
  ['experience', ['experience', 'experiences', 'work experience', 'professional experience', 'employment', 'employment history', 'work history', 'relevant experience', 'career history', 'industry experience', 'work']],
  ['internships', ['internships', 'internship', 'internship experience', 'internships and training', 'industrial training', 'training']],
  ['education', ['education', 'academics', 'academic background', 'educational background', 'education and training', 'academic qualifications', 'educational qualifications', 'qualifications', 'academic details', 'academic profile']],
  ['projects', ['projects', 'project', 'personal projects', 'academic projects', 'key projects', 'selected projects', 'technical projects', 'project experience', 'major projects', 'notable projects', 'side projects']],
  ['skills', ['skills', 'technical skills', 'core competencies', 'key skills', 'skill set', 'skillset', 'technologies', 'tech stack', 'competencies', 'tools and technologies', 'technical proficiencies', 'skills and tools', 'skills and abilities', 'areas of expertise', 'expertise', 'technical expertise', 'relevant skills']],
  ['certifications', ['certifications', 'certification', 'certificates', 'licenses', 'licenses and certifications', 'certifications and licenses', 'courses', 'courses and certifications', 'certifications and courses', 'online courses', 'training and certifications', 'certifications and training']],
  ['achievements', ['achievements', 'awards', 'honors', 'honours', 'accomplishments', 'awards and honors', 'honors and awards', 'awards and achievements', 'achievements and awards', 'awards and honours', 'honours and awards', 'key achievements', 'recognition']],
  ['research', ['research', 'publications', 'research experience', 'research and publications', 'publications and research', 'papers', 'research projects']],
  ['volunteering', ['volunteering', 'volunteer', 'volunteer experience', 'volunteer work', 'community service', 'social work']],
  ['leadership', ['leadership', 'leadership experience', 'positions of responsibility', 'leadership and activities', 'responsibilities']],
  ['hackathons', ['hackathons', 'competitions', 'hackathons and competitions', 'competitions and hackathons']],
  ['openSource', ['open source', 'open source contributions', 'open source experience']],
  ['coursework', ['coursework', 'relevant coursework', 'related coursework', 'key coursework']],
  ['contact', ['contact', 'contact information', 'contact details', 'personal details', 'personal information', 'contact me']],
  ['custom', ['languages', 'spoken languages', 'extracurriculars', 'extracurricular activities', 'extra curricular activities', 'activities', 'interests', 'hobbies', 'hobbies and interests', 'references', 'declaration']],
];

const HEADING_KEYS = new Map<string, SectionKind>();
for (const [kind, names] of SYNONYMS) for (const n of names) HEADING_KEYS.set(normalizeHeading(n), kind);

/** The section a heading text maps to, or null. "EXP ERIENC E" -> "experience". */
export function headingKind(text: string): SectionKind | null {
  return HEADING_KEYS.get(normalizeHeading(text.replace(/[:\s]+$/, ''))) ?? null;
}

/** Title for display: letter spacing collapsed, otherwise as written. */
export function displayTitle(text: string): string {
  const t = text.replace(/[:\s]+$/, '').trim();
  const collapsed = collapseSpacedLetters(t);
  if (collapsed !== t) return collapsed;
  // pdf.js puts stray spaces inside letter-spaced words ("ACHIEVEM ENTS"): when the
  // squeezed text is a known heading, show the squeezed form
  const key = normalizeHeading(t);
  if (/^[\p{Lu}\s&]+$/u.test(t) && HEADING_KEYS.has(key) && t.replace(/\s+/g, '').length === key.length) {
    const known = SYNONYMS.flatMap(([, ns]) => ns).find((n) => normalizeHeading(n) === key);
    if (known && known.split(' ').length === 1) return t.replace(/\s+/g, '');
  }
  return t;
}

const isAllCaps = (s: string) => /\p{Lu}/u.test(s) && !/\p{Ll}/u.test(s);
const words = (s: string) => s.trim().split(/\s+/).filter(Boolean);

/** Most common font size of body text, weighted by characters. */
export function bodyFontSize(lines: Line[]): number {
  const w = new Map<number, number>();
  for (const l of lines) {
    const k = Math.round(l.fontSize * 2) / 2;
    w.set(k, (w.get(k) ?? 0) + l.text.length);
  }
  return [...w].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 10;
}

interface HeadingCandidate {
  index: number;
  kind: SectionKind;
  title: string;
  confidence: number;
}

function isHeadingStyled(l: Line, body: number): boolean {
  return l.bold || isAllCaps(l.leftText) || l.fontSize >= body * 1.08 || l.headingStyle;
}

/** A line short enough to be a heading. Letter-spaced headings count by their squeezed words. */
function shortEnough(l: Line): boolean {
  const ws = words(l.leftText);
  if (ws.length <= 4) return true;
  // "E X P E R I E N C E" or "W O R K  E X P": many 1-2 letter tokens
  return ws.length <= 30 && ws.filter((w) => w.length <= 2).length / ws.length > 0.6;
}

export function findHeadings(lines: Line[]): HeadingCandidate[] {
  const body = bodyFontSize(lines);
  const hasStyle = lines.some((l) => l.bold || l.headingStyle) || new Set(lines.map((l) => Math.round(l.fontSize))).size > 1;
  const found: HeadingCandidate[] = [];
  lines.forEach((l, index) => {
    if (l.startsWithBulletGlyph || !l.leftText || l.rightText || !shortEnough(l)) return;
    if (/\d{3,}|@/.test(l.leftText)) return;
    const kind = headingKind(l.leftText);
    if (!kind) return;
    const styled = isHeadingStyled(l, body);
    // plain text files carry no style: an exact synonym on its own line is enough
    if (!styled && hasStyle) return;
    found.push({ index, kind, title: displayTitle(l.leftText), confidence: styled ? 0.95 : 0.8 });
  });
  if (!found.length) return found;

  // a skills sub-label ("Languages" in bold body text) is not a heading when the real
  // headings are set in a larger size
  const sizeVotes = new Map<number, number>();
  for (const f of found) {
    const k = Math.round(lines[f.index].fontSize * 2) / 2;
    sizeVotes.set(k, (sizeVotes.get(k) ?? 0) + 1);
  }
  const headSize = [...sizeVotes].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0][0];
  if (headSize > body * 1.05) {
    for (let k = found.length - 1; k >= 0; k--) {
      const l = lines[found[k].index];
      if (l.fontSize < headSize - 0.6 && !l.headingStyle && !isAllCaps(l.leftText)) found.splice(k, 1);
    }
    if (!found.length) return found;
  }

  // unknown headings styled exactly like the known ones become custom sections
  const known = found.map((f) => lines[f.index]);
  const sameStyle = (l: Line) =>
    known.some((k) => Math.abs(k.fontSize - l.fontSize) < 0.6 && k.bold === l.bold && isAllCaps(k.leftText) === isAllCaps(l.leftText) && Math.abs(k.x - l.x) < 6 && k.headingStyle === l.headingStyle);
  const firstKnown = found[0].index;
  lines.forEach((l, index) => {
    if (index <= firstKnown || found.some((f) => f.index === index)) return;
    if (l.startsWithBulletGlyph || l.rightText || !l.leftText || !shortEnough(l)) return;
    if (/\d|@|[|,;.]/.test(l.leftText)) return;
    if (!isAllCaps(l.leftText) && !l.headingStyle) return;
    if (!sameStyle(l)) return;
    found.push({ index, kind: 'custom', title: displayTitle(l.leftText), confidence: 0.75 });
  });
  return found.sort((a, b) => a.index - b.index);
}

/** Splits lines into the header block (before the first heading) and sections. */
export function splitSections(lines: Line[], kinds: Record<number, SectionKind> = {}): { header: Line[]; sections: Section[] } {
  const heads = findHeadings(lines).map((h) => (kinds[h.index] ? { ...h, kind: kinds[h.index] } : h));
  if (!heads.length) return { header: lines, sections: [] };
  const header = lines.slice(0, heads[0].index);
  const sections: Section[] = heads.map((h, k) => ({
    kind: h.kind,
    title: h.title,
    headingIndex: h.index,
    lines: lines.slice(h.index + 1, heads[k + 1]?.index ?? lines.length),
    confidence: h.confidence,
  }));
  return { header, sections };
}

// ---- header block ------------------------------------------------------------------------

export interface HeaderFields {
  name: string;
  headline: string;
  email: string;
  phone: string;
  location: string;
  linkedin: string;
  github: string;
  portfolio: string;
  /** header lines that are none of the above, as written */
  extra: string[];
  nameConfidence: number;
}

const CONTACT_LABEL_RE = /^(e-?mail|phone|mobile|mob|tel|cell|ph|linkedin|github|portfolio|website|web|address|location)\s*(?::|\s[-–]\s)\s*/i;
const LOCATION_RE = /^[\p{Lu}][\p{L}.'-]*(?:[\s,]+[\p{Lu}(][\p{L}.()'-]*){0,4}$/u;

/** Splits a contact line into parts on | • · and, when every piece is a contact item, on commas. */
export function splitContact(text: string): string[] {
  const parts = text.split(/\s*[|•·◦▪]\s*|\s{3,}/).map((p) => p.trim()).filter(Boolean);
  return parts.flatMap((p) => {
    const pieces = splitTopLevel(p, [',', ';']);
    if (pieces.length > 1 && pieces.every((x) => isEmail(x) || isPhone(x) || isUrl(x))) return pieces;
    return explodeContact(p);
  });
}

const EMBEDDED_RE = new RegExp(`${EMAIL_RE.source}|(?:https?:\\/\\/)?(?:www\\.)?(?:linkedin|github)\\.com\\/[^\\s|,]+|\\+?\\d[\\d().-]*(?:\\s\\d[\\d().-]*){0,4}\\d`, 'g');

/** "a@b.com +91 98400 12345 Chennai, India" (single spaces) -> the email, the phone and the rest. */
function explodeContact(p: string): string[] {
  const hits = [...p.matchAll(EMBEDDED_RE)].filter((m) => isEmail(m[0]) || /linkedin|github/i.test(m[0]) || isPhone(m[0]));
  if (!hits.length || (hits.length === 1 && hits[0][0].length === p.length)) return [p];
  const out: string[] = [];
  let last = 0;
  for (const m of hits) {
    const before = p.slice(last, m.index).trim();
    if (before) out.push(before);
    out.push(m[0].trim());
    last = m.index! + m[0].length;
  }
  const tail = p.slice(last).trim();
  if (tail) out.push(tail);
  return out;
}

export type ContactKind = 'email' | 'phone' | 'linkedin' | 'github' | 'portfolio' | 'location' | 'other';

export function classifyContact(part: string): { kind: ContactKind; value: string } {
  const value = part.replace(CONTACT_LABEL_RE, '').trim();
  if (isEmail(value)) return { kind: 'email', value };
  const embeddedEmail = new RegExp(EMAIL_RE.source).exec(value);
  if (embeddedEmail && value.length < embeddedEmail[0].length + 4) return { kind: 'email', value: embeddedEmail[0] };
  if (/linkedin\.com/i.test(value) && !/\s/.test(value)) return { kind: 'linkedin', value };
  if (/github\.com/i.test(value) && !/\s/.test(value)) return { kind: 'github', value };
  if (isPhone(value)) return { kind: 'phone', value };
  if (isUrl(value)) return { kind: 'portfolio', value };
  // "Chennai, India", "Austin, TX": a place needs a comma, otherwise it could be a job title
  if (LOCATION_RE.test(value) && value.includes(',') && words(value).length <= 6) return { kind: 'location', value };
  return { kind: 'other', value: part.trim() };
}

const isContactLine = (l: Line) => {
  const parts = splitContact(l.text);
  return parts.length > 0 && parts.filter((p) => ['email', 'phone', 'linkedin', 'github', 'portfolio'].includes(classifyContact(p).kind)).length >= Math.max(1, Math.ceil(parts.length / 2));
};

export function parseHeader(header: Line[], contactLines: Line[] = []): HeaderFields {
  const out: HeaderFields = { name: '', headline: '', email: '', phone: '', location: '', linkedin: '', github: '', portfolio: '', extra: [], nameConfidence: 0 };
  const firstPage = header.filter((l) => l.page === header[0]?.page);
  const nameLike = (l: Line) => {
    const first = splitContact(l.leftText)[0] ?? '';
    return first && words(first).length <= 6 && !/[@\d]/.test(first) && !isUrl(first) && /\p{L}/u.test(first);
  };
  const candidates = firstPage.filter(nameLike);
  const biggest = candidates.length ? Math.max(...candidates.map((l) => l.fontSize)) : 0;
  const nameLine = candidates.find((l) => l.fontSize === biggest) ?? null;
  const used = new Set<Line>();
  if (nameLine) {
    const [first, ...rest] = splitContact(nameLine.leftText);
    out.name = first;
    out.nameConfidence = nameLine.fontSize > bodyFontSize(header) * 1.2 || header.length === 1 ? 0.95 : 0.75;
    used.add(nameLine);
    // contact details written on the name line
    takeContact(out, [...rest, ...nameLine.rightParts]);
    let at = header.indexOf(nameLine) + 1;
    // a name set over two lines in the same large size ("PRIYA" / "RAMAN")
    while (header[at] && Math.abs(header[at].fontSize - nameLine.fontSize) < 0.3 && nameLike(header[at]) && !header[at].rightText && words(out.name).length + words(header[at].leftText).length <= 4) {
      out.name = `${out.name} ${header[at].leftText}`;
      used.add(header[at]);
      at++;
    }
    // the headline is the first line under the name that is not contact details
    let next: Line | undefined;
    for (let k = at; k < Math.min(header.length, at + 3); k++) {
      const c = header[k];
      if (!c.leftText) continue;
      const kind = classifyContact(splitContact(c.leftText)[0] ?? '').kind;
      if (kind === 'other' && !c.startsWithBulletGlyph && words(c.leftText).length <= 25) next = c;
      break;
    }
    if (next) {
      out.headline = [next.leftText, ...next.rightParts.filter((p) => classifyContact(p).kind === 'other')].join(' ');
      takeContact(out, next.rightParts.filter((p) => classifyContact(p).kind !== 'other'));
      used.add(next);
    }
  }
  for (const l of [...header, ...contactLines]) {
    if (used.has(l)) continue;
    const parts = [...splitContact(l.leftText), ...l.rightParts.flatMap(splitContact)];
    const leftovers = takeContact(out, parts);
    if (leftovers.length) out.extra.push(leftovers.join(' | '));
  }
  return out;
}

/** Puts recognised contact parts into their fields; returns the parts that fit nowhere. */
function takeContact(out: HeaderFields, parts: string[]): string[] {
  const left: string[] = [];
  for (const p of parts) {
    const { kind, value } = classifyContact(p);
    if (kind === 'other' || (kind !== 'location' && out[kind])) {
      left.push(p);
      continue;
    }
    if (kind === 'location') {
      if (out.location) left.push(p);
      else out.location = value;
      continue;
    }
    out[kind] = value;
  }
  return left;
}
