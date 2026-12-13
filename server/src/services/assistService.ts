import {
  allSkills,
  entryItems,
  ITEM_LABELS,
  projectItems,
  extractMetrics,
  findWeakPhrase,
  matchKeywords,
  resumeFragments,
  resumeToText,
  ruleRewriteBullet,
  STRONG_VERBS,
  stricterTruth,
  verifyRewrite,
  type BulletImprovement,
  type JobIntelligence,
  type ResumeDocument,
  type SummaryVariants,
  type TruthStatus,
} from '@resumeforge/shared';
import { ai } from '../ai/aiService';
import { bulletImproverTask, summaryGeneratorTask } from '../ai/tasks';
import { AIError, userMessageForAI } from '../lib/errors';
import { logger } from '../lib/logger';

/** Listed skills plus every project technology (what the AI may mention as the candidate's skills). */
export function skillsAndTech(doc: ResumeDocument): string[] {
  return [...new Set([...allSkills(doc), ...projectItems(doc).flatMap((p) => p.item.technologies)])];
}

export function itemContext(doc: ResumeDocument, itemId?: string): string {
  if (!itemId) return '';
  const frags = resumeFragments(doc).filter((f) => f.target.itemId === itemId);
  return [frags[0]?.label ?? '', ...frags.map((f) => f.text)].join('\n');
}

function bulletIssues(text: string): { issues: string[]; hasMetric: boolean; weakPhrase?: string } {
  const issues: string[] = [];
  const weak = findWeakPhrase(text);
  const first = text.trim().split(/\s+/)[0]?.toLowerCase().replace(/[^a-z]/g, '') ?? '';
  const hasMetric = extractMetrics(text).length > 0;
  if (weak) issues.push(`Opens with weak phrasing (“${weak}”).`);
  else if (!STRONG_VERBS.has(first)) issues.push('Does not start with a strong action verb.');
  if (!hasMetric) issues.push('No measurable outcome.');
  if (text.split(/\s+/).length < 6) issues.push('Too brief to show scope.');
  return { issues, hasMetric, weakPhrase: weak };
}

const TRUTH_RANK: Record<TruthStatus, number> = { SUPPORTED: 0, INFERRED: 1, UNSUPPORTED: 2 };
const normText = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Tidies model output: no quotes or bullet glyphs, no first person, capitalised, single spaces. */
function polishSuggestion(s: string): string {
  let t = s.trim().replace(/^["'“”‘’]+|["'“”‘’]+$/g, '').replace(/^[•\-*▪◦●·–—>\s]+/, '').replace(/\s+/g, ' ');
  t = t.replace(/^(?:i|we)\s+(?=[a-z]+ed\b)/i, '');
  return t.charAt(0).toUpperCase() + t.slice(1);
}

/** Job keywords the bullet's own role/project already shows, but the bullet does not mention. */
function jobTermsInContext(bullet: string, context: string, job: JobIntelligence | null): string[] {
  if (!job) return [];
  const has = (text: string, term: string) => new RegExp(`(^|[^a-z0-9])${term.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z0-9]|$)`).test(text.toLowerCase());
  return job.keywords.map((k) => k.term).filter((t) => has(context, t) && !has(bullet, t)).slice(0, 10);
}

export async function improveBullet(doc: ResumeDocument, input: { bullet: string; itemId?: string; job: JobIntelligence | null }): Promise<BulletImprovement> {
  const corpus = resumeToText(doc);
  const context = itemContext(doc, input.itemId);
  const analysis = bulletIssues(input.bullet);
  let notice: string | null = null;

  {
    try {
      const res = await ai().generate(bulletImproverTask, {
        bullet: input.bullet,
        itemContext: context,
        resumeSkills: skillsAndTech(doc),
        jobRole: input.job?.role,
        jobKeywords: input.job?.keywords.map((k) => k.term),
        jobTermsInContext: jobTermsInContext(input.bullet, context, input.job),
      });
      const out = res.output;
      const seen = new Set([normText(input.bullet)]);
      const suggestions = out.suggestions
        .map((s) => ({ ...s, text: polishSuggestion(s.text) }))
        .filter((s) => {
          const k = normText(s.text);
          if (!k || seen.has(k)) return false;
          seen.add(k);
          return true;
        })
        .map((s) => {
          const check = verifyRewrite({ original: input.bullet, suggested: s.text, context, corpus });
          return { text: s.text, rationale: s.rationale, truthStatus: stricterTruth(s.selfAssessment, check.status), truthReasons: check.reasons };
        });
      // the safe rule-based rewrite as a fallback option when the model offered nothing fully supported
      const rule = ruleRewriteBullet(input.bullet);
      if (rule && !seen.has(normText(rule)) && !suggestions.some((s) => s.truthStatus === 'SUPPORTED')) {
        const c = verifyRewrite({ original: input.bullet, suggested: rule, context, corpus });
        suggestions.push({ text: rule, rationale: 'Safe rewrite: restructured using only your original words.', truthStatus: c.status, truthReasons: c.reasons });
      }
      suggestions.sort((a, b) => TRUTH_RANK[a.truthStatus] - TRUTH_RANK[b.truthStatus]);
      return { original: input.bullet, suggestions, analysis: { ...analysis, issues: out.issues.length ? out.issues : analysis.issues }, needsMetric: out.needsMetric || !analysis.hasMetric, aiUsed: true, aiModel: res.model, notice: res.notice };
    } catch (err) {
      if (!(err instanceof AIError)) throw err;
      logger.warn('bullet AI failed; using rules', { kind: err.kind });
      notice = `${userMessageForAI(err.kind)} Showing a safe rule-based rewrite instead.`;
    }
  }

  const rule = ruleRewriteBullet(input.bullet);
  const suggestions = rule
    ? [{ text: rule, rationale: 'Restructured to lead with what you did, using only your original words.', ...(() => { const c = verifyRewrite({ original: input.bullet, suggested: rule, context, corpus }); return { truthStatus: c.status, truthReasons: c.reasons }; })() }]
    : [];
  return { original: input.bullet, suggestions, analysis, needsMetric: !analysis.hasMetric, aiUsed: false, aiModel: null, notice };
}

// ---------------------------------------------------------------------------
// Summary
// ---------------------------------------------------------------------------

export function resumeFacts(doc: ResumeDocument): string {
  const lines: string[] = [];
  if (doc.personal.headline) lines.push(`Headline: ${doc.personal.headline}`);
  for (const e of doc.education) lines.push(`Education: ${[e.degree, e.field].filter(Boolean).join(' in ')} — ${e.institution} (${[e.startDate, e.endDate].filter(Boolean).join('–')})`);
  for (const { section, item: e } of entryItems(doc)) lines.push(`${ITEM_LABELS[section]}: ${e.role} at ${e.company} (${e.startDate}–${e.current ? 'Present' : e.endDate}). Bullets: ${e.bullets.join(' | ')}`);
  for (const { section, item: p } of projectItems(doc)) lines.push(`${ITEM_LABELS[section]}: ${p.name} — ${p.description} [${p.technologies.join(', ')}] ${p.bullets.join(' | ')}`);
  if (doc.coursework.length) lines.push(`Relevant coursework: ${doc.coursework.join(', ')}`);
  for (const c of doc.skills.categories) lines.push(`${c.label || 'Skills'}: ${c.items.join(', ')}`);
  if (doc.skills.technical.length) lines.push(`Technical skills: ${doc.skills.technical.join(', ')}`);
  if (doc.skills.tools.length) lines.push(`Tools: ${doc.skills.tools.join(', ')}`);
  if (doc.certifications.length) lines.push(`Certifications: ${doc.certifications.map((c) => c.name).join(', ')}`);
  if (doc.achievements.length) lines.push(`Achievements: ${doc.achievements.map((a) => a.text).join(' | ')}`);
  return lines.join('\n');
}

const join = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);

/** Template-based summaries composed exclusively from resume fields (no AI). */
export function deterministicSummaries(doc: ResumeDocument, job: JobIntelligence | null): Array<{ label: 'Conservative' | 'Technical' | 'Job-targeted'; text: string }> {
  const edu = doc.education[0];
  const exp = doc.experience[0];
  const studying = edu && /present|current|expected|20(2[6-9]|3\d)/i.test(edu.endDate);
  const identity = doc.personal.headline
    ? doc.personal.headline
    : studying && edu
      ? `${edu.field || edu.degree} student`
      : exp?.role || (edu ? `${edu.degree}${edu.field ? ` ${edu.field}` : ''} graduate` : 'Professional');
  const hard = allSkills(doc).filter((s) => !doc.skills.softSkills.includes(s));
  const tech = hard.slice(0, 6);
  const top = hard.slice(0, 3);
  const projectNames = doc.projects.map((p) => p.name).filter(Boolean).slice(0, 2);
  const conservative = `${identity}${top.length ? ` with hands-on experience in ${join(top)}` : ''}.${exp ? ` Most recently ${exp.role}${exp.company ? ` at ${exp.company}` : ''}.` : ''}`;
  const technical = `${identity}${tech.length ? ` skilled in ${join(tech)}` : ''}.${projectNames.length ? ` Built projects including ${join(projectNames)}.` : ''}${exp && exp.company ? ` Experience includes ${exp.role} at ${exp.company}.` : ''}`;
  const out: Array<{ label: 'Conservative' | 'Technical' | 'Job-targeted'; text: string }> = [
    { label: 'Conservative', text: conservative.replace(/\s+/g, ' ').trim() },
    { label: 'Technical', text: technical.replace(/\s+/g, ' ').trim() },
  ];
  if (job) {
    const matched = matchKeywords(doc, job).filter((k) => k.matched && k.category !== 'domain' && k.category !== 'soft').map((k) => k.term).slice(0, 5);
    if (matched.length) out.push({ label: 'Job-targeted', text: `${identity} with experience in ${join(matched)} — skills directly relevant to ${job.role} roles.${exp && exp.company ? ` Most recently ${exp.role} at ${exp.company}.` : ''}` });
  }
  return out;
}

export async function generateSummary(doc: ResumeDocument, job: JobIntelligence | null): Promise<SummaryVariants> {
  const corpus = resumeToText(doc);
  const check = (text: string): { truthStatus: TruthStatus; truthReasons: string[] } => {
    const c = verifyRewrite({ original: doc.summary, suggested: text, context: corpus, corpus });
    return { truthStatus: c.status, truthReasons: c.reasons };
  };
  let notice: string | null = null;
  {
    try {
      const matched = job ? matchKeywords(doc, job).filter((k) => k.matched).map((k) => k.term).slice(0, 10) : [];
      const res = await ai().generate(summaryGeneratorTask, { facts: resumeFacts(doc), current: doc.summary, jobRole: job?.role, matchedKeywords: matched });
      const out = res.output;
      const variants = [
        { label: 'Conservative' as const, text: out.conservative },
        { label: 'Technical' as const, text: out.technical },
        ...(out.targeted ? [{ label: 'Job-targeted' as const, text: out.targeted }] : []),
      ].filter((v) => v.text.trim()).map((v) => ({ ...v, text: v.text.trim(), ...check(v.text) }));
      return { current: doc.summary, variants, aiUsed: true, aiModel: res.model, notice: res.notice };
    } catch (err) {
      if (!(err instanceof AIError)) throw err;
      logger.warn('summary AI failed; using templates', { kind: err.kind });
      notice = `${userMessageForAI(err.kind)} Showing summaries composed from your resume facts instead.`;
    }
  }
  return { current: doc.summary, variants: deterministicSummaries(doc, job).map((v) => ({ ...v, ...check(v.text) })), aiUsed: false, aiModel: null, notice };
}
