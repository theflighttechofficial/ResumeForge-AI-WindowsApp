import type { ResumeDocument } from '@resumeforge/shared';

/**
 * "Learn More" prompt generator.
 *
 * ResumeForge only GENERATES text the user can copy into an assistant of their
 * choice. The app never sends these prompts anywhere. Personal details are
 * replaced with placeholders unless the user explicitly chooses to include them.
 */

export type PromptKind = 'ats' | 'missing-skill' | 'bullet' | 'project' | 'interview' | 'roadmap' | 'topic';

export interface PromptContext {
  /** target role / company from the job description the user provided */
  role?: string;
  company?: string;
  /** ATS issue or blocker title + detail */
  issue?: string;
  detail?: string;
  /** missing skill / keyword */
  skill?: string;
  /** how many analysed jobs ask for the skill */
  jobsAsking?: number;
  totalJobs?: number;
  /** a resume bullet */
  bullet?: string;
  /** project facts */
  projectName?: string;
  projectDescription?: string;
  technologies?: string[];
  /** job requirements to prepare for */
  requirements?: string[];
  /** skill gaps for a roadmap */
  gaps?: string[];
  strengths?: string[];
  /** learning topic */
  topic?: string;
  /** student / early career */
  student?: boolean;
}

export const PROMPT_TITLES: Record<PromptKind, string> = {
  ats: 'Understand this ATS issue',
  'missing-skill': 'Learn a missing skill',
  bullet: 'Improve this bullet truthfully',
  project: 'Strengthen this project',
  interview: 'Prepare for the interview',
  roadmap: 'Build a career roadmap',
  topic: 'Learn this topic',
};

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const PHONE_RE = /(?:\+?\d[\d\s().-]{7,}\d)/g;
const URL_RE = /\b(?:https?:\/\/|www\.)[^\s)]+|\b(?:linkedin\.com|github\.com)\/[^\s)]+/gi;

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Replaces personal identifiers with placeholders: the resume's name, email, phone,
 * location and profile links, plus anything that looks like an email, phone number or URL.
 */
export function redactPII(text: string, doc?: Pick<ResumeDocument, 'personal'> | null): string {
  let out = text;
  const p = doc?.personal;
  const swap = (value: string | undefined, placeholder: string) => {
    const v = value?.trim();
    if (v && v.length >= 3) out = out.replace(new RegExp(esc(v), 'gi'), placeholder);
  };
  if (p) {
    swap(p.email, '[EMAIL]');
    swap(p.phone, '[PHONE]');
    swap(p.linkedin, '[LINK]');
    swap(p.github, '[LINK]');
    swap(p.portfolio, '[LINK]');
    swap(p.location, '[LOCATION]');
    swap(p.name, '[NAME]');
    // first and last names on their own
    for (const part of (p.name ?? '').split(/\s+/).filter((x) => x.length >= 3)) out = out.replace(new RegExp(`\\b${esc(part)}\\b`, 'g'), '[NAME]');
  }
  return out.replace(EMAIL_RE, '[EMAIL]').replace(URL_RE, '[LINK]').replace(PHONE_RE, (m) => (m.replace(/\D/g, '').length >= 8 ? '[PHONE]' : m));
}

const target = (c: PromptContext) =>
  c.role ? `a ${c.role} role${c.company ? ` at ${c.company} (based on the job description I have, not on any insider knowledge of their hiring system)` : ''}` : 'entry-level roles in my field';

const RULES = `Please be honest: do not invent experience, numbers, employers, certifications or results for me. If something would need a fact I have not given, ask me for it instead.`;

export function buildPrompt(kind: PromptKind, c: PromptContext): string {
  const who = c.student ? 'I am a student / recent graduate' : 'I am';
  switch (kind) {
    case 'ats':
      return [
        `${who} preparing my resume for ${target(c)}. A resume checker flagged this issue:`,
        `"${c.issue ?? 'ATS issue'}"${c.detail ? ` — ${c.detail}` : ''}`,
        'Explain in simple terms:',
        '1. What this issue means and why applicant tracking systems or recruiters care about it.',
        '2. How to fix it step by step, with a short before/after example.',
        '3. Common mistakes to avoid when fixing it.',
        RULES,
      ].join('\n');
    case 'missing-skill':
      return [
        `${who} targeting ${target(c)}. The skill "${c.skill}" ${c.jobsAsking && c.totalJobs ? `appears in ${c.jobsAsking} of the ${c.totalJobs} job descriptions I saved` : 'is requested in the job description'}, and my resume does not show it yet.`,
        'Please give me:',
        `1. What ${c.skill} is and how it is typically used in this kind of role.`,
        '2. A 4–6 week learning plan with free resources, ordered from basics to a portfolio project.',
        '3. One small project idea that would let me demonstrate it honestly on my resume.',
        `4. How to describe ${c.skill} on my resume only after I have actually used it.`,
        RULES,
      ].join('\n');
    case 'bullet':
      return [
        `${who} improving one resume bullet for ${target(c)}:`,
        `"${c.bullet}"`,
        'Please:',
        '1. Explain what makes this bullet weak or strong for applicant tracking systems and recruiters.',
        '2. Suggest 3 stronger versions that use ONLY the facts in the bullet — start with a strong action verb.',
        '3. List the questions I should answer (for example: scale, result, my exact role) so I can add a real metric myself.',
        RULES,
      ].join('\n');
    case 'project':
      return [
        `${who} presenting a project on my resume for ${target(c)}.`,
        `Project: ${c.projectName ?? 'my project'}${c.projectDescription ? ` — ${c.projectDescription}` : ''}`,
        c.technologies?.length ? `Technologies: ${c.technologies.join(', ')}` : '',
        'Please help me:',
        '1. Identify what a recruiter would want to know about this project that I have not stated (problem, my role, data, results, deployment).',
        '2. Write 2–3 resume bullets using only these facts, and mark where I should add a real number if I have one.',
        '3. Prepare 5 interview questions about this project, with tips for answering them using the STAR method.',
        RULES,
      ].filter(Boolean).join('\n');
    case 'interview':
      return [
        `${who} preparing for an interview for ${target(c)}.`,
        c.requirements?.length ? `Key requirements from the job description: ${c.requirements.slice(0, 12).join(', ')}.` : '',
        'Please:',
        '1. List the 10 most likely technical and behavioural questions for this role.',
        '2. For each, explain what the interviewer is checking and outline a strong answer structure (STAR for behavioural questions).',
        '3. Suggest a one-week preparation plan.',
        RULES,
      ].filter(Boolean).join('\n');
    case 'roadmap':
      return [
        `${who} planning my next steps toward ${target(c)}.`,
        c.strengths?.length ? `Skills my resume already shows: ${c.strengths.slice(0, 12).join(', ')}.` : '',
        c.gaps?.length ? `Skills my target jobs keep asking for that I have not shown yet: ${c.gaps.slice(0, 10).join(', ')}.` : '',
        'Please build a realistic 3-month roadmap: what to learn first and why, one portfolio project per month, and how to show each new skill honestly on my resume.',
        RULES,
      ].filter(Boolean).join('\n');
    case 'topic':
    default:
      return [
        `${who} learning about "${c.topic}" to improve my resume${c.role ? ` for ${target(c)}` : ''}.`,
        'Please explain it simply with examples, list the most common mistakes, and give me a short checklist I can apply to my own resume today.',
        RULES,
      ].join('\n');
  }
}
