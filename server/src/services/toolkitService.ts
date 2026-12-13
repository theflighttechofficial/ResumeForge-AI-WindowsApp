import {
  allSkills,
  entryItems,
  extractMetrics,
  findWeakPhrase,
  ITEM_LABELS,
  matchKeywords,
  projectItems,
  resumeToText,
  ruleRewriteBullet,
  STRONG_VERBS,
  stricterTruth,
  verifyRewrite,
  type CoverLetterResult,
  type InterviewPrepResult,
  type InterviewQuestion,
  type JobIntelligence,
  type JobRecord,
  type ResumeDocument,
  type SectionRewriteResult,
  type TruthStatus,
  type WritingCheckResult,
  type WritingIssue,
} from '@resumeforge/shared';
import { ai } from '../ai/aiService';
import { coverLetterTask, optimizationTask } from '../ai/tasks';
import { AIError, badRequest, userMessageForAI } from '../lib/errors';
import { logger } from '../lib/logger';
import { itemContext, resumeFacts, skillsAndTech } from './assistService';

const words = (s: string) => s.trim().split(/\s+/).filter(Boolean);
const firstWord = (s: string) => words(s)[0]?.toLowerCase().replace(/[^a-z]/g, '') ?? '';
const join = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);

/** Every bullet with where it lives, for checks and rewrites. */
function bulletsOf(doc: ResumeDocument) {
  const out: Array<{ itemId: string; label: string; current: boolean; text: string; index: number }> = [];
  for (const { section, item } of entryItems(doc)) item.bullets.forEach((text, index) => out.push({ itemId: item.id, label: `${ITEM_LABELS[section]}: ${[item.role, item.company].filter(Boolean).join(' at ')}`, current: item.current, text, index }));
  for (const { section, item } of projectItems(doc)) item.bullets.forEach((text, index) => out.push({ itemId: item.id, label: `${ITEM_LABELS[section]}: ${item.name}`, current: false, text, index }));
  return out;
}

// ---------------------------------------------------------------------------
// Writing check — fully offline
// ---------------------------------------------------------------------------

const PRESENT_VERB_RE = /^(develop|build|design|manage|lead|create|maintain|write|analy[sz]e|implement|support|work|handle|coordinate|test|deploy)s?\b/i;
const PASSIVE_RE = /\b(?:was|were|been|being|is|are)\s+(?:\w+ly\s+)?\w+(?:ed|en|wn|lt|ght)\b(?:\s+by\b)?/i;
const FIRST_PERSON_RE = /\b(?:i|me|my|we|our)\b/i;

export function writingCheck(doc: ResumeDocument): WritingCheckResult {
  const issues: WritingIssue[] = [];
  const add = (i: Omit<WritingIssue, 'id'>) => issues.push({ id: `w${issues.length + 1}`, ...i });
  const bullets = bulletsOf(doc);

  const openers = new Map<string, number>();
  for (const b of bullets) {
    const v = firstWord(b.text);
    if (v) openers.set(v, (openers.get(v) ?? 0) + 1);
  }
  const seen = new Map<string, string>();

  for (const b of bullets) {
    const n = words(b.text).length;
    const where = { itemId: b.itemId, label: b.label, index: b.index, text: b.text };
    const weak = findWeakPhrase(b.text);
    if (n > 35) add({ ...where, kind: 'too_long', severity: 'warn', message: `Long bullet (${n} words). Recruiters skim: aim for 15–30 words, or split it in two.` });
    if (n < 6) add({ ...where, kind: 'too_short', severity: 'warn', message: 'Very short. Add what you used and what changed because of it.' });
    if (weak) add({ ...where, kind: 'weak_opening', severity: 'fail', message: `Opens with “${weak}”. Lead with what you did.`, fix: ruleRewriteBullet(b.text) ?? undefined });
    else if (!STRONG_VERBS.has(firstWord(b.text)) && !PRESENT_VERB_RE.test(b.text)) add({ ...where, kind: 'no_action_verb', severity: 'info', message: 'Does not start with an action verb.' });
    if (!b.current && PRESENT_VERB_RE.test(b.text)) add({ ...where, kind: 'tense', severity: 'warn', message: 'Present tense in a past role. Use past tense (e.g. “Developed”).' });
    if (PASSIVE_RE.test(b.text)) add({ ...where, kind: 'passive', severity: 'info', message: 'Passive voice hides who did the work. Say what you did.' });
    if (FIRST_PERSON_RE.test(b.text)) add({ ...where, kind: 'first_person', severity: 'warn', message: 'Resumes leave out “I”, “my” and “we”.', fix: ruleRewriteBullet(b.text) ?? undefined });
    const key = b.text.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    if (key && seen.has(key)) add({ ...where, kind: 'duplicate', severity: 'warn', message: `Same bullet as in ${seen.get(key)}.` });
    else seen.set(key, b.label);
  }
  for (const [verb, count] of openers) {
    if (count >= 3 && verb.length > 2) add({ kind: 'repeated_verb', severity: 'info', message: `${count} bullets start with “${verb.charAt(0).toUpperCase() + verb.slice(1)}”. Vary the verbs so each line reads distinct.` });
  }
  const withMetric = bullets.filter((b) => extractMetrics(b.text).length > 0).length;
  if (bullets.length >= 4 && withMetric / bullets.length < 0.3) add({ kind: 'few_metrics', severity: 'warn', message: `Only ${withMetric} of ${bullets.length} bullets show a number. Add real counts, sizes, time saved or results where you know them.` });
  const sw = words(doc.summary).length;
  if (doc.summary && (sw < 20 || sw > 90)) add({ kind: 'summary_length', severity: 'info', message: `Summary is ${sw} words. 35–70 words reads best.` });
  if (doc.summary && FIRST_PERSON_RE.test(doc.summary)) add({ kind: 'first_person', severity: 'info', message: 'Summary uses first person. Most resumes write it without “I”.' });

  const weight = { fail: 6, warn: 3, info: 1 } as const;
  const penalty = issues.reduce((sum, i) => sum + weight[i.severity], 0);
  const score = Math.max(0, Math.min(100, Math.round(100 - (penalty * 100) / Math.max(30, bullets.length * 6))));
  return { score, bulletCount: bullets.length, issues };
}

// ---------------------------------------------------------------------------
// Cover letter — AI when available, otherwise composed from resume facts
// ---------------------------------------------------------------------------

export interface CoverLetterInput {
  job: JobIntelligence | null;
  jobRecord: JobRecord | null;
  tone: 'professional' | 'warm' | 'concise';
  hiringManager?: string;
}

function templateCoverLetter(doc: ResumeDocument, input: CoverLetterInput): string[] {
  const role = input.jobRecord?.role || input.job?.role || 'the open role';
  const company = input.jobRecord?.company || input.job?.company || 'your team';
  const exp = entryItems(doc)[0]?.item;
  const proj = projectItems(doc)[0]?.item;
  const matched = input.job ? matchKeywords(doc, input.job).filter((k) => k.matched && k.category !== 'soft' && k.category !== 'domain').map((k) => k.term).slice(0, 4) : [];
  const skills = matched.length ? matched : allSkills(doc).filter((s) => !doc.skills.softSkills.includes(s)).slice(0, 4);
  const best = [...entryItems(doc).flatMap((e) => e.item.bullets), ...projectItems(doc).flatMap((p) => p.item.bullets)].find((b) => extractMetrics(b).length > 0);
  const edu = doc.education[0];
  const out: string[] = [];
  out.push(`I am applying for the ${role} position at ${company}.${skills.length ? ` My experience with ${join(skills)} matches what the role asks for.` : ''}`);
  if (exp) out.push(`As ${exp.role}${exp.company ? ` at ${exp.company}` : ''}, I ${exp.bullets[0] ? exp.bullets[0].charAt(0).toLowerCase() + exp.bullets[0].slice(1).replace(/\.$/, '') : 'worked on the team’s core projects'}.${best && best !== exp.bullets[0] ? ` I also ${best.charAt(0).toLowerCase() + best.slice(1).replace(/\.$/, '')}.` : ''}`);
  else if (proj) out.push(`In my project ${proj.name}, I ${proj.bullets[0] ? proj.bullets[0].charAt(0).toLowerCase() + proj.bullets[0].slice(1).replace(/\.$/, '') : `worked with ${proj.technologies.slice(0, 3).join(', ')}`}.`);
  if (edu) out.push(`I studied ${[edu.degree, edu.field].filter(Boolean).join(' in ')}${edu.institution ? ` at ${edu.institution}` : ''}.`);
  out.push(input.tone === 'concise' ? `I would welcome the chance to discuss how I can help ${company}.` : `I would welcome the chance to talk about how my experience can help ${company}. Thank you for your time and consideration.`);
  return out;
}

export async function coverLetter(doc: ResumeDocument, input: CoverLetterInput): Promise<CoverLetterResult> {
  const corpus = resumeToText(doc);
  const greeting = input.hiringManager?.trim() ? `Dear ${input.hiringManager.trim()},` : 'Dear Hiring Manager,';
  const signoff = `Sincerely,\n${doc.personal.name || ''}`.trim();
  const check = (paragraphs: string[], self: TruthStatus = 'SUPPORTED') => {
    const c = verifyRewrite({ original: '', suggested: paragraphs.join(' '), context: corpus, corpus });
    return { truthStatus: stricterTruth(self, c.status), truthReasons: c.reasons };
  };
  let notice: string | null = null;
  try {
    const matched = input.job ? matchKeywords(doc, input.job).filter((k) => k.matched).map((k) => k.term).slice(0, 12) : [];
    const res = await ai().generate(coverLetterTask, {
      facts: resumeFacts(doc),
      role: input.jobRecord?.role || input.job?.role || '',
      company: input.jobRecord?.company || input.job?.company || '',
      responsibilities: input.job?.responsibilities.slice(0, 8) ?? [],
      matchedKeywords: matched,
      tone: input.tone,
    });
    const paragraphs = res.output.paragraphs.map((p) => p.trim()).filter(Boolean);
    if (paragraphs.length >= 2) return { greeting, paragraphs, signoff, aiUsed: true, aiModel: res.model, notice: res.notice, ...check(paragraphs, res.output.selfAssessment) };
    notice = 'The AI answer was too short. Showing a letter composed from your resume instead.';
  } catch (err) {
    if (!(err instanceof AIError)) throw err;
    logger.warn('cover letter AI failed; using template', { kind: err.kind });
    notice = `${userMessageForAI(err.kind)} Showing a letter composed from your resume instead.`;
  }
  const paragraphs = templateCoverLetter(doc, input);
  return { greeting, paragraphs, signoff, aiUsed: false, aiModel: null, notice, ...check(paragraphs) };
}

// ---------------------------------------------------------------------------
// Interview prep — offline, from the resume and the job
// ---------------------------------------------------------------------------

export function interviewPrep(doc: ResumeDocument, job: JobIntelligence | null): InterviewPrepResult {
  const qs: InterviewQuestion[] = [];
  const add = (q: Omit<InterviewQuestion, 'id'>) => qs.push({ id: `q${qs.length + 1}`, ...q });
  const role = job?.role || entryItems(doc)[0]?.item.role || doc.personal.headline || 'this role';

  add({ category: 'Opening', question: 'Tell me about yourself.', why: 'Almost every interview starts here.', talkingPoints: [doc.personal.headline || entryItems(doc)[0]?.item.role || '', doc.summary ? doc.summary.split(/(?<=[.!?])\s+/)[0] : '', job ? `Why ${role} is the next step for you` : ''].filter(Boolean) });

  for (const { section, item } of entryItems(doc).slice(0, 3)) {
    const metric = item.bullets.find((b) => extractMetrics(b).length > 0);
    add({ category: 'Experience', question: `What did you own as ${item.role}${item.company ? ` at ${item.company}` : ''}, and what changed because of your work?`, why: `From your ${ITEM_LABELS[section].toLowerCase()} entry.`, talkingPoints: item.bullets.slice(0, 3) });
    if (metric) add({ category: 'Behavioural', question: `Walk me through how you achieved this: “${metric.replace(/\.$/, '')}”.`, why: 'Interviewers probe the numbers on your resume.', talkingPoints: ['Situation: what was the problem?', 'Task: what were you asked to do?', 'Action: what did you do yourself?', `Result: ${extractMetrics(metric).join(', ')}`] });
  }
  for (const { item } of projectItems(doc).slice(0, 2)) {
    add({ category: 'Projects', question: `Why did you build ${item.name}, and what was the hardest technical decision?`, why: 'Projects show how you think.', talkingPoints: [item.description, item.technologies.length ? `Stack: ${item.technologies.join(', ')}` : '', ...item.bullets.slice(0, 2)].filter(Boolean) });
  }
  if (job) {
    const kws = matchKeywords(doc, job).filter((k) => k.category !== 'soft' && k.category !== 'domain');
    for (const k of kws.filter((k) => k.matched).slice(0, 4)) {
      const evidence = bulletsOf(doc).find((b) => b.text.toLowerCase().includes(k.term.toLowerCase()));
      add({ category: 'Skills', question: `How have you used ${k.term}? Give a specific example.`, why: `${job.role || 'The job'} asks for ${k.term}.`, talkingPoints: evidence ? [evidence.text, `Where: ${evidence.label}`] : [`Your resume lists ${k.term} — prepare one concrete example.`] });
    }
    for (const k of kws.filter((k) => !k.matched).slice(0, 3)) {
      add({ category: 'Gaps', question: `This role uses ${k.term}. How would you get up to speed?`, why: `${k.term} is in the job but not on your resume.`, talkingPoints: ['Be honest that it is new to you', 'Name the closest thing you have used', 'Say how you would learn it in the first weeks'] });
    }
  }
  add({ category: 'Behavioural', question: 'Tell me about a time something went wrong at work or in a project. What did you do?', why: 'A standard behavioural question.', talkingPoints: ['Pick a real, specific moment', 'Focus on what you did and learned'] });
  add({ category: 'Closing', question: `Do you have any questions for us?`, why: 'Always have two or three ready.', talkingPoints: [`What does success look like in the first 90 days for ${role}?`, 'How does the team review and ship work?', 'What are the biggest challenges for the team this year?'] });
  return { role, questions: qs };
}

// ---------------------------------------------------------------------------
// Rewrite a whole section (one entry's bullets) with before/after
// ---------------------------------------------------------------------------

export async function rewriteSection(doc: ResumeDocument, itemId: string, job: JobIntelligence | null): Promise<SectionRewriteResult> {
  const target = bulletsOf(doc).filter((b) => b.itemId === itemId);
  if (!target.length) throw badRequest('That entry has no bullets to rewrite.');
  const context = itemContext(doc, itemId);
  const corpus = resumeToText(doc);
  const verify = (original: string, text: string, self: TruthStatus = 'SUPPORTED') => {
    const c = verifyRewrite({ original, suggested: text, context, corpus });
    return { truthStatus: stricterTruth(self, c.status), truthReasons: c.reasons };
  };
  let notice: string | null = null;
  let aiModel: string | null = null;
  const suggestions = new Map<number, { text: string; rationale: string; self: TruthStatus }>();
  try {
    const termsInContext = job ? job.keywords.map((k) => k.term).filter((t) => context.toLowerCase().includes(t.toLowerCase())) : [];
    const res = await ai().generate(optimizationTask, {
      bullets: target.map((b) => ({ ref: `b${b.index}`, text: b.text, context, issues: [], jobTermsInContext: termsInContext.filter((t) => !b.text.toLowerCase().includes(t.toLowerCase())).slice(0, 6) })),
      resumeSkills: skillsAndTech(doc),
      jobRole: job?.role,
      jobKeywords: job?.keywords.map((k) => k.term),
    });
    aiModel = res.model;
    notice = res.notice;
    for (const r of res.output.rewrites) {
      const idx = Number(r.ref.replace(/^b/, ''));
      if (Number.isInteger(idx) && r.text.trim()) suggestions.set(idx, { text: r.text.trim(), rationale: r.rationale, self: r.selfAssessment });
    }
  } catch (err) {
    if (!(err instanceof AIError)) throw err;
    logger.warn('section rewrite AI failed; using rules', { kind: err.kind });
    notice = `${userMessageForAI(err.kind)} Showing safe rule-based rewrites instead.`;
  }
  const changes = target.map((b) => {
    const s = suggestions.get(b.index);
    const rule = ruleRewriteBullet(b.text);
    const text = s?.text ?? rule ?? b.text;
    const v = verify(b.text, text, s?.self);
    // never offer a rewrite that adds unsupported claims when a safe one exists
    if (s && v.truthStatus === 'UNSUPPORTED' && rule) return { index: b.index, original: b.text, suggested: rule, rationale: 'Safe rewrite using only your words.', changed: true, ...verify(b.text, rule) };
    return { index: b.index, original: b.text, suggested: text, rationale: s?.rationale ?? (rule ? 'Restructured to lead with what you did.' : 'Already reads well.'), changed: text.trim() !== b.text.trim(), ...v };
  });
  return { itemId, label: target[0].label, changes, aiUsed: aiModel !== null, aiModel, notice };
}

/** Writes accepted rewrites into one entry's bullets (only where the bullet is unchanged since). */
export function applySectionRewrite(doc: ResumeDocument, itemId: string, accepted: Array<{ index: number; expected: string; value: string }>): { doc: ResumeDocument; applied: number } {
  const next = structuredClone(doc);
  const item = [...entryItems(next).map((e) => e.item), ...projectItems(next).map((p) => p.item)].find((i) => i.id === itemId);
  if (!item) throw badRequest('That entry no longer exists.');
  let applied = 0;
  for (const a of accepted) {
    if (item.bullets[a.index] === a.expected && a.value.trim()) {
      item.bullets[a.index] = a.value.trim();
      applied++;
    }
  }
  return { doc: next, applied };
}

// ---------------------------------------------------------------------------
// Application reminders — derived from saved jobs, nothing stored
// ---------------------------------------------------------------------------

export function applicationReminders(jobs: JobRecord[], now = new Date()) {
  const DAY = 86_400_000;
  const out: Array<{ jobId: string; company: string; role: string; kind: 'follow_up' | 'interview' | 'stale' | 'tailor'; message: string; dueAt: string | null }> = [];
  for (const j of jobs) {
    const name = [j.role, j.company].filter(Boolean).join(' at ') || 'Saved job';
    const applied = j.appliedAt ? Date.parse(j.appliedAt) : NaN;
    const interview = j.interviewAt ? Date.parse(j.interviewAt) : NaN;
    if (j.status === 'applied' && Number.isFinite(applied)) {
      const days = Math.floor((now.getTime() - applied) / DAY);
      if (days >= 7 && days < 45) out.push({ jobId: j.id, company: j.company, role: j.role, kind: 'follow_up', message: `Applied ${days} days ago for ${name}. Send a short follow-up.`, dueAt: new Date(applied + 7 * DAY).toISOString() });
      else if (days >= 45) out.push({ jobId: j.id, company: j.company, role: j.role, kind: 'stale', message: `No update for ${days} days on ${name}. Mark it rejected or follow up once more.`, dueAt: null });
    }
    if (j.status === 'interview' && Number.isFinite(interview) && interview >= now.getTime() - DAY && interview - now.getTime() <= 14 * DAY) {
      out.push({ jobId: j.id, company: j.company, role: j.role, kind: 'interview', message: `Interview for ${name} on ${new Date(interview).toLocaleDateString()}. Open Interview prep.`, dueAt: new Date(interview).toISOString() });
    }
    if (j.status === 'saved' && !j.resumeVersionId && j.description.trim().length >= 40) {
      out.push({ jobId: j.id, company: j.company, role: j.role, kind: 'tailor', message: `Tailor a resume for ${name} before you apply.`, dueAt: null });
    }
  }
  const order = { interview: 0, follow_up: 1, tailor: 2, stale: 3 } as const;
  return out.sort((a, b) => order[a.kind] - order[b.kind]).slice(0, 20);
}
