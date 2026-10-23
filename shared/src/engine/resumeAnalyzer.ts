import { entryItems, isSectionEmpty, projectItems, SECTION_KEYS, workEntries, type ResumeDocument } from '../schema/resume';
import type {
  BulletInsight,
  BulletIssue,
  FormattingCheck,
  FormattingSignals,
  LengthReport,
  RedundancyReport,
  SectionStatus,
  SummaryInsight,
} from '../schema/analysis';
import { bulletFragments, resumeToText } from './corpus';
import { findTerms } from './taxonomy';
import {
  contentTokens,
  extractMetrics,
  findWeakPhrase,
  FIRST_PERSON_RE,
  firstWord,
  jaccard,
  parseLooseDate,
  PASSIVE_RE,
  STRONG_VERBS,
  totalYears,
  words,
} from './text';

// ---------------------------------------------------------------------------
// Bullets
// ---------------------------------------------------------------------------

export function analyzeBullets(doc: ResumeDocument): BulletInsight[] {
  const hasTechProfile = doc.skills.technical.length + doc.skills.tools.length > 0;
  const frags = bulletFragments(doc);
  const tokenSets = frags.map((f) => new Set(contentTokens(f.text)));
  return frags.map((f, i) => {
    const text = f.text.trim();
    const issues: BulletIssue[] = [];
    const wc = words(text).length;
    const weak = findWeakPhrase(text);
    const lead = firstWord(text);
    const metrics = extractMetrics(text);
    const techs = [...findTerms(text).keys()];
    if (weak) issues.push('weak_phrase');
    else if (!STRONG_VERBS.has(lead)) issues.push('no_action_verb');
    if (metrics.length === 0) issues.push('no_metric');
    if (wc < 6) issues.push('too_short');
    if (wc > 40) issues.push('too_long');
    if (FIRST_PERSON_RE.test(text)) issues.push('first_person');
    if (PASSIVE_RE.test(text)) issues.push('passive_voice');
    if (hasTechProfile && techs.length === 0 && f.section !== 'volunteering') issues.push('no_technology');
    for (let j = 0; j < frags.length; j++) {
      if (j !== i && jaccard(tokenSets[i], tokenSets[j]) >= 0.7) { issues.push('duplicate'); break; }
    }
    const penalty: Record<BulletIssue, number> = {
      weak_phrase: 25, no_action_verb: 15, no_metric: 20, too_short: 15, too_long: 10, first_person: 10, passive_voice: 10, no_technology: 5, duplicate: 15,
    };
    const score = Math.max(0, 100 - issues.reduce((s, x) => s + penalty[x], 0));
    return {
      target: f.target,
      context: f.label,
      text,
      issues,
      weakPhrase: weak,
      leadingVerb: lead,
      hasMetric: metrics.length > 0,
      metrics,
      technologies: techs,
      wordCount: wc,
      score,
    };
  });
}

// ---------------------------------------------------------------------------
// Redundancy
// ---------------------------------------------------------------------------

export function analyzeRedundancy(doc: ResumeDocument, bullets: BulletInsight[]): RedundancyReport {
  const verbMap = new Map<string, number>();
  for (const b of bullets) {
    const v = b.leadingVerb;
    if (v && v.length > 2) verbMap.set(v, (verbMap.get(v) ?? 0) + 1);
  }
  // also count strong verbs used inside sentences ("... and developed ...")
  const verbCounts = [...verbMap.entries()]
    .filter(([, c]) => c >= 3)
    .sort((a, b) => b[1] - a[1])
    .map(([verb, count]) => ({ verb: verb[0].toUpperCase() + verb.slice(1), count }));

  const phraseMap = new Map<string, number>();
  for (const b of bullets) {
    const toks = words(b.text).filter((w) => w.length > 2);
    const seen = new Set<string>();
    for (let i = 0; i + 3 <= toks.length; i++) {
      const g = toks.slice(i, i + 3).join(' ');
      if (seen.has(g)) continue;
      seen.add(g);
      phraseMap.set(g, (phraseMap.get(g) ?? 0) + 1);
    }
  }
  const repeatedPhrases = [...phraseMap.entries()]
    .filter(([, c]) => c >= 3)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([phrase, count]) => ({ phrase, count }));

  const duplicateBullets: RedundancyReport['duplicateBullets'] = [];
  const sets = bullets.map((b) => new Set(contentTokens(b.text)));
  for (let i = 0; i < bullets.length; i++) {
    for (let j = i + 1; j < bullets.length; j++) {
      const sim = jaccard(sets[i], sets[j]);
      if (sim >= 0.7) duplicateBullets.push({ a: bullets[i].text, b: bullets[j].text, similarity: Math.round(sim * 100) / 100 });
    }
  }

  const all = [...doc.skills.technical, ...doc.skills.tools, ...doc.skills.softSkills].map((s) => s.trim().toLowerCase()).filter(Boolean);
  const counts = new Map<string, number>();
  for (const s of all) counts.set(s, (counts.get(s) ?? 0) + 1);
  const repeatedSkills = [...counts.entries()].filter(([, c]) => c > 1).map(([s]) => s);

  return { verbCounts, repeatedPhrases, duplicateBullets: duplicateBullets.slice(0, 8), repeatedSkills };
}

// ---------------------------------------------------------------------------
// Length
// ---------------------------------------------------------------------------

const HIGH_SCHOOL_RE = /\b(high school|higher secondary|senior secondary|secondary school|class (x|xii|10|12)|12th|10th|cbse|icse|hsc|ssc|matriculation|intermediate)\b/i;

export function analyzeLength(doc: ResumeDocument, now = new Date()): LengthReport {
  const text = resumeToText(doc);
  const wc = words(text).length;
  const entries = entryItems(doc).length;
  const projectsAll = projectItems(doc).length;
  const sectionsUsed = SECTION_KEYS.filter((k) => !isSectionEmpty(doc, k)).length;
  const estimatedPages = Math.max(1, Math.round(((wc + sectionsUsed * 18 + entries * 14 + projectsAll * 10) / 560) * 10) / 10);
  const work = workEntries(doc);
  const years = totalYears(work.map((e) => ({ start: e.startDate, end: e.endDate, current: e.current })), now);

  const nowIdx = now.getFullYear() * 12 + now.getMonth();
  const stillStudying = doc.education.some((e) => {
    const end = parseLooseDate(e.endDate || '', now);
    return /present|current|expected/i.test(e.endDate) || (end !== null && end >= nowIdx);
  });
  let level: LengthReport['experienceLevel'];
  if (years < 1) level = stillStudying || doc.experience.length === 0 ? 'student' : 'entry';
  else if (stillStudying && doc.experience.length === 0) level = 'student';
  else if (years < 3) level = 'entry';
  else if (years < 8) level = 'mid';
  else level = 'senior';

  const removable: string[] = [];
  if (doc.education.some((e) => HIGH_SCHOOL_RE.test(`${e.institution} ${e.degree}`)) && (level !== 'student' || doc.education.length > 2)) {
    removable.push('High school / secondary education — your degree already covers this.');
  }
  if (doc.projects.length > 4) removable.push(`Older or less relevant projects (you list ${doc.projects.length}; 3–4 strong ones usually read better).`);
  if (doc.skills.softSkills.length > 8) removable.push('Long soft-skills list — demonstrate these in bullets instead of listing them.');
  if (/references (are )?available (up)?on request/i.test(text)) removable.push('"References available on request" — it is assumed and uses space.');
  if (/\bobjective\b|seeking (a|an) (position|role|opportunity)/i.test(doc.summary)) removable.push('Objective-style statement — replace with a skills-focused summary.');
  const longBullets = entryItems(doc).flatMap((e) => e.item.bullets).filter((b) => words(b).length > 40).length;
  if (longBullets > 0) removable.push(`${longBullets} bullet(s) longer than 40 words could be tightened.`);

  const targetPages = level === 'senior' ? 2 : level === 'mid' ? 2 : 1;
  let recommendation: string;
  let status: LengthReport['status'] = 'good';
  if (estimatedPages > targetPages + 0.25) {
    status = 'warn';
    recommendation =
      level === 'student' || level === 'entry'
        ? `Estimated ${estimatedPages} pages. At your experience level (${years ? `${years} yrs` : 'student/early career'}), recruiters typically expect one focused page. Consider whether every section earns its space.`
        : `Estimated ${estimatedPages} pages. With ~${years} years of experience, two pages is normal; trim older or less relevant detail beyond that.`;
  } else if (wc < 180) {
    status = 'warn';
    recommendation = 'Your resume is quite short. Add detail to experience and project bullets (technologies used, scope, and results where you have them).';
  } else {
    recommendation = `Estimated ${estimatedPages} page(s) — appropriate for your experience level.`;
  }
  return { words: wc, estimatedPages, yearsExperience: years, experienceLevel: level, recommendation, removable, status };
}

// ---------------------------------------------------------------------------
// Summary
// ---------------------------------------------------------------------------

const BUZZWORDS = ['hardworking', 'hard-working', 'passionate', 'motivated', 'go-getter', 'results-driven', 'self-starter', 'team player', 'dynamic', 'synergy', 'think outside the box', 'dedicated', 'enthusiastic', 'quick learner'];

export function analyzeSummary(doc: ResumeDocument): SummaryInsight {
  const s = doc.summary.trim();
  const issues: string[] = [];
  if (!s) return { present: false, words: 0, issues: ['No professional summary.'] };
  const wc = words(s).length;
  if (wc < 20) issues.push('Very short — it does not yet tell a recruiter what you specialise in.');
  if (wc > 90) issues.push('Long — aim for 2–4 sentences (40–80 words).');
  if (FIRST_PERSON_RE.test(s)) issues.push('Uses first-person pronouns; resumes conventionally omit "I/my".');
  const buzz = BUZZWORDS.filter((b) => s.toLowerCase().includes(b));
  if (buzz.length) issues.push(`Generic buzzwords (${buzz.join(', ')}) — replace with concrete skills or evidence.`);
  if (/\bobjective\b|seeking (a|an)|looking for (a|an)/i.test(s)) issues.push('Reads like an objective statement (what you want) rather than a summary (what you offer).');
  if (findTerms(s).size === 0) issues.push('Mentions no specific skills or technologies.');
  return { present: true, words: wc, issues };
}

// ---------------------------------------------------------------------------
// Structure
// ---------------------------------------------------------------------------

export function analyzeStructure(doc: ResumeDocument, level: LengthReport['experienceLevel']): SectionStatus[] {
  const p = doc.personal;
  const work = workEntries(doc);
  const contactOk = Boolean(p.name.trim() && p.email.trim() && (p.phone.trim() || p.linkedin.trim()));
  const hasSkills = doc.skills.technical.length + doc.skills.tools.length + doc.skills.softSkills.length > 0;
  const early = level === 'student' || level === 'entry';
  return [
    { key: 'contact', label: 'Contact information', present: contactOk, required: true, note: contactOk ? undefined : 'Name, email and a phone number or LinkedIn are expected.' },
    { key: 'summary', label: 'Professional summary', present: Boolean(doc.summary.trim()), required: false },
    { key: 'experience', label: 'Experience or internships', present: work.length > 0, required: !early, note: early && !work.length ? 'Optional for students — projects, research and hackathons can carry the weight.' : undefined },
    { key: 'education', label: 'Education', present: doc.education.length > 0, required: true },
    { key: 'skills', label: 'Skills', present: hasSkills, required: true },
    { key: 'projects', label: 'Projects', present: projectItems(doc).length > 0, required: early || work.length === 0 },
    { key: 'certifications', label: 'Certifications', present: doc.certifications.length > 0, required: false },
    ...(early
      ? [
          { key: 'coursework' as const, label: 'Relevant coursework', present: doc.coursework.length > 0, required: false, note: doc.coursework.length ? undefined : 'Useful for students: list 4–8 courses relevant to the role.' },
          { key: 'achievements' as const, label: 'Hackathons, achievements or leadership', present: doc.hackathons.length + doc.achievements.length + doc.leadership.length > 0, required: false },
        ]
      : []),
  ];
}

// ---------------------------------------------------------------------------
// Formatting
// ---------------------------------------------------------------------------

const UNUSUAL_CHAR_RE = /[\u{E000}-\u{F8FF}\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu;

export function formattingChecks(doc: ResumeDocument, signals: FormattingSignals): { checks: FormattingCheck[]; score: number } {
  const checks: FormattingCheck[] = [];
  const add = (c: FormattingCheck) => checks.push(c);
  const fromFile = signals.source !== 'builder';

  if (signals.likelyScanned) {
    add({ id: 'text', label: 'Selectable text', status: 'fail', message: 'Little or no selectable text found — the resume looks like a scanned image.', why: 'ATS systems read text, not pictures. Image-based resumes are often parsed as empty.' });
  } else {
    add({ id: 'text', label: 'Selectable text', status: 'pass', message: 'Text is selectable and extractable.' });
  }

  const nonStd = signals.nonStandardHeadings ?? [];
  if (fromFile && nonStd.length) {
    add({ id: 'headings', label: 'Section headings', status: 'warn', message: `Non-standard heading(s): ${nonStd.slice(0, 4).map((h) => `"${h}"`).join(', ')}.`, why: 'ATS parsers map content using conventional headings like "Experience", "Education" and "Skills".' });
  } else {
    add({ id: 'headings', label: 'Section headings', status: 'pass', message: 'Standard section headings.' });
  }

  if (signals.multiColumn) add({ id: 'columns', label: 'Single-column layout', status: 'warn', message: 'Multi-column layout detected.', why: 'Many ATS parsers read left-to-right across columns, mixing sections together.' });
  else add({ id: 'columns', label: 'Single-column layout', status: 'pass', message: 'Simple single-column structure.' });

  if ((signals.tables ?? 0) > 0) add({ id: 'tables', label: 'Tables', status: 'warn', message: `${signals.tables} table(s) detected.`, why: 'Tables used for layout are frequently flattened or skipped by ATS parsers.' });
  if ((signals.textBoxes ?? 0) > 0) add({ id: 'textboxes', label: 'Text boxes', status: 'fail', message: `${signals.textBoxes} text box(es) detected.`, why: 'Text inside text boxes is commonly ignored entirely by ATS parsers.' });
  if ((signals.images ?? 0) > 0) add({ id: 'images', label: 'Images & graphics', status: 'warn', message: `${signals.images} image(s) detected (photo, logo or graphic).`, why: 'Images add no parseable content and can disrupt reading order. Photos are discouraged in many regions.' });
  else add({ id: 'images', label: 'Images & graphics', status: 'pass', message: 'No images or decorative graphics.' });
  if ((signals.iconGlyphs ?? 0) > 0) add({ id: 'icons', label: 'Icons', status: 'warn', message: `${signals.iconGlyphs} icon glyph(s) detected (e.g. icon-based contact info).`, why: 'Icon fonts extract as garbage characters; label contact details with words instead.' });
  if (signals.contactInHeader) add({ id: 'header', label: 'Headers & footers', status: 'warn', message: 'Contact details appear in the document header/footer.', why: 'Some ATS parsers skip header and footer regions, losing your contact information.' });
  else if (signals.headerFooterText) add({ id: 'header', label: 'Headers & footers', status: 'info', message: 'Header/footer text detected (not contact info).' });
  if ((signals.unusualFonts ?? []).length) add({ id: 'fonts', label: 'Fonts', status: 'warn', message: `Unusual font(s): ${signals.unusualFonts!.slice(0, 3).join(', ')}.`, why: 'Decorative or symbol fonts may not map to readable characters.' });
  else add({ id: 'fonts', label: 'Fonts', status: 'pass', message: fromFile ? 'Standard fonts.' : 'Template uses standard ATS-safe fonts.' });

  const docChars = (resumeToText(doc).match(UNUSUAL_CHAR_RE) ?? []).length + (signals.unusualCharacters ?? 0);
  if (docChars > 0) add({ id: 'chars', label: 'Special characters', status: docChars > 5 ? 'warn' : 'info', message: `${docChars} emoji/symbol character(s) found.`, why: 'Emoji and private-use symbols often become "?" or boxes after parsing.' });

  const p = doc.personal;
  const missing = [!p.email && 'email', !p.phone && 'phone', !p.name && 'name'].filter(Boolean) as string[];
  if (missing.length) add({ id: 'contact', label: 'Contact information', status: missing.includes('email') || missing.includes('name') ? 'fail' : 'warn', message: `Missing ${missing.join(', ')}.`, why: 'Recruiters and ATS records need a reliable way to identify and reach you.' });
  else add({ id: 'contact', label: 'Contact information', status: 'pass', message: 'Name, email and phone present as plain text.' });

  const dates = [...entryItems(doc).flatMap(({ item: e }) => [e.startDate, e.current ? '' : e.endDate]), ...doc.education.flatMap((e) => [e.startDate, e.endDate])].filter((d) => d && d.trim());
  const bad = dates.filter((d) => parseLooseDate(d) === null && !/expected/i.test(d));
  if (bad.length) add({ id: 'dates', label: 'Date formats', status: 'warn', message: `Unrecognised date format(s): ${bad.slice(0, 3).join(', ')}.`, why: 'Consistent formats like "Jan 2024" or "2024" let ATS compute your experience correctly.' });
  else if (dates.length) add({ id: 'dates', label: 'Date formats', status: 'pass', message: 'Dates are in a consistent, parseable format.' });

  const penalty = checks.reduce((s, c) => s + (c.status === 'fail' ? 25 : c.status === 'warn' ? 10 : 0), 0);
  return { checks, score: Math.max(0, 100 - penalty) };
}
