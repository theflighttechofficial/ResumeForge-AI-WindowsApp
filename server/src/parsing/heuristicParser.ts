import {
  DATE_RANGE_RE,
  DATE_TOKEN,
  emptyResume,
  findTerms,
  newId,
  skillBucket,
  STRONG_VERBS,
  type Education,
  type Experience,
  type Project,
  type ResumeDocument,
  type SectionKey,
  type Skills,
} from '@resumeforge/shared';

/**
 * Deterministic resume text → structured ResumeDocument parser.
 * Works without any AI provider; the AI parser (when configured) refines this draft,
 * and its output is verified against the source text.
 */

type Bucket = SectionKey | 'ignore' | 'contact';

const HEADINGS: Array<[Bucket, string[]]> = [
  ['summary', ['summary', 'professional summary', 'profile', 'professional profile', 'about me', 'about', 'objective', 'career objective', 'career summary', 'overview', 'personal statement']],
  ['experience', ['experience', 'work experience', 'professional experience', 'employment history', 'work history', 'employment', 'relevant experience', 'experience & internships', 'industry experience']],
  ['internships', ['internships', 'internship', 'internship experience', 'industrial training', 'internships & training']],
  ['research', ['research', 'research experience', 'research projects', 'research work']],
  ['hackathons', ['hackathons', 'hackathons & competitions', 'competitions', 'hackathon', 'competitions & hackathons', 'coding competitions']],
  ['openSource', ['open source', 'open source contributions', 'open-source', 'open-source contributions', 'oss contributions']],
  ['leadership', ['leadership', 'leadership experience', 'positions of responsibility', 'leadership & activities', 'leadership roles']],
  ['coursework', ['relevant coursework', 'coursework', 'key coursework', 'relevant courses']],
  ['education', ['education', 'academic background', 'academics', 'educational qualifications', 'education & qualifications', 'academic qualifications', 'educational background']],
  ['skills', ['skills', 'technical skills', 'core competencies', 'key skills', 'skills & tools', 'skills and tools', 'technologies', 'tech stack', 'competencies', 'skill set', 'skillset', 'areas of expertise', 'technical proficiencies', 'tools & technologies', 'tools and technologies', 'core skills']],
  ['projects', ['projects', 'academic projects', 'personal projects', 'key projects', 'selected projects', 'project experience', 'major projects', 'notable projects']],
  ['certifications', ['certifications', 'certificates', 'licenses & certifications', 'licenses and certifications', 'courses', 'certifications & courses', 'training', 'courses & certifications', 'online courses']],
  ['achievements', ['achievements', 'awards', 'honors', 'honours', 'accomplishments', 'awards & achievements', 'honors & awards', 'awards and achievements', 'achievements & awards']],
  ['publications', ['publications', 'papers', 'research publications', 'research & publications', 'research papers']],
  ['volunteering', ['volunteer experience', 'volunteering', 'volunteer', 'extracurricular', 'extracurricular activities', 'activities', 'community service']],
  ['contact', ['contact', 'contact information', 'contact details', 'personal details', 'personal information', 'get in touch', 'contact me']],
  ['ignore', ['languages', 'interests', 'hobbies', 'references', 'declaration', 'hobbies & interests', 'spoken languages']],
];

const HEADING_MAP = new Map<string, Bucket>();
for (const [b, names] of HEADINGS) for (const n of names) HEADING_MAP.set(n, b);

const BULLET_RE = /^\s*(?:[•●▪◦‣∙·*\-–—>➢➤►✓✔]|\d+[.)])\s+/;
const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;
const PHONE_RE = /(?:\+?\d{1,3}[\s.-]?)?(?:\(?\d{2,5}\)?[\s.-]?)\d{3,5}[\s.-]?\d{3,5}/;
const LINKEDIN_RE = /(?:https?:\/\/)?(?:[a-z]{2,3}\.)?linkedin\.com\/in\/[A-Za-z0-9_%-]+\/?/i;
const GITHUB_RE = /(?:https?:\/\/)?(?:www\.)?github\.com\/[A-Za-z0-9_-]+\/?/i;
const URL_RE = /(?:https?:\/\/|www\.)[^\s|,]+|\b[a-z0-9-]+\.(?:dev|io|me|com|in|app|site|tech|xyz|net|org)(?:\/[^\s|,]*)?\b/i;
const ROLE_WORDS = /\b(engineer|developer|intern|analyst|manager|scientist|consultant|designer|lead|associate|assistant|specialist|architect|researcher|trainee|officer|executive|coordinator|head|director|administrator|teacher|tutor|volunteer|member|fellow|founder|co-founder|president|secretary|programmer|technician|representative|student)\b/i;
const INSTITUTION_RE = /\b(university|college|institute|school|academy|iit|nit|iiit|bits|vidyalaya|polytechnic|campus)\b/i;
const DEGREE_RE = /\b(b\.?\s?tech|m\.?\s?tech|b\.?\s?e\b|m\.?\s?e\b|b\.?\s?sc|m\.?\s?sc|b\.?\s?s\b|m\.?\s?s\b|b\.?\s?a\b|m\.?\s?a\b|bca|mca|mba|bba|ph\.?\s?d|bachelor(?:'s)?(?: of [a-z]+)?|master(?:'s)?(?: of [a-z]+)?|diploma|associate(?:'s)? degree|high school|higher secondary|senior secondary|class (?:x|xii|10|12)|12th|10th|hsc|ssc)\b/i;
const GPA_RE = /\b(?:c?gpa|cpi|sgpa|percentage|score|grade)\s*[:\-–]?\s*(\d{1,2}(?:\.\d{1,2})?\s*(?:\/\s*\d{1,3}(?:\.\d)?)?\s*%?)/i;
const LOCATION_RE = /^(remote|hybrid|on-?site|[A-Z][A-Za-z .'-]{1,30},\s*[A-Z][A-Za-z .'-]{1,30}(?:,\s*[A-Z][A-Za-z .'-]{1,30})?)$/;

const ORG_WORDS = /\b(inc|ltd|llc|llp|corp|corporation|pvt|private|limited|technologies|technology|solutions|labs|systems|software|services|group|company|co|university|college|institute|school)\b/i;
const isLocation = (p: string) => LOCATION_RE.test(p.trim()) && !ROLE_WORDS.test(p) && !ORG_WORDS.test(p);

export interface HeuristicParseResult {
  document: ResumeDocument;
  headings: { standard: string[]; nonStandard: string[] };
  sectionsFound: Partial<Record<SectionKey, number>>;
  warnings: string[];
}

function normHeading(line: string): string {
  return line.toLowerCase().replace(/[:|]+$/, '').replace(/[^a-z&\s]/g, ' ').replace(/\s+/g, ' ').trim();
}

/** Words that only qualify a heading ("My Key Projects" → "projects"). */
const HEADING_FILLER = new Set(['my', 'key', 'selected', 'relevant', 'professional', 'other', 'additional', 'notable', 'major', 'recent', 'select', 'featured', 'personal', 'technical', 'core', 'academic', 'and', '&', 'the', 'of']);

/** Keyword stems for headings that are not in the dictionary ("Career History", "Toolkit"). Order matters. */
const HEADING_KEYWORDS: Array<[Bucket, RegExp]> = [
  ['ignore', /\b(spoken languages?|languages? known|interests?|hobb(?:y|ies)|references?|declaration|personal interests?)\b/],
  ['internships', /\bintern(?:ship)?s?\b/],
  ['openSource', /\bopen[ -]?source\b/],
  ['hackathons', /\b(hackathons?|competitions?|contests?)\b/],
  ['publications', /\b(publications?|papers?|patents?|articles?|talks?|presentations?|conferences?)\b/],
  ['research', /\bresearch\b/],
  ['coursework', /\bcourse ?work\b/],
  ['certifications', /\b(certifications?|certificates?|licen[cs]es?|credentials?|trainings?|courses?|moocs?)\b/],
  ['achievements', /\b(awards?|honou?rs?|achievements?|accomplishments?|recognitions?|scholarships?|distinctions?)\b/],
  ['volunteering', /\b(volunteer\w*|community|social work|extra ?curricular|activities|ngo)\b/],
  ['leadership', /\b(leadership|responsibilit\w*|positions? held)\b/],
  ['education', /\b(education\w*|academics?|qualifications?|schooling|degrees?|studies)\b/],
  ['skills', /\b(skills?|competenc\w*|expertise|proficienc\w*|technolog\w*|toolkit|tools|stack|strengths?|capabilities)\b/],
  ['projects', /\b(projects?|portfolio|case studies|work samples)\b/],
  ['experience', /\b(experience|employment|work history|career|jobs?|professional background|positions?)\b/],
  ['summary', /\b(summary|profile|objective|about|introduction|bio)\b/],
];

/** Heading-styled: short, no digits or sentence punctuation, every word capitalised (or all caps). */
function headingStyled(t: string): boolean {
  if (/[\d,.;!?@]/.test(t.replace(/[:|]+$/, '')) || /[–—-]\s*$/.test(t) || ROLE_WORDS.test(t)) return false;
  const words = t.replace(/[:|]+$/, '').split(/\s+/).filter((w) => /[A-Za-z]/.test(w));
  return words.length >= 1 && words.length <= 4 && /^[A-Z]/.test(words[0]) && words.every((w) => /^[A-Z&(]/.test(w) || HEADING_FILLER.has(w.toLowerCase()));
}

function headingOf(line: string): Bucket | null {
  const t = line.trim();
  if (!t || t.length > 45 || BULLET_RE.test(t) || EMAIL_RE.test(t)) return null;
  const n = normHeading(t);
  if (!n || n.split(' ').length > 5) return null;
  const exact = HEADING_MAP.get(n);
  if (exact) return exact;
  const core = n.split(' ').filter((w) => !HEADING_FILLER.has(w)).join(' ');
  if (core && n.split(' ').length <= 4 && HEADING_MAP.has(core)) return HEADING_MAP.get(core)!;
  if (!headingStyled(t)) return null;
  for (const [bucket, re] of HEADING_KEYWORDS) if (re.test(n)) return bucket;
  return null;
}

/** "SKILLS: Python, SQL" — a known heading with its content on the same line. */
function inlineHeading(line: string): { bucket: Bucket; rest: string } | null {
  const m = line.trim().match(/^([A-Za-z][A-Za-z &/]{2,40}?)\s*[:–—]\s+(\S.*)$/);
  if (!m) return null;
  const bucket = HEADING_MAP.get(normHeading(m[1]));
  return bucket ? { bucket, rest: m[2] } : null;
}

const CERT_WORDS = /\b(certified|certification|certificate|coursera|udemy|edx|nptel|linkedin learning|credential|license[d]?)\b/i;
const AWARD_WORDS = /\b(award(?:ed)?|winner|won|rank(?:ed)?|prize|medal|scholarship|honou?r(?:ed)?|1st|2nd|3rd|first place|finalist|topper|dean'?s list)\b/i;

const SECTION_LABEL: Partial<Record<SectionKey, string>> = {
  summary: 'the summary', experience: 'experience', education: 'education', skills: 'skills',
  projects: 'projects', certifications: 'certifications', achievements: 'achievements',
};

/** Guesses what an unrecognised section holds from its content. */
function classifyContent(lines: string[]): Bucket | null {
  const body = lines.map(stripBullet).filter(Boolean);
  if (!body.length) return null;
  const n = body.length;
  const share = (re: RegExp) => body.filter((l) => re.test(l)).length / n;
  const dated = lines.filter((l) => DATE_RANGE_RE.test(l)).length;
  const bullets = lines.filter(isBullet).length;
  if (share(DEGREE_RE) + share(INSTITUTION_RE) >= 0.4 && bullets <= 2) return 'education';
  if (share(CERT_WORDS) >= 0.5) return 'certifications';
  if (share(AWARD_WORDS) >= 0.5) return 'achievements';
  const items = body.flatMap(splitSkills);
  const known = items.filter((x) => findTerms(x).size > 0).length;
  if (items.length >= 3 && known / items.length >= 0.5 && !body.some(looksLikeSentence)) return 'skills';
  if (dated && (bullets || body.some(looksLikeSentence))) return 'experience';
  if ((bullets || body.some(looksLikeSentence)) && (share(URL_RE) > 0 || findTerms(body.join('\n')).size >= 2)) return 'projects';
  if (!bullets && body.join(' ').split(/\s+/).length >= 15) return 'summary';
  return null;
}

/** A heading-looking line not in our dictionary (e.g. "MY JOURNEY") — reported as non-standard. */
function looksLikeUnknownHeading(line: string, next: string | undefined): boolean {
  const t = line.trim();
  if (t.length < 3 || t.length > 32 || BULLET_RE.test(t) || /\d/.test(t) || EMAIL_RE.test(t) || URL_RE.test(t)) return false;
  const letters = t.replace(/[^A-Za-z]/g, '');
  if (letters.length < 3) return false;
  const isUpper = letters === letters.toUpperCase();
  return isUpper && t.split(/\s+/).length <= 4 && Boolean(next && next.trim());
}

const COURSEWORK_LINE_RE = /^(relevant\s+|key\s+)?course(work|s)\s*[:\-–]\s*(.+)$/i;
const splitCourses = (s: string) => s.split(/\s*[,;|•]\s*/).map((c) => c.trim().replace(/\.$/, '')).filter((c) => c.length > 1 && c.length <= 120);

const stripBullet = (s: string) => s.replace(BULLET_RE, '').trim();
const isBullet = (s: string) => BULLET_RE.test(s);

/** Tidies what is left of a line after a date was cut out of it. */
function cleanRest(s: string): string {
  return s
    .replace(/\(\s*\)|\[\s*\]/g, ' ')
    .replace(/\(\s*$/, ' ')
    .replace(/(\s*[|,;•·–—-])+\s*$/, '')
    .replace(/^\s*[|,;•·–—-]+\s*/, '')
    .replace(/\s{4,}/g, '   ')
    .trim();
}

function extractDates(line: string): { start: string; end: string; current: boolean; rest: string } | null {
  const m = line.match(DATE_RANGE_RE);
  if (m) {
    const end = m[2];
    const current = /present|current|now|ongoing|till date|to date/i.test(end);
    const tidy = (s: string) => s.replace(/\s+/g, ' ').replace(/^(\w)/, (c) => c.toUpperCase()).trim();
    const rest = cleanRest(line.replace(m[0], '   '));
    return { start: tidy(m[1]), end: current ? 'Present' : tidy(end), current, rest };
  }
  const single = line.match(/\b((?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s+\d{4}|(?:19|20)\d{2})\s*\)?\s*$/i);
  if (single) return { start: '', end: single[1], current: false, rest: cleanRest(line.slice(0, single.index)) };
  return null;
}

function splitParts(s: string): string[] {
  const strong = s.split(/\s{3,}|\s*;\s+|\s+[|•·]\s+|\s+[–—]\s+|\s+-\s+|\s+at\s+/).map((x) => x.trim()).filter(Boolean);
  // split on commas, but keep a trailing "City, Country" together
  return strong
    .flatMap((p) => {
      if (isLocation(p)) return [p];
      const pieces = p.split(/,\s+(?=[A-Z])/);
      if (pieces.length >= 3) {
        const tail = `${pieces[pieces.length - 2]}, ${pieces[pieces.length - 1]}`;
        if (isLocation(tail)) return [...pieces.slice(0, -2), tail];
      }
      return pieces;
    })
    .map((x) => x.trim())
    .filter(Boolean);
}

function assignHeader(entry: { role: string; company: string; location: string }, text: string) {
  const parts = splitParts(text);
  for (const p of parts) {
    if (!entry.location && isLocation(p)) { entry.location = p; continue; }
    if (!entry.role && ROLE_WORDS.test(p)) { entry.role = p; continue; }
    if (!entry.company) { entry.company = p; continue; }
    if (!entry.role) { entry.role = p; continue; }
    if (!entry.location) entry.location = p;
  }
}

function looksLikeSentence(s: string): boolean {
  if (/\s[|•]\s/.test(s) && !/[.!?]$/.test(s.trim())) return false; // "Role | Company | Place" is a header
  const w = s.split(/\s+/);
  const first = w[0]?.toLowerCase().replace(/[^a-z]/g, '') ?? '';
  return w.length >= 7 || STRONG_VERBS.has(first) || /^(worked|helped|responsible|assisted|participated|involved|handled|made|did)\b/i.test(s);
}

function parseExperience(lines: string[]): Experience[] {
  const out: Experience[] = [];
  let cur: Experience | null = null;
  const start = () => {
    cur = { id: newId('exp'), company: '', role: '', location: '', startDate: '', endDate: '', current: false, subtitle: '', endNote: '', venue: '', bullets: [] };
    out.push(cur);
    return cur;
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    if (isBullet(line)) {
      (cur ?? start()).bullets.push(stripBullet(line));
      continue;
    }
    const dates = extractDates(line);
    const c = cur as Experience | null;
    // "Role | Company | Place" followed by a line that is only dates → a new entry's header
    const nextDates = lines[i + 1] ? extractDates(lines[i + 1].trim()) : null;
    if (!dates && nextDates && !nextDates.rest && !/[.!?]$/.test(line) && line.split(/\s+/).length <= 14 && !(c && c.bullets.length === 0 && !c.startDate && !c.endDate)) {
      const e = start();
      assignHeader(e, line);
      continue;
    }
    if (dates) {
      const e = !c || c.bullets.length > 0 || (c.startDate || c.endDate) ? start() : c;
      e.startDate = dates.start;
      e.endDate = dates.end;
      e.current = dates.current;
      if (dates.rest) assignHeader(e, dates.rest);
      continue;
    }
    if (c && c.bullets.length === 0 && !c.location && isLocation(line)) {
      c.location = line;
      continue;
    }
    if (c && c.bullets.length > 0 && looksLikeSentence(line)) {
      // continuation of a wrapped bullet, or a bullet without a glyph
      if (/^[a-z(]/.test(line)) c.bullets[c.bullets.length - 1] += ' ' + line;
      else c.bullets.push(line);
      continue;
    }
    if (c && c.bullets.length === 0 && (!c.role || !c.company) && line.split(/\s+/).length <= 12) {
      assignHeader(c, line);
      continue;
    }
    if (c && c.bullets.length === 0 && looksLikeSentence(line)) { c.bullets.push(line); continue; }
    const e = start();
    assignHeader(e, line);
  }
  return out.filter((e) => e.company || e.role || e.bullets.length);
}

function parseEducation(lines: string[]): Education[] {
  const out: Education[] = [];
  let cur: Education | null = null;
  const start = () => {
    cur = { id: newId('edu'), institution: '', degree: '', field: '', location: '', startDate: '', endDate: '', gpa: '', scoreLabel: '', endNote: '', details: [] };
    out.push(cur);
    return cur;
  };
  for (const raw of lines) {
    let line = raw.trim();
    if (!line) continue;
    const c = cur as Education | null;
    if (isBullet(line)) {
      const t = stripBullet(line);
      const g = t.match(GPA_RE);
      if (g && c && !c.gpa) c.gpa = g[1].replace(/\s+/g, '');
      else (c ?? start()).details.push(t);
      continue;
    }
    const gpa = line.match(GPA_RE);
    const dates = extractDates(line);
    if (dates) line = dates.rest;
    if (gpa) line = cleanRest(line.replace(gpa[0], ' '));
    const hasInst = INSTITUTION_RE.test(line);
    const deg = line.match(DEGREE_RE);
    let e = c;
    if (!e || (hasInst && e.institution) || (deg && e.degree)) e = start();
    for (const part of splitParts(line)) {
      if (INSTITUTION_RE.test(part) && !e.institution) e.institution = part;
      else if (DEGREE_RE.test(part) && !e.degree) {
        const m = part.match(/^(.*?)\s+(?:in|of)\s+(.+)$/i);
        if (m && DEGREE_RE.test(m[1])) { e.degree = m[1].trim(); e.field = m[2].trim(); }
        else e.degree = part;
      } else if (isLocation(part) && !e.location) e.location = part;
      else if (!e.field && e.degree && part.split(/\s+/).length <= 6) e.field = part;
      else if (!e.institution) e.institution = part;
    }
    if (dates) { e.startDate = dates.start; e.endDate = dates.end; }
    if (gpa && !e.gpa) e.gpa = gpa[1].replace(/\s+/g, '');
  }
  return out.filter((e) => e.institution || e.degree);
}

const SKILL_LABELS: Array<[RegExp, 'technical' | 'tools' | 'softSkills']> = [
  [/soft|interpersonal|personal|professional skills/i, 'softSkills'],
  [/tool|platform|software|cloud|devops|ide|environment|database|db/i, 'tools'],
  [/language|framework|librar|technical|programming|technolog|web|data|ml|ai|backend|frontend|stack|core|concept/i, 'technical'],
];

function splitSkills(s: string): string[] {
  return s
    .split(/\s*[,|•;·]\s*|\s+\/\s+|\s{3,}/)
    .map((x) => x.replace(/^(and|&)\s+/i, '').replace(/[.]$/, '').trim())
    .filter((x) => x.length >= 1 && x.length <= 40 && !/^(and|etc)$/i.test(x));
}

function parseSkills(lines: string[]): ResumeDocument['skills'] {
  const skills = { categories: [] as Skills['categories'], technical: [] as string[], tools: [] as string[], softSkills: [] as string[] };
  const add = (bucket: 'technical' | 'tools' | 'softSkills', name: string) => {
    if (![...skills.technical, ...skills.tools, ...skills.softSkills].some((s) => s.toLowerCase() === name.toLowerCase())) skills[bucket].push(name);
  };
  // "Languages: A, B; Frameworks: C, D" → one labelled segment each
  const segments = lines.flatMap((raw) => stripBullet(raw).split(/\s*;\s*(?=[A-Z][A-Za-z &/+-]{1,40}?\s*:)/));
  let pendingLabel: string | null = null;
  for (const line of segments) {
    if (!line) continue;
    // a label on its own line ("Frameworks") applies to the next line
    if (!/[,:;|]/.test(line) && line.split(/\s+/).length <= 3 && SKILL_LABELS.some(([re]) => re.test(line)) && findTerms(line).size === 0) {
      pendingLabel = line;
      continue;
    }
    const m = line.match(/^([A-Za-z][A-Za-z &/+-]{1,40}?)\s*[:–—-]\s+(.+)$/) ?? (pendingLabel ? [line, pendingLabel, line] : null);
    pendingLabel = null;
    let forced: keyof typeof skills | null = null;
    let body = line;
    if (m) {
      body = m[2];
      for (const [re, b] of SKILL_LABELS) if (re.test(m[1])) { forced = b; break; }
    }
    for (const item of splitSkills(body)) {
      const term = findTerms(item);
      const first = term.values().next().value;
      const bucket = forced ?? (first ? skillBucket(first.term.category) : 'technical');
      add(bucket, item);
    }
  }
  return skills;
}

function parseProjects(lines: string[]): Project[] {
  const out: Project[] = [];
  let cur: Project | null = null;
  const start = (name: string) => {
    cur = { id: newId('proj'), name, description: '', technologies: [], link: '', context: '', bullets: [] };
    out.push(cur);
    return cur;
  };
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    const c = cur as Project | null;
    const techLine = line.match(/^(?:tech(?:nologies|nology| stack)?|stack|tools|built with)\s*[:–—-]\s*(.+)$/i);
    if (techLine && c) { c.technologies.push(...splitSkills(techLine[1])); continue; }
    const url = line.match(GITHUB_RE)?.[0] ?? line.match(URL_RE)?.[0];
    // an unlabeled technology list right under the title: "Python, FastAPI, React"
    if (c && c.bullets.length === 0 && !c.technologies.length && /,|·/.test(line)) {
      const parts = line.split(/\s*·\s*/);
      const items = splitSkills(parts[0]);
      const known = items.filter((x) => findTerms(x).size > 0).length;
      const listLike = items.every((x) => x.split(/\s+/).length <= 3 && /^[A-Za-z0-9.+#]/.test(x)) && !looksLikeSentence(line);
      if (items.length >= 2 && (known >= Math.max(2, items.length * 0.6) || (listLike && known >= 1))) {
        c.technologies.push(...items);
        const link = parts.slice(1).find((x) => URL_RE.test(x));
        if (link && !c.link) c.link = link.trim();
        continue;
      }
    }
    if (isBullet(line)) {
      (c ?? start('Project')).bullets.push(stripBullet(line));
      continue;
    }
    if (c && (c.bullets.length > 0 || c.description) && looksLikeSentence(line) && !/^[A-Z][^.]{0,50}(\||–|—|:)/.test(line)) {
      if (/^[a-z(]/.test(line) && c.bullets.length) c.bullets[c.bullets.length - 1] += ' ' + line;
      else c.bullets.push(line);
      continue;
    }
    if (c && !c.description && c.bullets.length === 0 && looksLikeSentence(line)) {
      // a glyph-less bullet ("Built …") vs a one-line description
      const verb = line.split(/\s+/)[0].toLowerCase().replace(/[^a-z]/g, '');
      if (STRONG_VERBS.has(verb) || /^(built|made|created|designed|developed|implemented|deployed|trained|wrote|led)$/.test(verb)) c.bullets.push(line);
      else c.description = line;
      continue;
    }
    // title line: "Name | React, Node.js" or "Name – short description"
    const dates = extractDates(line);
    const titleLine = dates ? dates.rest : line;
    const parts = titleLine.split(/\s+[|–—•]\s+|\s{3,}|:\s+/);
    const p = start(parts[0].replace(URL_RE, '').trim() || 'Project');
    if (url) p.link = url;
    for (const extra of parts.slice(1)) {
      const t = findTerms(extra);
      if (t.size >= 1 && extra.length < 120 && /,/.test(extra)) p.technologies.push(...splitSkills(extra));
      else if (!URL_RE.test(extra)) p.description = p.description ? `${p.description} ${extra}` : extra;
    }
  }
  for (const p of out) {
    if (!p.technologies.length) {
      const found = findTerms([p.description, ...p.bullets].join('\n'));
      p.technologies = [...found.values()].filter((h) => h.term.category !== 'soft').map((h) => h.term.canonical).slice(0, 8);
    }
  }
  return out.filter((p) => p.name || p.bullets.length);
}

const CONNECTOR_END_RE = /(\b(and|of|in|for|with|the|to|at|on|from|&)|[,–—-])$/i;
const ADJACENT_DATES_RE = new RegExp(`(${DATE_TOKEN})\\s{1,2}((?:${DATE_TOKEN})|present|current)(?=\\s{3,}|\\s*$)`, 'i');

/** "E X P E R I E N C E" → "EXPERIENCE" (runs of 4+ single letters). */
function collapseLetterSpacing(text: string): string {
  return text
    .split(/(\s{2,})/)
    .map((chunk) => (/^(?:[A-Za-z&] ){3,}[A-Za-z&]$/.test(chunk) ? chunk.replace(/ /g, '') : chunk))
    .join('');
}

/**
 * Cleans extracted lines before sectioning: letter-spaced headings, dates whose dash was
 * lost by the PDF font ("May 2025  Jul 2025"), URLs and words split across lines, and
 * phrases that wrapped onto the next line ("SRM Institute of Science" + "and Technology").
 */
export function normaliseLines(input: string): string[] {
  const raw = input
    .split('\n')
    .map((l) => l.replace(/[\uE000-\uF8FF]/g, ' ').replace(/\s+$/, ''))
    .filter((l) => l.trim())
    .map((l) => collapseLetterSpacing(l))
    .map((l) => (DATE_RANGE_RE.test(l) ? l : l.replace(ADJACENT_DATES_RE, '$1 – $2')));
  const out: string[] = [];
  for (const l of raw) {
    const prev = out[out.length - 1];
    const cur = l.trim();
    if (prev !== undefined) {
      const p = prev.trim();
      // a keyword-only heading match ("Technology") after "… Science and" is the wrapped phrase's tail
      const curHeading = Boolean(headingOf(cur)) && (HEADING_MAP.has(normHeading(cur)) || !CONNECTOR_END_RE.test(p));
      const canJoin = !isBullet(cur) && !curHeading && !headingOf(p) && !DATE_RANGE_RE.test(cur) && !EMAIL_RE.test(cur) && p.length < 160;
      // re-join URLs that were wrapped across lines ("github.com/" + "user")
      if (/(\.com|\.in|\.io|\.dev)\/$/.test(p) && /^[A-Za-z0-9_-]+\/?\S*$/.test(cur)) { out[out.length - 1] = prev + cur; continue; }
      // end-of-line hyphenation: "Tech-" + "nology"
      if (canJoin && /[a-z]-$/.test(p) && /^[a-z]/.test(cur)) { out[out.length - 1] = prev.replace(/-\s*$/, '') + cur; continue; }
      // a phrase that wrapped: previous line ends with a connector, or this one starts lower-case
      if (canJoin && !isBullet(p) && (CONNECTOR_END_RE.test(p) || /^(and|of|in|for|with|the|to|at|on|from|&)\b/.test(cur)) && cur.split(/\s+/).length <= 8 && !/^[A-Z ]{4,}$/.test(cur)) {
        out[out.length - 1] = `${prev} ${cur}`;
        continue;
      }
    }
    out.push(l);
  }
  return out;
}

export function parseResumeText(input: string): HeuristicParseResult {
  const doc = emptyResume();
  const warnings: string[] = [];
  const lines = normaliseLines(input);
  const standard: string[] = [];
  const nonStandard: string[] = [];

  // ---- split into sections ---------------------------------------------------
  const sections: Array<{ bucket: Bucket | 'header' | 'unknown'; title: string; lines: string[] }> = [{ bucket: 'header', title: '', lines: [] }];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    let h = headingOf(line);
    // "Languages" inside Skills is a label for programming languages, not a spoken-languages section
    if (h === 'ignore' && sections[sections.length - 1].bucket === 'skills' && lines[i + 1] && findTerms(lines[i + 1]).size > 0) h = null;
    // "Tools" / "Technologies" inside Skills are sub-labels, not a new section
    if (h === 'skills' && sections[sections.length - 1].bucket === 'skills' && !HEADING_MAP.has(normHeading(line))) h = null;
    if (h) {
      standard.push(line.trim());
      sections.push({ bucket: h, title: line.trim(), lines: [] });
      continue;
    }
    // "SKILLS: Python, SQL" / "Certifications: AWS SAA" — heading and content on one line.
    // Inside entries "Technologies: …" and inside Skills "Languages: …" stay labels.
    const cur = sections[sections.length - 1].bucket;
    const inline = inlineHeading(line);
    if (inline && inline.bucket !== cur && (cur === 'header' || cur === 'summary' || cur === 'unknown' || cur === 'contact' || (inline.bucket !== 'skills' && inline.bucket !== 'ignore' && cur !== 'skills'))) {
      if (inline.bucket === 'ignore') continue;
      if (inline.bucket !== 'contact') {
        standard.push(line.trim().slice(0, line.trim().length - inline.rest.length).replace(/[\s:–—]+$/, ''));
        sections.push({ bucket: inline.bucket, title: line.trim(), lines: [inline.rest] });
        continue;
      }
    }
    if (i > 2 && looksLikeUnknownHeading(line, lines[i + 1])) {
      nonStandard.push(line.trim());
      sections.push({ bucket: 'unknown', title: line.trim(), lines: [] });
      continue;
    }
    sections[sections.length - 1].lines.push(line);
  }

  // ---- contact: the header plus any "Contact" section (sidebars) ------------------------
  const contactSection = sections.filter((x) => x.bucket === 'contact').flatMap((x) => x.lines);
  const header = sections[0].lines;
  const contactLines = [...header, ...contactSection];
  const all = lines.join('\n');
  const pick = (re: RegExp) => contactLines.join('\n').match(re)?.[0] ?? all.match(re)?.[0] ?? '';
  doc.personal.email = pick(EMAIL_RE);
  doc.personal.linkedin = pick(LINKEDIN_RE);
  doc.personal.github = pick(GITHUB_RE);
  const phoneIn = (ls: string[]) => {
    for (const l of ls) {
      if (DATE_RANGE_RE.test(l) || l.length > 140) continue;
      const m = l.replace(EMAIL_RE, ' ').replace(LINKEDIN_RE, ' ').replace(GITHUB_RE, ' ').replace(URL_RE, ' ').match(PHONE_RE);
      if (m && m[0].replace(/\D/g, '').length >= 8 && m[0].replace(/\D/g, '').length <= 15) return m[0].trim();
    }
    return '';
  };
  doc.personal.phone = phoneIn(contactLines) || phoneIn(lines.slice(0, 12));
  const portfolio = contactLines.join(' ').replace(EMAIL_RE, ' ').replace(LINKEDIN_RE, ' ').replace(GITHUB_RE, ' ').match(URL_RE);
  if (portfolio) doc.personal.portfolio = portfolio[0];

  const isContactPart = (part: string) => EMAIL_RE.test(part) || LINKEDIN_RE.test(part) || GITHUB_RE.test(part) || URL_RE.test(part) || (PHONE_RE.test(part) && part.replace(/\D/g, '').length >= 8 && part.length < 40);
  const headerLeft: string[] = [];
  for (const l of contactLines) {
    const parts = l.split(/\s*[|•·]\s*|\s{3,}/).map((x) => x.trim()).filter(Boolean);
    const contactish = parts.some(isContactPart);
    if (contactish && !doc.personal.location) {
      // "email  phone  Chennai, India" separated only by spaces
      const remainder = l.replace(EMAIL_RE, ' ').replace(LINKEDIN_RE, ' ').replace(GITHUB_RE, ' ').replace(URL_RE, ' ').replace(PHONE_RE, ' ').replace(/[|•·]/g, ' ').replace(/\s+/g, ' ').trim();
      if (remainder && isLocation(remainder)) doc.personal.location = remainder;
    }
    for (const part of parts) {
      if (isContactPart(part)) continue;
      if (!doc.personal.location && isLocation(part) && !/remote|hybrid/i.test(part)) { doc.personal.location = part; continue; }
      // in a contact line, other short parts are labels ("Phone:") — only keep real text from the header
      if (!contactish && header.includes(l)) headerLeft.push(part);
      else if (contactish && header.includes(l) && parts.length > 1 && /^[A-Za-z][A-Za-z.' -]{1,48}$/.test(part) && part.split(/\s+/).length <= 4 && !headerLeft.length) headerLeft.push(part);
    }
  }
  const NAME_RE = /^[A-Za-z][A-Za-z.' -]{1,48}$/;
  let nameIdx = headerLeft.findIndex((l) => NAME_RE.test(l) && l.split(/\s+/).length <= 5 && !headingOf(l) && !ROLE_WORDS.test(l));
  if (nameIdx < 0) nameIdx = headerLeft.findIndex((l) => NAME_RE.test(l) && l.split(/\s+/).length <= 5);
  if (nameIdx >= 0) {
    let name = headerLeft[nameIdx];
    // a name stacked over two lines ("PRIYA" / "RAMAN")
    const next = headerLeft[nameIdx + 1];
    if (name.split(/\s+/).length === 1 && next && /^[A-Za-z][A-Za-z'.-]{1,30}$/.test(next) && !ROLE_WORDS.test(next)) {
      name = `${name} ${next}`;
      headerLeft.splice(nameIdx + 1, 1);
    }
    doc.personal.name = name === name.toUpperCase() ? name.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase()) : name;
    const rest = headerLeft.slice(nameIdx + 1);
    if (rest[0] && rest[0].length <= 80 && rest[0].split(/\s+/).length <= 10 && !looksLikeSentence(rest[0])) doc.personal.headline = rest.shift()!;
    for (const r of rest) if (!doc.personal.location && isLocation(r)) doc.personal.location = r;
    const leftoverText = rest.filter((r) => r !== doc.personal.location && r.split(/\s+/).length >= 8).join(' ');
    if (leftoverText) doc.summary = leftoverText;
  } else {
    warnings.push('Could not confidently identify your name — please check the Personal section.');
  }

  // ---- sections ------------------------------------------------------------------
  const found: Partial<Record<SectionKey, number>> = {};
  // Unknown headings ("MY JOURNEY", "WHAT I BRING"): read them as the section their content looks like
  for (const sec of sections) {
    if (sec.bucket !== 'unknown') continue;
    const guess = classifyContent(sec.lines);
    if (!guess || guess === 'ignore' || guess === 'contact') continue;
    if (guess === 'summary' && doc.summary) continue;
    sec.bucket = guess;
    warnings.push(`Content under "${sec.title}" was read as ${SECTION_LABEL[guess as SectionKey] ?? guess} — please verify.`);
  }
  for (const sec of sections.slice(1)) {
    switch (sec.bucket) {
      case 'summary':
        doc.summary = [doc.summary, sec.lines.map(stripBullet).join(' ')].filter(Boolean).join(' ').trim();
        found.summary = 1;
        break;
      case 'experience': {
        const items = parseExperience(sec.lines);
        doc.experience.push(...items);
        found.experience = (found.experience ?? 0) + items.length;
        break;
      }
      case 'internships':
      case 'research':
      case 'leadership': {
        const items = parseExperience(sec.lines).map((e) => ({ ...e, id: newId(sec.bucket.slice(0, 4)) }));
        doc[sec.bucket].push(...items);
        found[sec.bucket] = (found[sec.bucket] ?? 0) + items.length;
        break;
      }
      case 'hackathons': {
        const items = parseProjects(sec.lines).map((p) => ({ ...p, id: newId('hack'), event: '', date: p.name.match(/\b(19|20)\d{2}\b/)?.[0] ?? '', result: '' }));
        doc.hackathons.push(...items);
        found.hackathons = (found.hackathons ?? 0) + items.length;
        break;
      }
      case 'openSource': {
        const items = parseProjects(sec.lines).map((p) => ({ ...p, id: newId('oss') }));
        doc.openSource.push(...items);
        found.openSource = (found.openSource ?? 0) + items.length;
        break;
      }
      case 'coursework': {
        const courses = sec.lines.map(stripBullet).flatMap((l) => l.replace(/^(relevant\s+)?course(work|s)\s*:\s*/i, '').split(/\s*[,;|•]\s*/)).map((c) => c.trim()).filter((c) => c.length > 1 && c.length <= 120);
        doc.coursework.push(...courses.slice(0, 30));
        found.coursework = doc.coursework.length;
        break;
      }
      case 'volunteering': {
        const items = parseExperience(sec.lines).map((e) => ({ id: newId('vol'), organization: e.company, role: e.role, location: e.location, subtitle: '', startDate: e.startDate, endDate: e.endDate, bullets: e.bullets }));
        doc.volunteering.push(...items);
        found.volunteering = (found.volunteering ?? 0) + items.length;
        break;
      }
      case 'education': {
        // "Relevant coursework: A, B, C" inside Education becomes its own section
        const eduLines = sec.lines.filter((l) => {
          const m = COURSEWORK_LINE_RE.exec(stripBullet(l));
          if (m) doc.coursework.push(...splitCourses(m[3]));
          return !m;
        });
        const items = parseEducation(eduLines);
        doc.education.push(...items);
        found.education = (found.education ?? 0) + items.length;
        break;
      }
      case 'skills': {
        const s = parseSkills(sec.lines);
        doc.skills.technical.push(...s.technical);
        doc.skills.tools.push(...s.tools);
        doc.skills.softSkills.push(...s.softSkills);
        found.skills = s.technical.length + s.tools.length + s.softSkills.length;
        break;
      }
      case 'projects': {
        const items = parseProjects(sec.lines);
        doc.projects.push(...items);
        found.projects = (found.projects ?? 0) + items.length;
        break;
      }
      case 'certifications':
        for (const l of sec.lines.map(stripBullet).filter(Boolean)) {
          const date = l.match(/\b((?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+)?(19|20)\d{2}\b/i)?.[0] ?? '';
          const body = l.replace(date, '').replace(/[|,–—(-]\s*$/, '').replace(/\(\s*\)/, '').trim();
          const [name, issuer = ''] = body.split(/\s+[|–—-]\s+|,\s+|\s+by\s+/i);
          doc.certifications.push({ id: newId('cert'), name: name.trim(), issuer: issuer.trim(), date: date.trim(), url: '' });
        }
        found.certifications = doc.certifications.length;
        break;
      case 'achievements':
        for (const l of sec.lines) {
          if (isBullet(l) || !doc.achievements.length) doc.achievements.push({ id: newId('ach'), text: stripBullet(l) });
          else doc.achievements[doc.achievements.length - 1].text += ' ' + l.trim();
        }
        found.achievements = doc.achievements.length;
        break;
      case 'publications':
        for (const l of sec.lines.map(stripBullet).filter(Boolean)) {
          const date = l.match(/\b(19|20)\d{2}\b/)?.[0] ?? '';
          doc.publications.push({ id: newId('pub'), title: l, venue: '', authors: '', date, url: l.match(URL_RE)?.[0] ?? '' });
        }
        found.publications = doc.publications.length;
        break;
      case 'unknown':
        if (sec.lines.length) warnings.push(`Content under "${sec.title}" could not be mapped to a standard section and was not imported.`);
        break;
      default:
        break;
    }
  }

  // "Relevant coursework: A, B, C" written inside Education → its own section
  for (const ed of doc.education) {
    const keep: string[] = [];
    for (const d of ed.details) {
      const m = COURSEWORK_LINE_RE.exec(d.trim());
      if (m) doc.coursework.push(...splitCourses(m[3]));
      else keep.push(d);
    }
    ed.details = keep;
  }
  doc.coursework = [...new Set(doc.coursework)].slice(0, 30);

  // No Skills section: collect the known skills already named in experience and projects,
  // so matching and ATS scoring still see them (only terms that appear in the resume).
  if (!found.skills) {
    const entries = [...doc.experience, ...doc.internships, ...doc.research, ...doc.leadership];
    const text = [doc.summary, ...entries.flatMap((e) => [e.role, ...e.bullets]), ...doc.projects.flatMap((p) => [p.description, ...p.technologies, ...p.bullets])].join('\n');
    for (const hit of [...findTerms(text).values()].slice(0, 30)) {
      const bucket = skillBucket(hit.term.category);
      if (!doc.skills[bucket].includes(hit.term.canonical)) doc.skills[bucket].push(hit.term.canonical);
    }
    const n = doc.skills.technical.length + doc.skills.tools.length + doc.skills.softSkills.length;
    if (n) {
      found.skills = n;
      warnings.push(`No Skills section was found, so ${n} skills named in your experience and projects were listed — please review them.`);
    }
  }
  if (!found.experience && !found.projects && !found.internships && !found.research && !found.hackathons && !found.openSource) warnings.push('No experience or projects were detected. Check that section headings are standard (e.g. "Experience", "Projects").');
  if (!doc.personal.email) warnings.push('No email address found.');
  if (!found.skills) warnings.push('No skills section detected.');

  return { document: doc, headings: { standard, nonStandard }, sectionsFound: found, warnings };
}
