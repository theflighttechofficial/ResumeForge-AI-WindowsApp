import {
  analyzeJobDescription,
  appearsInSource,
  lookupTerm,
  type Importance,
  type JobIntelligence,
  type JobKeyword,
} from '@resumeforge/shared';
import { ai } from '../ai/aiService';
import { jobParserTask } from '../ai/tasks';
import { AIError, userMessageForAI } from '../lib/errors';
import { logger } from '../lib/logger';

/**
 * Job intelligence = deterministic extraction, optionally enriched by AI.
 * AI items are kept only if they literally appear in the job description, and are
 * merged into the stored intelligence so later scoring stays deterministic.
 */
export async function analyzeJob(text: string, opts: { company?: string; role?: string; useAI: boolean }): Promise<{ intelligence: JobIntelligence; aiUsed: boolean; aiModel?: string; notice?: string }> {
  const rules = analyzeJobDescription({ text, company: opts.company, role: opts.role });
  if (!opts.useAI) return { intelligence: rules, aiUsed: false };

  try {
    const res = await ai().generate(jobParserTask, { text, rules });
    const aiOut = res.output;
    const inJD = (v: string) => v.trim().length > 1 && appearsInSource(v, text);
    const out: JobIntelligence = structuredClone(rules);
    const known = new Set(out.keywords.map((k) => k.term.toLowerCase()));

    const addKeyword = (term: string, importance: Importance, required: boolean, preferred: boolean) => {
      if (!inJD(term)) return;
      const tax = lookupTerm(term);
      const name = tax?.canonical ?? term.trim();
      if (known.has(name.toLowerCase())) {
        // upgrade importance if the AI found it in a required context the rules missed
        const k = out.keywords.find((x) => x.term.toLowerCase() === name.toLowerCase());
        if (k && required && k.importance !== 'critical') { k.importance = 'critical'; k.required = true; }
        return;
      }
      known.add(name.toLowerCase());
      const kw: JobKeyword = { term: name, category: tax?.category ?? 'domain', importance, frequency: 1, required, preferred };
      out.keywords.push(kw);
    };
    aiOut.requiredSkills.forEach((t) => addKeyword(t, 'critical', true, false));
    aiOut.preferredSkills.forEach((t) => addKeyword(t, 'nice', false, true));
    aiOut.tools.forEach((t) => addKeyword(t, 'important', false, false));
    aiOut.domainKnowledge.slice(0, 6).forEach((t) => addKeyword(t, 'nice', false, false));

    if (!opts.role && aiOut.role && inJD(aiOut.role)) out.role = aiOut.role;
    if (!opts.company && aiOut.company && inJD(aiOut.company)) out.company = aiOut.company;
    if (out.seniority === 'unknown' && aiOut.seniority !== 'unknown') out.seniority = aiOut.seniority;
    if (out.experience.min === null && aiOut.experienceMinYears !== null) out.experience = { min: aiOut.experienceMinYears, max: aiOut.experienceMaxYears, text: `${aiOut.experienceMinYears}${aiOut.experienceMaxYears ? `–${aiOut.experienceMaxYears}` : '+'} years` };
    const mergeList = (base: string[], extra: string[], max: number) => [...new Set([...base, ...extra.filter(inJD)])].slice(0, max);
    out.responsibilities = out.responsibilities.length >= 3 ? out.responsibilities : mergeList(out.responsibilities, aiOut.responsibilities, 12);
    out.qualifications = mergeList(out.qualifications, aiOut.qualifications, 14);
    out.certifications = mergeList(out.certifications, aiOut.certifications, 10);
    out.softSkills = mergeList(out.softSkills, aiOut.softSkills, 12);
    out.education = mergeList(out.education, aiOut.education, 5);
    out.requiredSkills = [...new Set([...out.requiredSkills, ...out.keywords.filter((k) => k.importance === 'critical' && k.category !== 'soft').map((k) => k.term)])];
    out.preferredSkills = [...new Set([...out.preferredSkills, ...out.keywords.filter((k) => k.preferred).map((k) => k.term)])].filter((x) => !out.requiredSkills.includes(x));
    out.domain = [...new Set([...out.domain, ...out.keywords.filter((k) => k.category === 'domain').map((k) => k.term)])];
    out.source = 'ai';
    return { intelligence: out, aiUsed: true, aiModel: res.model, notice: res.notice ?? undefined };
  } catch (err) {
    logger.warn('local AI job parse failed; using rules', { err: String((err as Error).message) });
    return { intelligence: rules, aiUsed: false, notice: `${err instanceof AIError ? userMessageForAI(err.kind) : 'Local AI unavailable.'} Showing the rule-based job analysis.` };
  }
}
