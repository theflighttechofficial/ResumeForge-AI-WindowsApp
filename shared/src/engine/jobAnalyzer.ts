import type { Importance, JobIntelligence, JobKeyword, KeywordCategory } from '../schema/analysis';
import { findTerms, HARD_SKILL_CATEGORIES } from './taxonomy';
import { sanitizeText, STOPWORDS, titleCase, STRONG_VERBS, normalizeWhitespace } from './text';

type JdSection = 'intro' | 'responsibilities' | 'required' | 'preferred' | 'ignore';

const HEADER_PATTERNS: Array<[JdSection, RegExp]> = [
  ['preferred', /(preferred|nice[\s-]to[\s-]have|good[\s-]to[\s-]have|bonus|desired|pluses|a plus|additional qualifications|great if you)/i],
  ['required', /(requirements?|qualifications?|what you('|’)?ll need|what we('|’)?re looking for|must[\s-]have|who you are|you have|skills required|required skills|basic|minimum|eligibility|what you bring|about you)/i],
  ['responsibilities', /(responsibilit|what you('|’)?ll do|what you will do|duties|your role|the role|day[\s-]to[\s-]day|key tasks|role overview|in this role|your impact|job description)/i],
  ['ignore', /(about (us|the company)|benefits|perks|what we offer|compensation|salary|equal opportunity|our values|why join|how to apply|life at)/i],
];

const TITLE_RE =
  /\b((?:senior|sr\.?|junior|jr\.?|lead|staff|principal|associate|graduate|entry[\s-]level)?\s*(?:[A-Z][\w/+.#-]*\s){0,4}(?:engineer|developer|analyst|scientist|manager|designer|intern|architect|consultant|specialist|administrator|researcher|programmer|lead))\b/i;

function isHeader(line: string): JdSection | null {
  if (/^\s*(?:[-•▪◦●·–—>]|\d+[.)])\s+/.test(line)) return null;
  const head = line.includes(':') ? line.split(':')[0] : line;
  const t = head.replace(/[#*_]+/g, ' ').trim();
  if (!t || t.length > 70) return null;
  const wordsCount = t.split(/\s+/).length;
  if (wordsCount > 9) return null;
  const explicit = line.includes(':') || (line === line.toUpperCase() && /[A-Z]/.test(line)) || /^#+\s/.test(line) || /^\*\*.+\*\*$/.test(line);
  const implicit = wordsCount <= 5 && !/[.,]/.test(t) && findTerms(t).size === 0;
  if (!explicit && !implicit) return null;
  for (const [sec, re] of HEADER_PATTERNS) if (re.test(t)) return sec;
  return null;
}

const stripBullet = (s: string) => s.replace(/^\s*(?:[-•*▪◦●·–—>]|\d+[.)])\s*/, '').trim();

const JD_VERBS = new Set([
  ...STRONG_VERBS,
  'build', 'design', 'develop', 'collaborate', 'analyze', 'analyse', 'deploy', 'maintain', 'work', 'write', 'own', 'drive', 'partner',
  'create', 'implement', 'manage', 'support', 'ensure', 'participate', 'contribute', 'lead', 'monitor', 'test', 'optimize', 'research',
  'communicate', 'translate', 'present', 'define', 'deliver', 'improve', 'identify', 'conduct', 'perform', 'prepare', 'help', 'assist',
  'mentor', 'review', 'troubleshoot', 'document', 'evaluate', 'explore', 'scale', 'integrate', 'automate', 'architect', 'shape',
]);

export interface JobAnalyzerInput {
  text: string;
  role?: string;
  company?: string;
}

export function analyzeJobDescription(input: JobAnalyzerInput): JobIntelligence {
  const text = sanitizeText(input.text, 30_000);
  const rawLines = text.split('\n').map((l) => normalizeWhitespace(l)).filter(Boolean);

  // ---- sectioning ---------------------------------------------------------
  let current: JdSection = 'intro';
  const lines: Array<{ text: string; section: JdSection; bullet: boolean }> = [];
  let structured = false;
  for (const l of rawLines) {
    const h = isHeader(l);
    if (h) {
      current = h;
      structured = true;
      // header line may carry inline content: "Requirements: Python, SQL"
      const after = l.split(':').slice(1).join(':').trim();
      if (after.length > 3) lines.push({ text: after, section: h, bullet: false });
      continue;
    }
    lines.push({ text: l, section: current, bullet: /^\s*(?:[-•*▪◦●·–—>]|\d+[.)])\s+/.test(l) });
  }
  const relevant = lines.filter((l) => l.section !== 'ignore');
  const relevantText = relevant.map((l) => l.text).join('\n');

  // ---- role / company -------------------------------------------------------
  let role = input.role?.trim() || '';
  if (!role) {
    const explicit = text.match(/(?:job title|position|role|title)\s*[:\-–]\s*(.+)/i);
    if (explicit) role = explicit[1].split(/[|,(]/)[0].trim();
  }
  if (!role) {
    for (const l of rawLines.slice(0, 6)) {
      const m = l.match(TITLE_RE);
      if (m && l.split(/\s+/).length <= 12) { role = normalizeWhitespace(m[1]); break; }
    }
  }
  if (!role) {
    const m = text.match(TITLE_RE);
    if (m) role = normalizeWhitespace(m[1]);
  }
  role = role ? titleCase(role).replace(/\bMl\b/, 'ML').replace(/\bAi\b/, 'AI').replace(/\bUi\b/, 'UI').replace(/\bUx\b/, 'UX') : 'Untitled role';

  let company = input.company?.trim() || '';
  if (!company) {
    const m = text.match(/(?:company|organization|employer)\s*[:\-–]\s*(.+)/i) || text.match(/\babout\s+([A-Z][\w&.\- ]{1,40})\s*\n/);
    if (m) company = m[1].trim().replace(/[:.]$/, '');
  }
  if (!company) {
    // "Data Analyst — BrightCart (Chennai)" or a second line "Nimbus Analytics — Bengaluru (Hybrid)"
    for (const l of rawLines.slice(0, 3)) {
      const parts = l.split(/\s+(?:—|–|-|\||@|at)\s+/).map((x) => x.replace(/\(.*?\)/g, '').trim()).filter(Boolean);
      if (parts.length < 2 || l.length > 90) continue;
      const roleIdx = parts.findIndex((x) => role && x.toLowerCase().includes(role.toLowerCase().split(' ').slice(-1)[0]));
      const cand = roleIdx === 0 ? parts[1] : roleIdx === -1 ? parts[0] : '';
      if (cand && cand.split(/\s+/).length <= 5 && /^[A-Z0-9]/.test(cand) && !TITLE_RE.test(cand)) { company = cand; break; }
    }
  }

  // ---- experience / seniority ---------------------------------------------
  let minY: number | null = null;
  let maxY: number | null = null;
  let expText = '';
  const expRe = /(\d{1,2})\s*(?:\+|plus)?\s*(?:(?:-|–|to)\s*(\d{1,2}))?\s*\+?\s*(?:years|yrs)(?:\s+of)?(?:\s+\w+){0,4}?\s*(?:experience|exp)?/gi;
  for (const m of relevantText.matchAll(expRe)) {
    const a = Number(m[1]);
    const b = m[2] ? Number(m[2]) : null;
    if (a > 30) continue;
    if (minY === null || a < minY) { minY = a; maxY = b; expText = m[0].trim(); }
  }
  if (minY === null && /\b(fresher|freshers|new grad|recent graduate|entry[\s-]level|no experience required|0\s*-\s*1 years?)\b/i.test(text)) {
    minY = 0; maxY = 1; expText = 'Entry level';
  }
  const roleLower = role.toLowerCase();
  let seniority: JobIntelligence['seniority'] = 'unknown';
  if (/\bintern(ship)?\b/.test(roleLower) || /\binternship\b/i.test(text.slice(0, 400))) seniority = 'intern';
  else if (/\b(senior|sr\.?|staff|principal)\b/.test(roleLower) || (minY !== null && minY >= 5)) seniority = 'senior';
  else if (/\b(lead|head|manager)\b/.test(roleLower)) seniority = 'lead';
  else if (/\b(junior|jr\.?|associate|graduate|entry)\b/.test(roleLower) || (minY !== null && minY <= 1)) seniority = 'entry';
  else if (minY !== null) seniority = 'mid';

  // ---- education ------------------------------------------------------------
  const education: string[] = [];
  for (const l of relevant) {
    if (/\b(bachelor'?s?|master'?s?|b\.?\s?tech|m\.?\s?tech|b\.?e\.?|b\.?s\.?c?|m\.?s\.?c?|ph\.?d|degree|graduate in|mba)\b/i.test(l.text) && l.text.length < 260) {
      education.push(stripBullet(l.text));
    }
  }

  // ---- keywords ---------------------------------------------------------------
  const sectionText = (sec: JdSection) => relevant.filter((l) => l.section === sec).map((l) => l.text).join('\n');
  const reqText = sectionText('required');
  const prefText = sectionText('preferred');
  const respText = sectionText('responsibilities');
  const mustLines = relevant.filter((l) => /\b(must|required|mandatory|essential|strong (?:knowledge|experience|proficiency))\b/i.test(l.text)).map((l) => l.text).join('\n');
  const niceLines = relevant.filter((l) => /\b(preferred|nice to have|good to have|bonus|a plus|is a plus|desirable|familiarity)\b/i.test(l.text)).map((l) => l.text).join('\n');

  const all = findTerms(relevantText);
  const inReq = findTerms(reqText + '\n' + mustLines);
  const inPref = findTerms(prefText + '\n' + niceLines);
  const inResp = findTerms(respText);
  const inTitle = findTerms(role);

  const keywords: JobKeyword[] = [];
  for (const [name, hit] of all) {
    const required = inReq.has(name);
    const preferred = inPref.has(name) && !required;
    let importance: Importance;
    if (inTitle.has(name) || required) importance = 'critical';
    else if (preferred) importance = 'nice';
    else if (inResp.has(name)) importance = 'important';
    else if (!structured && hit.count >= 3) importance = 'critical';
    else importance = 'important';
    if (hit.term.category === 'soft' && importance === 'critical') importance = 'important';
    keywords.push({ term: name, category: hit.term.category, importance, frequency: hit.count, required, preferred });
  }

  // domain n-grams not covered by the taxonomy
  const roleWords = new Set(role.toLowerCase().split(/\s+/));
  for (const d of domainPhrases(relevantText, new Set([...all.keys()].map((k) => k.toLowerCase())))) {
    if (d.phrase.toLowerCase().split(/\s+/).some((w) => roleWords.has(w))) continue;
    keywords.push({ term: d.phrase, category: 'domain', importance: d.count >= 3 ? 'important' : 'nice', frequency: d.count, required: false, preferred: false });
  }

  const order: Record<Importance, number> = { critical: 0, important: 1, nice: 2 };
  keywords.sort((a, b) => order[a.importance] - order[b.importance] || b.frequency - a.frequency || a.term.localeCompare(b.term));

  // ---- responsibilities / qualifications -------------------------------------
  const responsibilities: string[] = [];
  const respCandidates = respText ? relevant.filter((l) => l.section === 'responsibilities') : relevant.filter((l) => l.bullet || l.section === 'intro');
  for (const l of respCandidates) {
    const s = stripBullet(l.text).replace(/[.;]$/, '');
    const fw = s.split(/\s+/)[0]?.toLowerCase().replace(/[^a-z]/g, '') ?? '';
    if (/^(we|we're|we’re|our|join|you'll join|you will join|this is)\b/i.test(s)) continue;
    if (s.length >= 15 && s.length <= 240 && (respText ? true : JD_VERBS.has(fw))) responsibilities.push(s);
    if (responsibilities.length >= 12) break;
  }
  const qualifications = relevant
    .filter((l) => l.section === 'required' || l.section === 'preferred')
    .map((l) => stripBullet(l.text).replace(/[.;]$/, ''))
    .filter((s) => s.length >= 8 && s.length <= 240)
    .slice(0, 14);

  const byCat = (cats: KeywordCategory[]) => keywords.filter((k) => cats.includes(k.category)).map((k) => k.term);
  const hard = keywords.filter((k) => HARD_SKILL_CATEGORIES.includes(k.category));
  const requiredSkills = (structured ? hard.filter((k) => k.importance === 'critical') : hard.filter((k) => k.importance !== 'nice')).map((k) => k.term);
  const preferredSkills = hard.filter((k) => k.importance === 'nice' || (structured && k.importance === 'important' && k.preferred)).map((k) => k.term);

  const certLines = relevant.filter((l) => /certif/i.test(l.text)).map((l) => stripBullet(l.text));
  const certifications = [...new Set([...byCat(['certification']), ...certLines.filter((c) => c.length < 120)])];

  return {
    role,
    company,
    seniority,
    experience: { min: minY, max: maxY, text: expText },
    education: [...new Set(education)].slice(0, 5),
    requiredSkills: requiredSkills.slice(0, 25),
    preferredSkills: preferredSkills.filter((s) => !requiredSkills.includes(s)).slice(0, 20),
    responsibilities,
    qualifications,
    tools: byCat(['tool', 'cloud']),
    technologies: byCat(['language', 'framework', 'database', 'data']),
    certifications,
    domain: byCat(['domain', 'methodology']),
    softSkills: byCat(['soft']),
    keywords,
    source: 'rules',
  };
}

const GENERIC = new Set([
  'team', 'teams', 'business', 'work', 'environment', 'company', 'candidate', 'opportunity', 'position', 'role', 'job', 'people',
  'time', 'help', 'make', 'ensure', 'across', 'within', 'strong', 'excellent', 'ability', 'years', 'experience', 'skills', 'including',
  'related', 'equivalent', 'field', 'level', 'high', 'quality', 'best', 'practices', 'based', 'using', 'build', 'building', 'develop',
  'developing', 'working', 'world', 'impact', 'help', 'product', 'products', 'customers', 'solutions', 'solution', 'support', 'well',
]);

function domainPhrases(text: string, exclude: Set<string>): Array<{ phrase: string; count: number }> {
  const counts = new Map<string, { count: number; display: string }>();
  for (const sentence of text.split(/[\n.;:!?()]+/)) {
    const toks = sentence.match(/[A-Za-z][A-Za-z\-]+/g) ?? [];
    for (let n = 2; n <= 3; n++) {
      for (let i = 0; i + n <= toks.length; i++) {
        const gram = toks.slice(i, i + n);
        const lower = gram.map((g) => g.toLowerCase());
        if (lower.some((w) => STOPWORDS.has(w) || w.length < 3)) continue;
        if (lower.filter((w) => GENERIC.has(w)).length >= 1) continue;
        const key = lower.join(' ');
        if ([...exclude].some((e) => key.includes(e) || e.includes(key))) continue;
        const c = counts.get(key) ?? { count: 0, display: gram.join(' ') };
        c.count++;
        counts.set(key, c);
      }
    }
  }
  const phrases = [...counts.entries()].filter(([, v]) => v.count >= 2).sort((a, b) => b[1].count - a[1].count);
  // drop bigrams contained in a kept trigram with equal count
  const kept: Array<{ phrase: string; count: number }> = [];
  for (const [k, v] of phrases) {
    if (kept.some((x) => x.phrase.toLowerCase().includes(k) && x.count >= v.count)) continue;
    kept.push({ phrase: titleCase(v.display), count: v.count });
    if (kept.length >= 8) break;
  }
  return kept;
}
