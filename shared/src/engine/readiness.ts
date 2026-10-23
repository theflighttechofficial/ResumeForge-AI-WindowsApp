import type { ResumeDocument } from '../schema/resume';
import type {
  BulletInsight,
  CriticalCheck,
  ExportValidationResult,
  FormattingCheck,
  FormattingSignals,
  Importance,
  JobIntelligence,
  JobMatchReport,
  KeywordMatch,
  KeywordStrength,
  LengthReport,
  ReadinessBlocker,
  ReadinessReport,
  ReadinessStatus,
  RedundancyReport,
  ScoreComponent,
  SectionStatus,
  StuffingReport,
  SummaryInsight,
} from '../schema/analysis';
import { BULLET_SECTIONS, entryItems, normalizeLayout, projectItems, provenanceKey, workEntries } from '../schema/resume';
import { resumeFragments, resumeToText } from './corpus';
import { findTerms, HARD_SKILL_CATEGORIES } from './taxonomy';
import { clamp, round1, words } from './text';

/**
 * ATS READINESS ENGINE
 * ---------------------------------------------------------------------------
 * A deterministic benchmark. It is deliberately independent of the optimizer:
 * the optimizer can only change the resume, never these weights or rules
 * (they are frozen below), and every optimization pass is re-scored here.
 *
 * The score measures how well a resume can be parsed and how well it matches
 * the job description the user provided. It is NOT a prediction of whether any
 * specific employer's ATS will advance the application.
 */
export const READINESS_WEIGHTS = Object.freeze({
  parsing: 20,
  keywords: 20,
  relevance: 15,
  skills: 15,
  structure: 10,
  quality: 10,
  formatting: 5,
  completeness: 5,
} as const);

export const READINESS_THRESHOLD = 80;

export const READINESS_DISCLAIMER =
  'ATS systems vary by employer and configuration. This score is an optimization benchmark, not a guarantee of progression.';

const IMPORTANCE_WEIGHT: Readonly<Record<Importance, number>> = Object.freeze({ critical: 3, important: 2, nice: 1 });
const STRENGTH_CREDIT: Readonly<Record<KeywordStrength, number>> = Object.freeze({ strong: 1, implied: 0.75, listed: 0.7, mentioned: 0.5, missing: 0 });

export const STATUS_LABELS: Readonly<Record<ReadinessStatus, string>> = Object.freeze({
  excellent: 'Excellent ATS Readiness',
  ready: 'ATS Ready',
  needs_improvement: 'Needs Improvement',
  significant: 'Significant Optimization Needed',
  not_ready: 'Not ATS Ready',
  action_required: 'Action Required',
  baseline: 'Baseline only — add a job description',
});

export function statusForScore(score: number): ReadinessStatus {
  if (score >= 90) return 'excellent';
  if (score >= 80) return 'ready';
  if (score >= 70) return 'needs_improvement';
  if (score >= 50) return 'significant';
  return 'not_ready';
}

export interface ReadinessInput {
  doc: ResumeDocument;
  structure: SectionStatus[];
  formatting: { checks: FormattingCheck[]; score: number };
  bullets: BulletInsight[];
  redundancy: RedundancyReport;
  length: LengthReport;
  summary: SummaryInsight;
  keywords: KeywordMatch[];
  match: JobMatchReport | null;
  job: JobIntelligence | null;
  signals: FormattingSignals;
  exportValidation?: ExportValidationResult | null;
  studentMode?: boolean;
  /** Resume Quality (0–100) computed by the quality model */
  quality: number;
  jobContext?: { company?: string; role?: string } | null;
}

// ---------------------------------------------------------------------------
// Keyword stuffing protection
// ---------------------------------------------------------------------------

export function detectStuffing(doc: ResumeDocument): StuffingReport {
  const details: string[] = [];
  const body = resumeFragments(doc).filter((f) => (BULLET_SECTIONS as readonly string[]).includes(f.section) || f.section === 'summary');
  const counts = findTerms(body.filter((f) => f.kind !== 'skill').map((f) => f.text).join('\n'));
  for (const [term, hit] of counts) if (hit.count > 5) details.push(`“${term}” appears ${hit.count} times in your experience, projects and summary.`);
  for (const f of body) {
    if (f.kind !== 'bullet' && f.kind !== 'summary') continue;
    const n = findTerms(f.text).size;
    const w = words(f.text).length;
    if (n >= 5 && w / n < 3) details.push(`A ${f.kind === 'summary' ? 'summary' : 'bullet'} in ${f.label} reads like a keyword list rather than a description of work.`);
  }
  const allSkills = doc.skills.technical.length + doc.skills.tools.length + doc.skills.softSkills.length;
  if (allSkills > 45) details.push(`Your Skills section lists ${allSkills} items — very long lists read as keyword stuffing.`);
  return { flagged: details.length > 0, details: details.slice(0, 5) };
}

// ---------------------------------------------------------------------------

function exportCheck(v: ExportValidationResult | null | undefined, id: string): boolean | null {
  if (!v) return null;
  const c = v.checks.find((x) => x.id === id);
  return c ? c.ok : null;
}

const comp = (key: ScoreComponent['key'], label: string, score: number, available: boolean, explanation: string, details: string[]): ScoreComponent => ({
  key,
  label,
  max: READINESS_WEIGHTS[key],
  score: available ? round1(clamp(score, 0, READINESS_WEIGHTS[key])) : 0,
  available,
  explanation,
  details,
});

function roleFamily(job: JobIntelligence | null): 'software' | 'data' | 'ml' | 'other' {
  if (!job) return 'other';
  const r = `${job.role} ${job.requiredSkills.join(' ')}`.toLowerCase();
  if (/machine learning|ml engineer|ai engineer|deep learning|data scien/.test(r)) return 'ml';
  if (/analyst|business intelligence|\bbi\b|data analy/.test(r)) return 'data';
  if (/engineer|developer|sde|software|frontend|backend|full[- ]?stack/.test(r)) return 'software';
  return 'other';
}

export function evaluateReadiness(i: ReadinessInput): ReadinessReport {
  const { doc, match, job, signals } = i;
  const v = i.exportValidation ?? null;
  const p = doc.personal;
  const hasJob = Boolean(match && job);
  const student = i.studentMode ?? i.length.experienceLevel === 'student';
  const hasSkills = doc.skills.technical.length + doc.skills.tools.length + doc.skills.softSkills.length > 0;
  const fromFile = signals.source !== 'builder';

  // ======================= 1. Parsing compatibility (20) =======================
  const pd: string[] = [];
  let parsing = 0;
  // A resume with almost no content has nothing for an ATS to parse.
  const hasContent = resumeToText(doc).replace(/\s+/g, ' ').trim().length >= 150;
  const textOk = hasContent && !signals.likelyScanned && (exportCheck(v, 'text') ?? true) && (!fromFile || (signals.textLength ?? 999) >= 150);
  parsing += textOk ? 6 : 0;
  pd.push(textOk ? 'Text is fully extractable (6/6)' : 'Text could not be reliably extracted (0/6)');
  const nameOk = Boolean(p.name.trim()) && (exportCheck(v, 'name') ?? true);
  const emailOk = Boolean(p.email.trim()) && (exportCheck(v, 'email') ?? true);
  const contactPts = (nameOk ? 1.5 : 0) + (emailOk ? 1.5 : 0) + (p.phone || p.linkedin ? 1 : 0);
  parsing += contactPts;
  pd.push(`Contact details parseable (${contactPts}/4)`);
  const headingCheck = i.formatting.checks.find((c) => c.id === 'headings');
  const headingsExport = exportCheck(v, 'headings');
  const headingPts = !hasContent ? 0 : headingsExport === false ? 1 : headingCheck?.status === 'pass' ? 4 : 2;
  parsing += headingPts;
  pd.push(`Section headings detectable (${headingPts}/4)`);
  const orderOk = hasContent && !signals.multiColumn && headingsExport !== false && (exportCheck(v, 'columns') ?? true);
  parsing += orderOk ? 3 : 0;
  pd.push(orderOk ? 'Logical single-column reading order (3/3)' : 'Reading order may be scrambled (0/3)');
  const imgPts = !hasContent ? 0 : (signals.textBoxes ?? 0) > 0 ? 0 : (signals.images ?? 0) > 0 || (signals.iconGlyphs ?? 0) > 0 ? 1.5 : 3;
  parsing += imgPts;
  pd.push(`No content hidden in images, icons or text boxes (${imgPts}/3)`);
  const roundTrip = v ? v.checks.filter((c) => c.id.startsWith('roundtrip') && !c.ok).length : 0;
  if (roundTrip) { parsing -= 2 * roundTrip; pd.push(`Re-parsing the exported PDF lost structure (−${2 * roundTrip})`); }
  if (v) pd.push('Measured on the actual exported PDF.');

  // ======================= 2. Keyword alignment (20) =======================
  const stuffing = detectStuffing(doc);
  let keywordsPts = 0;
  const kd: string[] = [];
  if (hasJob) {
    const total = i.keywords.reduce((s, k) => s + IMPORTANCE_WEIGHT[k.importance], 0) || 1;
    const got = i.keywords.reduce((s, k) => s + IMPORTANCE_WEIGHT[k.importance] * STRENGTH_CREDIT[k.strength], 0);
    keywordsPts = (got / total) * READINESS_WEIGHTS.keywords * (stuffing.flagged ? 0.85 : 1);
    const by = (st: KeywordStrength) => i.keywords.filter((k) => k.strength === st).length;
    kd.push(`Demonstrated in experience/projects: ${by('strong')}`, `Implied by supporting technology: ${by('implied')}`, `Listed in Skills only: ${by('listed')}`, `Mentioned only in summary/education: ${by('mentioned')}`, `Missing: ${by('missing')} of ${i.keywords.length}`);
    if (stuffing.flagged) kd.push('Keyword-stuffing penalty applied (×0.85).');
  }

  // ======================= 3. Job relevance (15) =======================
  let relevance = 0;
  const rd: string[] = [];
  if (match && job) {
    const c = match.components;
    const internish = job.seniority === 'intern' || job.seniority === 'entry';
    const hasEntries = entryItems(doc).length + projectItems(doc).length >= (student ? 2 : 1);
    const years = student && internish ? (hasEntries ? 1 : 0.5) : c.years;
    relevance = 8 * c.responsibilities + 4 * c.title + 3 * years;
    rd.push(`Responsibilities covered by your bullets: ${Math.round(c.responsibilities * 100)}% (${round1(8 * c.responsibilities)}/8)`);
    rd.push(`Role/title alignment: ${Math.round(c.title * 100)}% (${round1(4 * c.title)}/4)`);
    rd.push(student && internish ? `Experience requirement: student mode — projects and internships count (${round1(3 * years)}/3)` : `Experience: ${match.yearsFound} yrs${match.yearsRequired !== null ? ` vs ${match.yearsRequired}+ required` : ''} (${round1(3 * years)}/3)`);
  }

  // ======================= 4. Skills alignment (15) =======================
  let skills = 0;
  const sd: string[] = [];
  if (match) {
    skills = (match.skills / 100) * READINESS_WEIGHTS.skills;
    const hard = i.keywords.filter((k) => HARD_SKILL_CATEGORIES.includes(k.category));
    sd.push(`Hard skills matched: ${hard.filter((k) => k.matched).length}/${hard.length}`, `Matched skills demonstrated in work, not just listed: ${hard.filter((k) => k.strength === 'strong' || k.strength === 'implied').length}`);
  }

  // ======================= 5. Structure (10) =======================
  const hasBody = entryItems(doc).length > 0 || projectItems(doc).length > 0;
  let structure = (hasBody ? 2 : 0) + (doc.education.length ? 2 : 0) + (hasSkills ? 2 : 0);
  const stdD: string[] = [`Core sections (experience or projects, education, skills): ${structure}/6`];
  const order = normalizeLayout(doc.layout).sectionOrder.filter((k) => !doc.layout.hiddenSections.includes(k));
  const pos = (k: string) => { const x = order.indexOf(k as never); return x < 0 ? 99 : x; };
  const orderPts = student
    ? Math.min(pos('education'), pos('projects'), pos('experience')) <= 2 ? 2 : 1
    : pos('experience') < pos('education') || !workEntries(doc).length ? 2 : 1;
  structure += orderPts;
  stdD.push(`Section order suits ${student ? 'a student/early-career' : 'an experienced'} profile: ${orderPts}/2`);
  const dateCheck = i.formatting.checks.find((c) => c.id === 'dates');
  const datePts = !dateCheck ? 1 : dateCheck.status === 'pass' ? 2 : 0.5;
  structure += datePts;
  stdD.push(`Parseable dates: ${datePts}/2`);

  // ======================= 6. Content quality (10) =======================
  const b = i.bullets;
  let quality = 0;
  const qd: string[] = [];
  if (b.length) {
    const avg = b.reduce((s, x) => s + x.score, 0) / b.length;
    const quant = b.filter((x) => x.hasMetric).length / b.length;
    quality += (avg / 100) * 5 + quant * 3;
    qd.push(`Average bullet strength: ${Math.round(avg)}/100`, `Bullets with measurable results: ${b.filter((x) => x.hasMetric).length}/${b.length}`);
  } else qd.push('No experience or project bullets to evaluate.');
  const redundancyIssues = i.redundancy.verbCounts.length + i.redundancy.duplicateBullets.length;
  const cleanPts = stuffing.flagged ? 0 : Math.max(0, 2 - 0.5 * redundancyIssues);
  quality += cleanPts;
  qd.push(`Natural, non-repetitive language: ${cleanPts}/2${stuffing.flagged ? ' (keyword stuffing detected)' : ''}`);

  // ======================= 7. Formatting (5) & 8. Completeness (5) =======================
  const formatting = (i.formatting.score / 100) * READINESS_WEIGHTS.formatting;
  // students: internships, research, hackathons, open source and leadership all count as substantive entries
  const entries = student ? entryItems(doc).length + projectItems(doc).length : workEntries(doc).length + doc.projects.length + doc.openSource.length + doc.research.length;
  const completeness = (doc.summary.trim() ? 1 : 0) + (p.linkedin || p.github || p.portfolio ? 1 : 0) + (hasSkills ? 1 : 0) + (doc.education.length ? 1 : 0) + (entries >= 2 ? 1 : 0);
  const cd = [
    !doc.summary.trim() && 'Missing: professional summary',
    !(p.linkedin || p.github || p.portfolio) && 'Missing: LinkedIn, GitHub or portfolio link',
    entries < 2 && `Only ${entries} ${student ? 'project/experience' : 'experience/project'} entr${entries === 1 ? 'y' : 'ies'}`,
  ].filter(Boolean) as string[];

  const categories: ScoreComponent[] = [
    comp('parsing', 'Parsing Compatibility', parsing, true, 'Can an ATS extract your text, contact details and sections in the right order?', pd),
    comp('keywords', 'Keyword Alignment', keywordsPts, hasJob, 'Job keywords weighted by importance — with more credit when backed by real evidence than when merely listed.', kd),
    comp('relevance', 'Job Relevance', relevance, hasJob, 'Do your bullets cover the job’s responsibilities, and does your profile fit the role and level?', rd),
    comp('skills', 'Skills Alignment', skills, hasJob, 'Coverage of the job’s hard skills, with credit for skills demonstrated in experience or projects.', sd),
    comp('structure', 'Resume Structure', structure, true, 'Standard sections in a sensible order with parseable dates.', stdD),
    comp('quality', 'Content Quality', quality, true, 'Strong, specific, quantified bullets in natural language (no keyword stuffing).', qd),
    comp('formatting', 'Formatting', formatting, true, 'Single column, standard fonts, no tables/text boxes/icons.', [`Formatting checks: ${i.formatting.score}/100`]),
    comp('completeness', 'Completeness', completeness, true, 'Summary, profile link, skills, education and at least two substantive entries.', cd),
  ];
  const avail = categories.filter((c) => c.available);
  const score = Math.round((avail.reduce((s, c) => s + c.score, 0) / avail.reduce((s, c) => s + c.max, 0)) * 100);

  // ======================= Critical gate =======================
  const checks: CriticalCheck[] = [];
  const add = (c: CriticalCheck) => checks.push(c);
  add({ id: 'text', label: 'Text can be extracted', passed: textOk, detail: textOk ? 'All text is selectable and extractable.' : !hasContent ? 'The resume has too little text content to parse yet.' : 'Little or no selectable text — the resume looks image-based.', fix: !hasContent ? 'Add your experience or projects, education and skills.' : 'Rebuild or export the resume as a text-based PDF/DOCX (ResumeForge exports always are).' });
  const sectionsOk = hasBody && doc.education.length > 0 && hasSkills;
  add({ id: 'sections', label: 'Major sections detected', passed: sectionsOk, detail: sectionsOk ? 'Experience/projects, education and skills were all detected.' : `Not detected: ${[!hasBody && 'experience or projects', !doc.education.length && 'education', !hasSkills && 'skills'].filter(Boolean).join(', ')}.`, fix: 'Add the missing section(s) with standard headings.' });
  add({ id: 'contact', label: 'Contact information parseable', passed: nameOk && emailOk, detail: nameOk && emailOk ? 'Name and email are readable.' : `Could not read ${[!nameOk && 'name', !emailOk && 'email'].filter(Boolean).join(' and ')}.`, fix: 'Put your name and email as plain text at the top of the resume (not in a header, image or icon).' });
  const imagesOk = !((signals.likelyScanned && (signals.images ?? 0) > 0) || (signals.textBoxes ?? 0) > 0);
  add({ id: 'images', label: 'No important content inside images or text boxes', passed: imagesOk, detail: imagesOk ? 'All content is in the main text flow.' : (signals.textBoxes ?? 0) > 0 ? `${signals.textBoxes} text box(es) — their content is often skipped by parsers.` : 'Content appears to be embedded in images.', fix: 'Move all text into the main body of the document.' });
  add({ id: 'reading-order', label: 'Reading order intact', passed: orderOk, detail: orderOk ? 'Sections are read top to bottom in order.' : !hasContent ? 'Not enough content to establish a reading order.' : 'A multi-column layout or out-of-order headings can scramble sections when parsed.', fix: 'Use a single-column layout (all ResumeForge templates are single-column).' });
  // job-critical keywords absent while relevant evidence exists
  const hidden = hasJob ? i.keywords.filter((k) => k.importance === 'critical' && HARD_SKILL_CATEGORIES.includes(k.category) && (k.strength === 'implied' || k.strength === 'mentioned')) : [];
  add({ id: 'critical-keywords', label: 'Job-critical keywords stated where you have evidence', passed: hidden.length === 0, detail: hidden.length ? `Evidence exists but the keyword is not stated clearly: ${hidden.map((k) => k.term + (k.supporting?.length ? ` (you use ${k.supporting.join(', ')})` : '')).join('; ')}.` : hasJob ? 'Every critical keyword you have evidence for is stated explicitly.' : 'Add a job description to evaluate job-critical keywords.', fix: 'Name the skill explicitly in your Skills section and in the bullet where you used it — only if accurate.' });
  const existing = new Set<string>();
  for (const f of resumeFragments(doc)) existing.add(provenanceKey(f.target));
  const unverified = Object.entries(doc.provenance ?? {}).filter(([k, c]) => (c === 'unsupported' || c === 'needs-verification') && existing.has(k));
  add({ id: 'claims', label: 'No unsupported or unverified claims', passed: unverified.length === 0, detail: unverified.length ? `${unverified.length} statement(s) are marked as needing verification.` : 'Every generated change is verified, user-provided or a safe restructuring.', fix: 'Confirm or remove the flagged statements.' });
  const pdfOk = v ? Boolean(exportCheck(v, 'text') !== false && exportCheck(v, 'name') !== false && exportCheck(v, 'email') !== false) : true;
  add({ id: 'pdf-text', label: 'Exported PDF text intact', passed: pdfOk, detail: v ? (pdfOk ? 'Re-reading the exported PDF recovers your text, name and email.' : 'Some text could not be recovered from the exported PDF.') : 'Verified automatically when the readiness check runs on the server.', fix: 'Remove unusual characters/symbols and re-export.' });
  const parserOk = (signals.textBoxes ?? 0) === 0 && !(fromFile && (signals.tables ?? 0) > 0 && signals.multiColumn) && roundTrip === 0;
  add({ id: 'parser', label: 'No formatting that breaks parsing', passed: parserOk, detail: parserOk ? 'Structure survives a full parse round-trip.' : 'Layout tables, text boxes or a failed round-trip parse indicate parser failure risk.', fix: 'Rebuild with an ATS-safe template.' });
  const failed = checks.filter((c) => !c.passed);

  // ======================= Status & gate =======================
  let status: ReadinessStatus;
  if (!hasJob) status = 'baseline';
  else if (score >= READINESS_THRESHOLD && failed.length) status = 'action_required';
  else status = statusForScore(score);
  const ready = hasJob && score >= READINESS_THRESHOLD && failed.length === 0;

  // ======================= Blockers =======================
  const blockers: ReadinessBlocker[] = [];
  for (const c of failed) {
    blockers.push({ id: `critical:${c.id}`, kind: 'critical', title: c.label, detail: `${c.detail} ${c.fix}`, points: 0, fix: c.id === 'critical-keywords' ? 'user-input' : c.id === 'claims' ? 'user-input' : 'manual' });
  }
  if (hasJob) {
    const total = i.keywords.reduce((s, k) => s + IMPORTANCE_WEIGHT[k.importance], 0) || 1;
    for (const k of i.keywords) {
      const gap = 1 - STRENGTH_CREDIT[k.strength];
      if (gap <= 0.05 || k.category === 'soft') continue;
      const pts = round1((IMPORTANCE_WEIGHT[k.importance] * gap * READINESS_WEIGHTS.keywords) / total);
      if (pts < 0.4) continue;
      if (k.strength === 'missing') {
        blockers.push({ id: `kw:${k.term}`, kind: 'keyword', term: k.term, title: `Missing job-specific keyword: ${k.term}`, detail: `${k.required ? 'Required' : k.preferred ? 'Preferred' : 'Mentioned'} in the job description but not in your resume. Add it only if you have real experience with it.`, points: pts, fix: 'user-input' });
      } else if (k.strength === 'listed') {
        blockers.push({ id: `ev:${k.term}`, kind: 'evidence', term: k.term, title: `Weak evidence: ${k.term}`, detail: `${k.term} is listed in your skills but no experience or project shows you using it. Describe where you used it, if you have.`, points: pts, fix: 'user-input' });
      } else if (k.strength === 'implied' || k.strength === 'mentioned') {
        blockers.push({ id: `st:${k.term}`, kind: 'keyword', term: k.term, title: `State ${k.term} explicitly`, detail: k.supporting?.length ? `Your work with ${k.supporting.join(', ')} demonstrates ${k.term}, but the term itself isn’t stated.` : `${k.term} is only mentioned in your summary or education.`, points: pts, fix: k.strength === 'mentioned' ? 'auto' : 'user-input' });
      }
    }
  }
  const catGap = (key: ScoreComponent['key']) => { const c = categories.find((x) => x.key === key)!; return c.available ? round1(c.max - c.score) : 0; };
  if (catGap('quality') >= 2) {
    const weak = b.filter((x) => x.score < 70).length;
    const noMetric = b.filter((x) => !x.hasMetric).length;
    blockers.push({ id: 'content', kind: 'content', title: weak ? `${weak} weak bullet${weak === 1 ? '' : 's'}` : 'Missing measurable results', detail: `${weak ? `${weak} bullet(s) open weakly or lack specifics. ` : ''}${noMetric ? `${noMetric} bullet(s) have no measurable result — answer the smart questions to add real numbers.` : ''}`.trim(), points: catGap('quality'), fix: weak ? 'auto' : 'user-input' });
  }
  if (catGap('relevance') >= 3 && match) {
    const uncovered = match.responsibilities.filter((r) => r.score < 0.3).slice(0, 2).map((r) => `“${r.text}”`);
    if (uncovered.length) blockers.push({ id: 'relevance', kind: 'relevance', title: 'Job responsibilities not reflected', detail: `No bullet clearly covers ${uncovered.join(' or ')}. If you’ve done similar work, describe it using the job’s wording.`, points: catGap('relevance'), fix: 'user-input' });
  }
  const fmtIssues = i.formatting.checks.filter((c) => c.status === 'warn' || c.status === 'fail');
  if (catGap('formatting') + (orderOk ? 0 : 3) >= 1 && fmtIssues.length) {
    blockers.push({ id: 'formatting', kind: 'formatting', title: 'Formatting issue', detail: fmtIssues.map((c) => c.message).slice(0, 2).join(' '), points: round1(catGap('formatting') + catGap('parsing')), fix: 'manual' });
  }
  if (catGap('structure') >= 2) {
    blockers.push({ id: 'structure', kind: 'structure', title: 'Resume structure', detail: stdD.filter((d) => !/(6\/6|2\/2)$/.test(d)).join(' · '), points: catGap('structure'), fix: 'manual' });
  }
  if (catGap('completeness') >= 1 && cd.length) blockers.push({ id: 'completeness', kind: 'structure', title: 'Incomplete profile', detail: cd.join(' · '), points: catGap('completeness'), fix: 'manual' });
  if (stuffing.flagged) blockers.push({ id: 'stuffing', kind: 'content', title: 'Keyword stuffing detected', detail: stuffing.details.join(' '), points: 3, fix: 'manual' });

  // Most valuable first; criticals always on top. When already ready, keep only small polish items.
  blockers.sort((a, b2) => (a.kind === 'critical' ? -1 : 0) - (b2.kind === 'critical' ? -1 : 0) || b2.points - a.points);

  const shown = (ready ? blockers.filter((x) => x.kind !== 'critical') : blockers).slice(0, 8);

  // ======================= Narrative =======================
  const company = (i.jobContext?.company ?? job?.company ?? '').trim();
  const role = (i.jobContext?.role ?? job?.role ?? '').trim();
  const jobContext = hasJob ? { company, role, basis: `Based on the job description provided${company || role ? ` for this ${[company, role].filter(Boolean).join(' ')} position` : ''}.` } : null;
  let headline: string;
  if (status === 'baseline') headline = 'Add the job description you are applying to — ATS Readiness is always measured against a specific job.';
  else if (ready) headline = 'This resume passes our ATS compatibility benchmark and is strongly aligned with the provided job description.';
  else if (status === 'action_required') headline = `The score is above ${READINESS_THRESHOLD}, but ${failed.length} critical issue${failed.length === 1 ? '' : 's'} must be fixed before this resume is ATS Ready.`;
  else headline = `${blockers.length > shown.length ? `${shown.length} highest-impact` : shown.length} issue${shown.length === 1 ? '' : 's'} preventing ATS Ready status.`;

  // General recommendations — clearly separated from verified job requirements.
  const general: string[] = [];
  const fam = roleFamily(job);
  if ((fam === 'software' || fam === 'ml') && !p.github) general.push('Add your GitHub profile link — reviewers for engineering roles commonly look for code.');
  if (fam === 'software' && doc.projects.some((x) => !x.link)) general.push('Link the repository or live demo for each project.');
  if (student && !doc.coursework.length) general.push('List 4–8 relevant courses under Relevant Coursework.');
  if ((fam === 'software' || fam === 'ml') && student && !doc.openSource.length && !doc.hackathons.length) general.push('Hackathons and open-source contributions are strong signals for student engineering roles — add any you have.');
  if (doc.projects.some((x) => !x.technologies.length)) general.push('List the tech stack for every project.');
  if (fam === 'ml' && doc.projects.some((x) => x.bullets.every((bb) => !/\d/.test(bb)))) general.push('For ML projects, state the dataset and the evaluation metric you achieved.');
  if (fam === 'data' && !p.portfolio && !p.github) general.push('Link a portfolio of dashboards or notebooks.');
  if (student && doc.education.every((e) => !e.details.length)) general.push('Add relevant coursework under Education.');
  if (student && !doc.achievements.length) general.push('Include hackathons, competitions or leadership roles under Achievements, if you have them.');

  return {
    score,
    threshold: READINESS_THRESHOLD,
    status,
    statusLabel: STATUS_LABELS[status],
    ready,
    headline,
    disclaimer: READINESS_DISCLAIMER,
    categories,
    criticalChecks: checks,
    blockers: shown,
    jobContext,
    studentMode: student,
    exportVerified: Boolean(v),
    stuffing,
    generalRecommendations: general.slice(0, 5),
    headlineScores: { readiness: score, jobMatch: match ? match.overall : null, quality: i.quality },
  };
}
