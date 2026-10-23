/** Text utilities shared by every analyzer. Pure functions, no I/O. */

export const STOPWORDS = new Set(
  `a an the and or but if then else of to in on at by for with from into onto over under about as is are was were be been being
  this that these those it its we our you your they their i me my he she his her them us will would can could should may might must
  shall do does did done have has had having not no nor so than too very just also such via per across within without through
  using use used etc including include includes eg ie other others more most less least any all each every both either neither
  new work working worked strong good great excellent ability able experience experienced years year plus preferred required
  requirements responsibilities role team teams candidate candidates looking join company knowledge understanding skills skill
  familiarity familiar proficiency proficient hands-on solid well related relevant field degree similar etc ideal opportunity`
    .split(/\s+/)
    .filter(Boolean),
);

export function normalizeWhitespace(s: string): string {
  return s.replace(/[\u00A0\u2000-\u200B\u202F\u205F\u3000]/g, ' ').replace(/[ \t]+/g, ' ').trim();
}

/** Strips control characters and normalises unicode; used on all untrusted text. */
export function sanitizeText(s: string, maxLength = 100_000): string {
  return s
    .normalize('NFKC')
    .replace(/\r\n?/g, '\n')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .slice(0, maxLength);
}

export function words(s: string): string[] {
  return s.toLowerCase().match(/[a-z0-9][a-z0-9+#.\-/]*[a-z0-9+#]|[a-z0-9]/g) ?? [];
}

export function stem(w: string): string {
  return w
    .replace(/(ies)$/, 'y')
    .replace(/(ing|ed|es|s)$/, '')
    .replace(/(ation|ment)$/, '');
}

export function contentTokens(s: string): string[] {
  return words(s)
    .filter((w) => w.length > 2 && !STOPWORDS.has(w) && !/^\d+$/.test(w))
    .map(stem);
}

export function jaccard(a: Iterable<string>, b: Iterable<string>): number {
  const A = new Set(a);
  const B = new Set(b);
  if (A.size === 0 || B.size === 0) return 0;
  let inter = 0;
  for (const x of A) if (B.has(x)) inter++;
  return inter / (A.size + B.size - inter);
}

/** Share of `needle` tokens present in `haystack` (directional overlap). */
export function coverage(needle: Iterable<string>, haystack: Iterable<string>): number {
  const N = new Set(needle);
  const H = new Set(haystack);
  if (N.size === 0) return 0;
  let hit = 0;
  for (const x of N) if (H.has(x)) hit++;
  return hit / N.size;
}

// ---------------------------------------------------------------------------
// Metrics / quantification
// ---------------------------------------------------------------------------

const METRIC_RE =
  /(?:[₹$€£]\s?\d[\d,]*(?:\.\d+)?\s?(?:k|m|mn|b|bn|l|lakh|lakhs|cr|crore|crores|million|billion)?\b)|(?:\b\d+(?:\.\d+)?\s?%)|(?:\b\d+(?:\.\d+)?\s?x\b)|(?:\b\d[\d,]*(?:\.\d+)?\s?(?:k|m|million|billion|lakh|lakhs|crore|crores)?\+?\s+(?:users|customers|clients|records|rows|datasets|students|people|members|requests|transactions|images|documents|files|downloads|visitors|employees|engineers|stores|projects|apis|endpoints|models|features|hours|days|weeks|minutes|seconds|ms|queries|teams|countries|cities|sites|tickets|reports|dashboards|samples|participants|attendees|applications)\b)|(?:\b\d+(?:\.\d+)?\s?(?:ms|s|sec|seconds|minutes|hrs|hours|gb|tb|mb)\b)|(?:\btop\s\d+%?)|(?:\b\d{2,}[\d,]*\+?)/gi;

/** Returns measurable evidence fragments in a sentence (percentages, multipliers, counts, currency, time). */
export function extractMetrics(s: string): string[] {
  const out: string[] = [];
  const stripped = s.replace(/\b(19|20)\d{2}\b/g, ' '); // years are not metrics
  for (const m of stripped.matchAll(METRIC_RE)) out.push(m[0].trim());
  return [...new Set(out)];
}

/** Every bare number in a string (used by TruthGuard to detect invented figures). */
export function extractNumbers(s: string): string[] {
  return (s.match(/\d+(?:[.,]\d+)*/g) ?? []).map((n) => n.replace(/,/g, ''));
}

// ---------------------------------------------------------------------------
// Verbs & weak phrasing
// ---------------------------------------------------------------------------

export const WEAK_PHRASES: Record<string, string[]> = {
  'worked on': ['Developed', 'Built', 'Implemented'],
  'helped with': ['Contributed to', 'Supported'],
  'helped': ['Contributed to', 'Supported'],
  'responsible for': ['Managed', 'Owned', 'Maintained'],
  'involved in': ['Contributed to', 'Participated in delivering'],
  'participated in': ['Contributed to'],
  'assisted with': ['Supported', 'Contributed to'],
  'assisted in': ['Supported', 'Contributed to'],
  'tasked with': ['Delivered', 'Executed'],
  'duties included': ['Delivered', 'Handled'],
  'was part of': ['Contributed to'],
  'did': ['Completed', 'Delivered'],
  'made': ['Created', 'Built'],
  'handled': ['Managed', 'Processed', 'Resolved'],
  'worked with': ['Collaborated with', 'Used'],
  'got': ['Achieved', 'Earned'],
  'tried to': ['Worked to'],
  'learned': ['Applied', 'Gained hands-on experience with'],
};

export const STRONG_VERBS = new Set(
  `accelerated achieved administered advised analyzed analysed architected assembled audited authored automated benchmarked built calculated
  championed classified coached collaborated compiled completed composed computed conceived conducted configured consolidated constructed
  contributed converted coordinated created curated debugged decreased defined delivered deployed designed detected developed devised
  diagnosed directed discovered documented drafted drove earned eliminated enabled engineered enhanced established evaluated executed
  expanded expedited experimented extracted fabricated facilitated forecasted formulated founded generated guided identified implemented
  improved increased initiated innovated inspected installed instituted integrated introduced investigated launched led leveraged maintained
  managed mapped maximized measured mentored migrated minimized modeled modelled modernized monitored negotiated optimized orchestrated
  organized overhauled oversaw partnered performed piloted planned predicted prepared presented prioritized processed produced profiled
  programmed prototyped published queried ranked rebuilt reconciled redesigned reduced refactored refined remodeled reorganized replaced
  reported researched resolved restructured revamped reviewed scaled scheduled scoped scripted secured shipped simplified simulated
  solved spearheaded standardized streamlined strengthened structured supervised supported surveyed synthesized taught tested trained
  transformed translated troubleshot tuned unified upgraded validated visualized won wrote`
    .split(/\s+/)
    .filter(Boolean),
);

/** Verbs that claim leadership/scope; TruthGuard flags these if introduced by a rewrite. */
export const SCOPE_ESCALATION = [
  'led', 'managed', 'spearheaded', 'directed', 'headed', 'owned', 'oversaw', 'supervised',
  'mentored', 'architected', 'founded', 'pioneered', 'championed', 'team of', 'cross-functional team', 'single-handedly',
  'end-to-end ownership', 'company-wide', 'organization-wide', 'enterprise-wide', 'production', 'at scale', 'millions',
];

export function firstWord(s: string): string {
  return (s.trim().replace(/^[•\-*▪◦●·–—>\s]+/, '').split(/\s+/)[0] ?? '').toLowerCase().replace(/[^a-z-]/g, '');
}

export function findWeakPhrase(s: string): string | undefined {
  const lower = ' ' + s.toLowerCase().replace(/^[•\-*▪◦●·–—>\s]+/, '') + ' ';
  // only judge the opening of the bullet (first 5 words) — that's where weak framing hurts
  const opening = lower.split(/\s+/).slice(0, 6).join(' ') + ' ';
  const phrases = Object.keys(WEAK_PHRASES).sort((a, b) => b.length - a.length);
  return phrases.find((p) => new RegExp(`(^|\\s)${p}(\\s|$)`).test(opening));
}

export const FIRST_PERSON_RE = /\b(i|me|my|myself|we|our)\b/i;
export const PASSIVE_RE = /\b(was|were|been|being|is|are)\s+\w+(ed|en)\b/i;

// ---------------------------------------------------------------------------
// Dates
// ---------------------------------------------------------------------------

const MONTHS: Record<string, number> = {
  jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, sept: 8, oct: 9, nov: 10, dec: 11,
  spring: 2, summer: 5, fall: 8, autumn: 8, winter: 11,
};

/** Parses loose resume dates ("Jan 2023", "2023-01", "03/2022", "2021", "Present"). Returns a month index (y*12+m). */
export function parseLooseDate(s: string, now = new Date()): number | null {
  const t = s.trim().toLowerCase();
  if (!t) return null;
  if (/^(present|current|now|ongoing|till date|to date|today)$/.test(t)) return now.getFullYear() * 12 + now.getMonth();
  let m = t.match(/^([a-z]+)\.?\s*,?\s*'?(\d{2,4})$/);
  if (m) {
    const mon = MONTHS[m[1]] ?? MONTHS[m[1].slice(0, 4)] ?? MONTHS[m[1].slice(0, 3)];
    if (mon !== undefined) {
      let y = Number(m[2]);
      if (y < 100) y += 2000;
      return y * 12 + mon;
    }
  }
  m = t.match(/^(\d{4})[-/.](\d{1,2})$/);
  if (m) return Number(m[1]) * 12 + Math.min(11, Number(m[2]) - 1);
  m = t.match(/^(\d{1,2})[-/.](\d{4})$/);
  if (m) return Number(m[2]) * 12 + Math.min(11, Number(m[1]) - 1);
  m = t.match(/^(\d{4})$/);
  if (m) return Number(m[1]) * 12;
  return null;
}

export const DATE_TOKEN =
  "(?:(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\\.?\\s*,?\\s*'?\\d{2,4}|(?:spring|summer|fall|autumn|winter)\\s+\\d{4}|\\d{1,2}[/.-]\\d{4}|\\d{4}[/.-]\\d{1,2}|\\d{4})";
export const DATE_RANGE_RE = new RegExp(
  `(${DATE_TOKEN})\\s*(?:-|–|—|to|until|till)\\s*(${DATE_TOKEN}|present|current|now|ongoing|till date|to date)`,
  'i',
);

/** Total months between two loose dates (inclusive), or 0 if unparseable. */
export function monthsBetween(start: string, end: string, current = false, now = new Date()): number {
  const s = parseLooseDate(start, now);
  const e = current ? now.getFullYear() * 12 + now.getMonth() : parseLooseDate(end || 'present', now);
  if (s === null || e === null || e < s) return 0;
  return e - s + 1;
}

/** Merges overlapping ranges to compute total experience in years. */
export function totalYears(ranges: Array<{ start: string; end: string; current?: boolean }>, now = new Date()): number {
  const spans: Array<[number, number]> = [];
  for (const r of ranges) {
    const s = parseLooseDate(r.start, now);
    const e = r.current ? now.getFullYear() * 12 + now.getMonth() : parseLooseDate(r.end || 'present', now);
    if (s !== null && e !== null && e >= s) spans.push([s, e]);
  }
  spans.sort((a, b) => a[0] - b[0]);
  let total = 0;
  let cur: [number, number] | null = null;
  for (const sp of spans) {
    if (!cur) cur = [...sp];
    else if (sp[0] <= cur[1] + 1) cur[1] = Math.max(cur[1], sp[1]);
    else { total += cur[1] - cur[0] + 1; cur = [...sp]; }
  }
  if (cur) total += cur[1] - cur[0] + 1;
  return Math.round((total / 12) * 10) / 10;
}

export function titleCase(s: string): string {
  return s.replace(/\w\S*/g, (w) => (w.length <= 3 && w === w.toUpperCase() ? w : w[0].toUpperCase() + w.slice(1).toLowerCase()));
}

export function clamp(n: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, n));
}

export function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

export function pct(n: number): number {
  return Math.round(clamp(n, 0, 1) * 100);
}
