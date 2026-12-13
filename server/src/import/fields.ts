/**
 * Stage 4: pure field parsers. Each one splits text that was written by the user into
 * fields. Every returned value is a substring of the input: nothing is reworded,
 * re-cased or re-formatted.
 */
import { isEmail, isUrl, splitTopLevel, squash } from './text';

// ---- dates ---------------------------------------------------------------------------------

const MONTH = String.raw`(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?`;
const SEASON = String.raw`(?:spring|summer|fall|autumn|winter)`;
const YEAR = String.raw`(?:(?:19|20)\d{2}|['’]\d{2})`;
const PRESENT = String.raw`(?:present|current(?:ly)?|ongoing|now|today|till\s+date|to\s+date|date)`;
const POINT = String.raw`(?:(?:\d{1,2}(?:st|nd|rd|th)?\s+)?${MONTH},?\s*(?:\d{1,2}(?:st|nd|rd|th)?,?\s+)?${YEAR}|${SEASON}\s+${YEAR}|q[1-4]\s+${YEAR}|\d{1,2}[/.-](?:19|20)?\d{2}|(?:19|20)\d{2}[/.-]\d{1,2}|(?:19|20)\d{2}|${PRESENT})`;
const SEP = String.raw`\s*(?:-{1,2}|–|—|―|~|→|->|to|till|until|through|thru)\s*`;
const NOTE = String.raw`(?:\(\s*(?:expected|anticipated|ongoing|pursuing|tentative|exp\.?)\s*\)|expected|anticipated|\(\s*[^()]{1,30}\s*\))`;

const RANGE_RE = new RegExp(String.raw`^\(?\s*(${POINT})(?:(?:${SEP}|\s+)(${POINT}))?\s*\)?\s*(${NOTE})?\s*$`, 'i');
const PREFIX_NOTE_RE = new RegExp(String.raw`^(expected|anticipated|graduating|graduation|class of)\s*:?\s*(${POINT})\s*$`, 'i');
const PRESENT_RE = new RegExp(`^${PRESENT}$`, 'i');

export interface DateRange {
  start: string;
  end: string;
  endNote: string;
  current: boolean;
  /** the input as written */
  raw: string;
}

/**
 * Parses a whole cell as a date or date range: "May 2026 - Jul 2026", "2024 - 2028
 * (expected)", "Jan 2024 – Present", "05/2023 to 08/2023", "Summer 2024", "2022".
 * A single date is the end date. Returns null when the text is not only a date.
 */
export function parseDateRange(input: string): DateRange | null {
  const raw = input;
  const s = squash(input);
  if (!s || s.length > 60) return null;
  const pre = PREFIX_NOTE_RE.exec(s);
  if (pre) return { start: '', end: pre[2], endNote: pre[1], current: false, raw };
  const m = RANGE_RE.exec(s);
  if (!m) return null;
  const [, a, b, note = ''] = m;
  // a bare number like "12" or "05-10" is not a date
  if (!/[a-z]/i.test(a) && !/(19|20)\d{2}|['’]\d{2}/.test(a)) return null;
  if (note && /^\(/.test(note) && !/expected|anticipated|ongoing|pursuing|tentative|exp/i.test(note) && !b) return null;
  const start = b ? a.trim() : '';
  const end = (b ?? a).trim();
  return { start, end, endNote: note.trim(), current: PRESENT_RE.test(end), raw };
}

const IN_TEXT_RANGE_RE = new RegExp(String.raw`\(?\s*${POINT}(?:(?:${SEP}|\s+)${POINT})?\s*\)?(?:\s*${NOTE})?`, 'gi');

/**
 * Finds a date range inside a longer text ("Data Science Intern, Acme (May 2025 - Jul 2025)")
 * and returns it with the text around it. Only a date at the start or end of the text, or
 * one in parentheses, counts, so "Smart India Hackathon 2026: team lead" is left alone.
 */
export function extractDateRange(text: string): { date: DateRange; before: string; after: string } | null {
  let best: { date: DateRange; before: string; after: string } | null = null;
  for (const m of text.matchAll(IN_TEXT_RANGE_RE)) {
    const found = m[0].trim();
    const date = parseDateRange(found);
    if (!date) continue;
    const at = m.index! + m[0].indexOf(found);
    const before = text.slice(0, at);
    const after = text.slice(at + found.length);
    const bracketed = /^\(/.test(found) && /\)$/.test(found);
    const atEdge = !after.trim() || /^[\s,;|–—-]*$/.test(after) || !before.trim();
    const separated = /[,|;–—(-]\s*$/.test(before) || !before.trim();
    if ((bracketed || (atEdge && separated)) && (!best || found.length > best.date.raw.length)) {
      best = { date, before: before.replace(/[\s,;|–—(-]+$/, ''), after: after.replace(/^[\s,;|–—)-]+/, '') };
    }
  }
  return best;
}

// ---- header lines ----------------------------------------------------------------------------

const HEADER_SEPS = [' | ', '|', ' — ', ' – ', ' -- ', ' - ', ' • ', ' · '];

/** Splits an entry header on "|", " — ", " – " and " - " (never inside parentheses). */
export function splitHeader(text: string): string[] {
  return splitTopLevel(text, HEADER_SEPS);
}

const ROLE_WORDS = [
  'intern', 'internship', 'engineer', 'engineering intern', 'analyst', 'developer', 'manager', 'lead', 'designer', 'scientist', 'consultant', 'associate',
  'assistant', 'researcher', 'research assistant', 'director', 'officer', 'specialist', 'architect', 'administrator', 'coordinator', 'executive', 'head',
  'founder', 'co-founder', 'cofounder', 'president', 'vice president', 'vp', 'member', 'volunteer', 'trainee', 'fellow', 'teaching assistant',
  'programmer', 'technician', 'tester', 'representative', 'advisor', 'adviser', 'mentor', 'tutor', 'instructor', 'chair', 'chairperson', 'secretary',
  'treasurer', 'captain', 'ambassador', 'contributor', 'maintainer', 'freelancer', 'apprentice', 'cto', 'ceo', 'coo', 'cfo', 'sde', 'swe', 'staff',
  'principal', 'senior', 'junior', 'editor', 'writer', 'organizer', 'organiser', 'coach', 'strategist', 'auditor', 'accountant', 'operator',
];
const ROLE_RE = new RegExp(String.raw`\b(${ROLE_WORDS.map((w) => w.replace(/[-]/g, '\\-')).join('|')})s?\b`, 'i');

/** Does the text read like a job title? (Intern, Engineer, Analyst, Developer, Manager, Lead...) */
export const hasRoleWord = (s: string) => ROLE_RE.test(s);

const AT_RE = /^(.+?)\s+at\s+(.+)$/;

/** "Software Engineer at Google" -> title, company. Only when the left part reads like a title. */
export function splitAt(text: string): [string, string] | null {
  const m = AT_RE.exec(text);
  return m && hasRoleWord(m[1]) && !hasRoleWord(m[2]) ? [m[1].trim(), m[2].trim()] : null;
}

// ---- right-column cells ------------------------------------------------------------------------

const VENUE_RE = /^(submitted|accepted|published|presented|in review|under review|under submission|to appear|in press|preprint|forthcoming|in preparation)\b|\b(conference|journal|proceedings|transactions|symposium|workshop|arxiv|ieee|acm|springer|elsevier|neurips|icml|iclr|acl|emnlp|naacl|cvpr|iccv|eccv|aaai|ijcai|kdd)\b/i;

/** "Submitted in ICDSA 27", "Accepted at NeurIPS 2025", "IEEE Access" */
export const isVenue = (s: string) => VENUE_RE.test(s.trim());

/** A link as written: host + path ("skyqueue-demo.netlify.app", "github.com/x/y"). */
export const isLink = (s: string) => isUrl(s) && !isEmail(s);

const PLACE_RE = /^(remote|hybrid|on-?site|onsite|wfh|work from home)$|^[\p{Lu}][\p{L}.'-]*(?:\s+[\p{Lu}][\p{L}.'-]*)*,\s*[\p{Lu}][\p{L}.'-]*(?:\s+[\p{Lu}(][\p{L}.()'-]*)*$/u;

/** "Chennai, India", "Austin, TX", "Remote" */
const NOT_PLACE_RE = /\b(department|dept|team|division|lab|laboratory|group|university|institute|college|school|company|inc|ltd|llc|pvt|corp|technologies|solutions|services|systems)\b/i;
export const isPlace = (s: string) => PLACE_RE.test(s.trim()) && !hasRoleWord(s) && !NOT_PLACE_RE.test(s) && s.trim().split(/\s+/).length <= 6;

/** Splits "Acme Analytics Pvt Ltd, Bengaluru, India" into the organisation and a trailing place. */
export function splitTrailingPlace(text: string): { org: string; place: string } | null {
  const parts = splitTopLevel(text, [',']);
  if (parts.length < 3) return null;
  const place = parts.slice(-2).join(', ');
  if (!isPlace(place)) return null;
  const at = text.lastIndexOf(parts[parts.length - 2]);
  return { org: text.slice(0, at).replace(/[,\s]+$/, ''), place: text.slice(at).trim() };
}

// ---- education -------------------------------------------------------------------------------

const SCORE_LABELS = String.raw`(?:c\.?g\.?p\.?a|g\.?p\.?a|cpi|sgpa|percentage|percent|grade|score|marks|aggregate)`;
const SCORE_VALUE = String.raw`\d+(?:\.\d+)?\s*(?:\/\s*\d+(?:\.\d+)?|%)?`;
const SCORE_LABEL_FIRST = new RegExp(String.raw`(^|[|,;(]\s*|\s)(${SCORE_LABELS})\s*[:\-–]?\s*(${SCORE_VALUE})\s*\)?`, 'i');
const SCORE_VALUE_FIRST = new RegExp(String.raw`(^|[|,;(]\s*|\s)(${SCORE_VALUE})\s+(${SCORE_LABELS})\b\s*\)?`, 'i');
const PERCENT_ALONE = /(^|[|,;(]\s*)(\d{2,3}(?:\.\d+)?\s*%)\s*\)?\s*$/;

export const DEGREE_RE =
  /\b(b\.?\s?tech|m\.?\s?tech|b\.?\s?e\b|m\.?\s?e\b|b\.?\s?sc|m\.?\s?sc|b\.?\s?s\b|m\.?\s?s\b|b\.?\s?a\b|m\.?\s?a\b|b\.?\s?com|m\.?\s?com|bca|mca|bba|mba|ph\.?\s?d|bachelor|master|doctor|diploma|associate|high school|higher secondary|secondary|senior secondary|class\s+(x|xii|10|12)|10th|12th|ssc|hsc|cbse|icse|a-levels?|o-levels?|ib diploma|b\.?\s?arch|m\.?\s?arch|llb|llm|mbbs|b\.?\s?pharm|m\.?\s?pharm|b\.?\s?ed|m\.?\s?ed|pgdm|undergraduate|postgraduate)/i;
export const INSTITUTION_RE = /\b(university|universit[äé]|institute|institution|college|school|academy|polytechnic|iit|nit|iiit|bits|vit|srm|campus|faculty)\b/i;

export interface DegreeLine {
  degree: string;
  field: string;
  scoreLabel: string;
  score: string;
  /** text that was none of the above (kept for the details list) */
  rest: string[];
  /** the word that joined degree and field ("in"), consumed by the split */
  joiner?: string;
}

/** Pulls a score out of a text: "CGPA: 8.5 / 10" -> label "CGPA", value "8.7 / 10". */
export function extractScore(text: string): { label: string; value: string; before: string; after: string } | null {
  for (const [re, li, vi] of [
    [SCORE_LABEL_FIRST, 2, 3],
    [SCORE_VALUE_FIRST, 3, 2],
  ] as const) {
    const m = re.exec(text);
    if (m) {
      const at = m.index + m[1].length;
      return { label: m[li], value: m[vi].trim(), before: text.slice(0, at).replace(/[\s,;|(]+$/, ''), after: text.slice(m.index + m[0].length).replace(/^[\s,;|)]+/, '') };
    }
  }
  const p = PERCENT_ALONE.exec(text);
  if (p) return { label: '', value: p[2], before: text.slice(0, p.index + p[1].length).replace(/[\s,;|(]+$/, ''), after: '' };
  return null;
}

/**
 * "B.Tech, Computer Science and Engineering (AI and Data Analytics)  |  CGPA: 8.5 / 10"
 *   -> degree "B.Tech", field "Computer Science and Engineering (AI and Data Analytics)",
 *      scoreLabel "CGPA", score "8.7 / 10".
 * The degree is split from the field on the first comma, or on " in ".
 */
export function parseDegreeLine(text: string): DegreeLine {
  const out: DegreeLine = { degree: '', field: '', scoreLabel: '', score: '', rest: [] };
  let t = squash(text);
  const sc = extractScore(t);
  if (sc) {
    out.scoreLabel = sc.label;
    out.score = sc.value;
    t = [sc.before, sc.after].filter(Boolean).join(' | ');
  }
  const parts = splitTopLevel(t, ['|', ';']);
  const main = parts.shift() ?? '';
  out.rest = parts;
  const inSplit = /^(.+?)\s+in\s+(.+)$/i.exec(main);
  const comma = splitTopLevel(main, [',']);
  const dash = splitTopLevel(main, [' – ', ' — ', ' - ']);
  if (inSplit && DEGREE_RE.test(inSplit[1])) {
    out.degree = inSplit[1].trim();
    out.field = inSplit[2].trim();
    out.joiner = 'in';
  } else if (comma.length >= 2 && DEGREE_RE.test(comma[0]) && comma[0].split(/\s+/).length <= 6) {
    out.degree = comma[0];
    out.field = main.slice(main.indexOf(comma[1])).trim();
  } else if (dash.length === 2 && DEGREE_RE.test(dash[0])) {
    out.degree = dash[0];
    out.field = dash[1];
  } else {
    // an abbreviated degree written straight before the field: "B.S. Industrial Engineering"
    const abbr = /^([A-Z][A-Za-z]*(?:\.[A-Za-z]+)*\.?)\s+([A-Z(].*)$/.exec(main.trim());
    if (abbr && abbr[1].length <= 7 && DEGREE_RE.test(abbr[1]) && !/^(bachelor|master|doctor|diploma|associate|class)/i.test(abbr[1])) {
      out.degree = abbr[1];
      out.field = abbr[2].trim();
    } else out.degree = main.trim();
  }
  return out;
}

// ---- skills ----------------------------------------------------------------------------------

const LABEL_RE = /^([^:,()|]{1,48}?)\s*:\s*(.*)$/;

export interface SkillRow {
  label: string;
  items: string[];
}

/** Splits a skills list on commas (and | ; • ·), never inside parentheses. */
export const splitSkillItems = (s: string) => splitTopLevel(s, [',', ';', ' | ', '|', ' • ', '•', ' · ']);

/**
 * "Languages: Python, C++, SQL" -> one labeled row. "Languages: A, B; Tools: C" -> two rows.
 * A line with no label gives one row with an empty label.
 */
export function parseSkillLine(text: string): SkillRow[] {
  const segs = splitTopLevel(text, [';', ' | ']);
  const labeled = segs.filter((s) => LABEL_RE.test(s));
  if (segs.length > 1 && labeled.length === segs.length) {
    return segs.map((s) => {
      const m = LABEL_RE.exec(s)!;
      return { label: m[1].trim(), items: splitSkillItems(m[2]) };
    });
  }
  const m = LABEL_RE.exec(text);
  if (m && !isUrl(m[1])) return [{ label: m[1].trim(), items: splitSkillItems(m[2]) }];
  return [{ label: '', items: splitSkillItems(text) }];
}

// ---- certifications ------------------------------------------------------------------------

const TRAILING_YEAR_RE = /\s*\(\s*((?:[A-Za-z]{3,9}\.?\s+)?(?:19|20)\d{2})\s*\)\s*$/;
const DASH_YEAR_RE = /\s*(?:[,–—-]|\s-\s)\s*((?:[A-Za-z]{3,9}\.?\s+)?(?:19|20)\d{2})\s*$/;

export interface CertItem {
  name: string;
  issuer: string;
  date: string;
}

/**
 * One certification from one segment. The trailing "(YYYY)" stays with this segment.
 * "Issuer: Name (2025)", "Name, Issuer (2026)", "Name – Issuer, 2024", "Name (2026)".
 */
export function parseCertSegment(seg: string): CertItem {
  let t = squash(seg);
  let date = '';
  const y = TRAILING_YEAR_RE.exec(t) ?? DASH_YEAR_RE.exec(t);
  if (y) {
    date = y[1];
    t = t.slice(0, y.index).trim();
  }
  const label = LABEL_RE.exec(t);
  if (label && label[1].split(/\s+/).length <= 4 && label[2]) return { name: label[2].trim(), issuer: label[1].trim(), date };
  const dash = splitTopLevel(t, [' – ', ' — ', ' - ']);
  if (dash.length === 2) return { name: dash[0], issuer: dash[1], date };
  const comma = splitTopLevel(t, [',']);
  if (comma.length >= 2) {
    const issuer = comma[comma.length - 1];
    if (/^[\p{Lu}\d]/u.test(issuer) && issuer.split(/\s+/).length <= 6) return { name: t.slice(0, t.lastIndexOf(issuer)).replace(/[,\s]+$/, ''), issuer, date };
  }
  return { name: t, issuer: '', date };
}

/** A certifications line: one item per "|" segment. Years never move between items. */
export function parseCertLine(text: string): CertItem[] {
  return splitTopLevel(text, ['|', ' • ', ' · ']).map(parseCertSegment).filter((c) => c.name || c.issuer);
}

/** "Tech: Python, SQL" / "Technologies used - X" -> the list without its label. */
const TECH_LABEL_RE = /^(tech(?:nologies|nology)?(?:\s+(?:stack|used))?|tools(?:\s+used)?|stack|built\s+with|skills(?:\s+used)?|languages)\s*[:\-–]\s*/i;
export function techLabel(text: string): { label: string; list: string } | null {
  const m = TECH_LABEL_RE.exec(text);
  return m ? { label: m[0].replace(/[\s:\-–]+$/, ''), list: text.slice(m[0].length) } : null;
}

/** A comma list of short items: "Python, FastAPI, React". */
export function looksLikeTechList(text: string): boolean {
  const items = splitSkillItems(text);
  return items.length >= 2 && items.every((i) => i.split(/\s+/).length <= 5) && !/[.!?]$/.test(text.trim());
}
