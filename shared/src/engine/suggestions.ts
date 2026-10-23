import type { ResumeDocument } from '../schema/resume';
import type {
  BulletInsight,
  FormattingCheck,
  JobIntelligence,
  JobMatchReport,
  KeywordMatch,
  LengthReport,
  RedundancyReport,
  SectionStatus,
  Severity,
  Suggestion,
  SummaryInsight,
} from '../schema/analysis';
import { KEYWORD_CATEGORY_LABELS } from '../schema/analysis';
import { bulletFragments, resumeToText } from './corpus';
import { findTerms, skillBucket } from './taxonomy';
import { ruleRewriteBullet } from './rewrite';
import { verifyRewrite } from './truth';
import { WEAK_PHRASES } from './text';

export function hashId(...parts: Array<string | number | undefined>): string {
  const s = parts.map((p) => String(p ?? '')).join('|');
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return 's_' + (h >>> 0).toString(36);
}

/** Categories precise enough to promote from bullets into the Skills section. */
const VERIFIABLE_CATEGORIES = ['language', 'framework', 'tool', 'cloud', 'database', 'data'] as const as readonly string[];
const GENERIC_SKILLS = new Set(['Dashboards', 'KPI Reporting', 'Data Analysis', 'Data Visualization', 'Data Cleaning', 'Forecasting', 'Artificial Intelligence', 'Big Data', 'Statistics', 'Predictive Modeling', 'Data Pipelines', 'Model Deployment', 'Business Intelligence', 'Documentation', 'Debugging', 'Scalability']);

const METRIC_IDEAS = ['Performance improvement (speed, latency, accuracy)', 'Users, customers or stakeholders affected', 'Dataset size or volume processed', 'Time saved or turnaround reduced', 'Cost reduction or revenue impact', 'Scale (requests, records, pages, models)'];

const ISSUE_TEXT: Record<string, string> = {
  weak_phrase: 'Opens with weak phrasing',
  no_action_verb: 'Does not start with an action verb',
  no_metric: 'No measurable outcome',
  too_short: 'Too brief to show scope',
  too_long: 'Too long to scan quickly',
  first_person: 'Uses first person',
  passive_voice: 'Passive voice',
  no_technology: 'No technology or method named',
  duplicate: 'Very similar to another bullet',
};

interface SuggestionInputs {
  doc: ResumeDocument;
  structure: SectionStatus[];
  formatting: FormattingCheck[];
  bullets: BulletInsight[];
  redundancy: RedundancyReport;
  length: LengthReport;
  summary: SummaryInsight;
  keywords: KeywordMatch[];
  match: JobMatchReport | null;
  job: JobIntelligence | null;
  studentMode?: boolean;
}

export function buildRuleSuggestions(i: SuggestionInputs): Suggestion[] {
  const out: Suggestion[] = [];
  const corpus = resumeToText(i.doc);
  const push = (s: Omit<Suggestion, 'id' | 'source' | 'confidence'> & { confidence?: number; key?: string }) => {
    const { key, ...rest } = s;
    out.push({ id: hashId(s.type, key ?? s.title, s.target?.itemId, s.target?.index, s.original), source: 'rules', confidence: s.confidence ?? 0.9, ...rest });
  };

  // ---- Structure / contact ---------------------------------------------------
  for (const st of i.structure) {
    if (st.present || !st.required) continue;
    push({
      type: st.key === 'contact' ? 'contact' : 'structure', severity: st.key === 'contact' ? 'critical' : 'high',
      section: st.key === 'contact' ? 'personal' : st.key, title: `Missing: ${st.label}`,
      what: st.note ?? `Your resume has no ${st.label.toLowerCase()} section.`,
      why: st.key === 'contact' ? 'Without complete contact details the ATS record is incomplete and recruiters cannot reach you.' : `ATS parsers and recruiters look for a ${st.label} section to evaluate this part of your profile.`,
      how: st.key === 'contact' ? 'Add your name, email and phone (plus LinkedIn/GitHub if you have them) as plain text at the top.' : `Add a ${st.label} section with your real ${st.label.toLowerCase()} details.`,
    });
  }

  // ---- Summary --------------------------------------------------------------
  if (!i.summary.present) {
    push({ type: 'summary', severity: 'medium', section: 'summary', target: { section: 'summary' }, title: 'Add a professional summary', what: 'There is no summary at the top of your resume.', why: 'A 2–4 sentence summary frames your profile for the role and is often the first text a recruiter reads.', how: 'Use “Generate summary” to draft one from your verified resume content, then edit it.' });
  } else if (i.summary.issues.length) {
    push({ type: 'summary', severity: 'medium', section: 'summary', target: { section: 'summary' }, title: 'Strengthen your summary', original: i.doc.summary, what: i.summary.issues.join(' '), why: 'Specific, skills-focused summaries outperform generic statements with both ATS keyword matching and human readers.', how: 'Name your specialisation, core technologies and the kind of problems you solve. Use “Generate summary” for evidence-based variants.' });
  }

  // ---- Bullets ------------------------------------------------------------------
  const frags = bulletFragments(i.doc);
  for (const b of i.bullets) {
    if (b.score >= 80 && !b.issues.includes('weak_phrase')) continue;
    const onlyMetric = b.issues.length === 1 && b.issues[0] === 'no_metric';
    const type = b.issues.includes('weak_phrase') ? 'impact' : onlyMetric ? 'quantification' : 'bullet';
    const severity: Severity = b.score < 45 ? 'high' : b.score < 70 ? 'medium' : 'low';
    const ctx = frags.find((f) => f.target.itemId === b.target.itemId);
    const itemContext = frags.filter((f) => f.target.itemId === b.target.itemId).map((f) => f.text).join('\n') + (ctx ? `\n${ctx.label}` : '');
    const rewrite = ruleRewriteBullet(b.text);
    const truth = rewrite ? verifyRewrite({ original: b.text, suggested: rewrite, context: itemContext, corpus }) : null;
    const whats = b.issues.map((x) => ISSUE_TEXT[x]);
    let how: string;
    if (b.weakPhrase) {
      const alts = WEAK_PHRASES[b.weakPhrase] ?? [];
      how = `Lead with what you actually did (e.g. ${alts.map((a) => `“${a}”`).join(', ')} — only if it matches your real responsibility), name the technology, then the result.`;
    } else if (onlyMetric) {
      how = `If you have the numbers, add one measurable result. Consider: ${METRIC_IDEAS.slice(0, 4).join('; ')}. Do not estimate figures you cannot back up.`;
    } else {
      how = 'Use Action + Task + Technology + Impact: start with a strong verb, say what you built or changed, name the tools, and add a measurable result if you have one.';
    }
    push({
      type, severity, section: b.target.section, target: b.target,
      title: type === 'quantification' ? 'Impact opportunity' : type === 'impact' ? `Weak phrasing: “${b.weakPhrase}”` : 'Bullet could be stronger',
      what: whats.join(' · ') + '.',
      why: type === 'quantification' ? 'This bullet describes what you did but not the result. Recruiters look for evidence of contribution and impact.' : 'Vague, activity-focused bullets hide your contribution. Specific bullets are easier to match against job requirements.',
      how,
      evidence: b.context,
      original: b.text,
      suggested: rewrite && truth && truth.status !== 'UNSUPPORTED' ? rewrite : undefined,
      truthStatus: rewrite && truth ? truth.status : undefined,
      truthReasons: rewrite && truth ? truth.reasons : undefined,
      patch: rewrite && truth && truth.status !== 'UNSUPPORTED' ? { op: 'replace_text', target: b.target, value: rewrite, expected: b.text } : undefined,
      confidence: 0.85,
    });
  }

  // ---- Redundancy ----------------------------------------------------------------
  for (const v of i.redundancy.verbCounts) {
    push({ type: 'redundancy', severity: v.count >= 5 ? 'medium' : 'low', section: 'experience', title: `“${v.verb}” starts ${v.count} bullets`, key: v.verb, what: `“${v.verb}” appears ${v.count} times as an opening verb.`, why: 'Repeating the same verb makes distinct achievements blur together.', how: 'Vary verbs where it stays accurate — e.g. Built, Implemented, Engineered, Designed, Automated — choosing the one that best describes each task.' });
  }
  for (const d of i.redundancy.duplicateBullets) {
    push({ type: 'redundancy', severity: 'medium', section: 'experience', title: 'Near-duplicate bullets', key: d.a + d.b, what: `Two bullets are ${Math.round(d.similarity * 100)}% similar.`, why: 'Duplicate content wastes space and signals padding.', how: 'Merge them, or rewrite one to highlight a different contribution.', original: d.a, evidence: d.b });
  }
  if (i.redundancy.repeatedSkills.length) {
    push({
      type: 'redundancy', severity: 'low', section: 'skills', target: { section: 'skills' }, title: 'Repeated skills', what: `Listed more than once: ${i.redundancy.repeatedSkills.join(', ')}.`, why: 'Duplicate skills add noise without adding information.', how: 'Keep each skill in one category.',
      truthStatus: 'SUPPORTED', truthReasons: ['Removes duplicates only; nothing is added.'],
      patch: { op: 'remove_skills', target: { section: 'skills' }, value: i.redundancy.repeatedSkills },
      suggested: `Remove duplicate entries: ${i.redundancy.repeatedSkills.join(', ')}`,
    });
  }
  for (const r of i.redundancy.repeatedPhrases.slice(0, 3)) {
    push({ type: 'redundancy', severity: 'low', section: 'experience', title: `Repeated phrase “${r.phrase}”`, key: r.phrase, what: `“${r.phrase}” appears in ${r.count} bullets.`, why: 'Repetition reduces the perceived breadth of your work.', how: 'Rephrase or consolidate where it stays accurate.' });
  }

  // ---- Length ----------------------------------------------------------------------
  if (i.length.status === 'warn' || i.length.removable.length) {
    push({ type: 'length', severity: i.length.status === 'warn' ? 'medium' : 'low', section: 'document', title: `Resume length: ~${i.length.estimatedPages} page(s)`, what: i.length.recommendation, why: 'Recruiters skim; space should go to the content most relevant to the role.', how: i.length.removable.length ? `Potentially removable: ${i.length.removable.join(' ')}` : 'Review each section for relevance to your target role.' });
  }

  // ---- Formatting --------------------------------------------------------------------
  for (const c of i.formatting) {
    if (c.status !== 'warn' && c.status !== 'fail') continue;
    if (c.id === 'contact') continue; // covered by structure
    push({ type: 'formatting', severity: c.status === 'fail' ? 'high' : 'medium', section: 'document', title: c.label, key: c.id, what: c.message, why: c.why ?? 'This can interfere with ATS parsing.', how: formattingFix(c.id) });
  }

  // ---- Verified skills missing from Skills section (SUPPORTED, auto-applicable) -------------
  const skillListed = new Set([...i.doc.skills.technical, ...i.doc.skills.tools, ...i.doc.skills.softSkills].map((s) => findTerms(s).keys().next().value ?? s.toLowerCase()).map((s) => String(s).toLowerCase()));
  const bodyText = frags.map((f) => f.text).join('\n') + '\n' + i.doc.projects.map((p) => p.technologies.join(', ')).join('\n');
  const bodyTerms = findTerms(bodyText);
  const jobTerms = new Set(i.keywords.map((k) => k.term));
  const verified = [...bodyTerms.values()]
    .filter((h) => VERIFIABLE_CATEGORIES.includes(h.term.category) && !GENERIC_SKILLS.has(h.term.canonical) && !skillListed.has(h.term.canonical.toLowerCase()))
    .sort((a, b) => Number(jobTerms.has(b.term.canonical)) - Number(jobTerms.has(a.term.canonical)) || b.count - a.count)
    .slice(0, 10);
  if (verified.length) {
    const groups = new Map<'technical' | 'tools' | 'softSkills', string[]>();
    for (const v of verified) {
      const bucket = skillBucket(v.term.category);
      groups.set(bucket, [...(groups.get(bucket) ?? []), v.term.canonical]);
    }
    for (const [bucket, names] of groups) {
      const inJob = names.filter((n) => jobTerms.has(n));
      push({
        type: 'skills', severity: inJob.length ? 'high' : 'low', section: 'skills', target: { section: 'skills', field: bucket }, key: bucket,
        title: inJob.length ? 'Add verified skills the job asks for' : 'Add verified skills to your Skills section',
        what: `${names.join(', ')} appear in your experience or projects but not in your Skills section.`,
        why: inJob.length ? `${inJob.join(', ')} ${inJob.length > 1 ? 'are' : 'is'} in the job description. Many ATS filters only scan the Skills section for exact matches.` : 'A complete Skills section improves exact-match keyword parsing.',
        how: 'Add them to Skills — they are already evidenced elsewhere in your resume.',
        suggested: `Add to ${bucket === 'softSkills' ? 'Soft skills' : bucket === 'tools' ? 'Tools' : 'Technical skills'}: ${names.join(', ')}`,
        truthStatus: 'SUPPORTED', truthReasons: ['Each skill already appears in your experience or projects.'],
        patch: { op: 'add_skills', target: { section: 'skills', field: bucket }, value: names, bucket },
        confidence: 0.95,
      });
    }
  }

  // ---- Job keywords you have evidence for but don't state explicitly ---------------------
  const listedNow = new Set([...i.doc.skills.technical, ...i.doc.skills.tools, ...i.doc.skills.softSkills].map((x) => x.toLowerCase()));
  for (const k of i.keywords) {
    if (k.category === 'soft' || k.category === 'domain' || listedNow.has(k.term.toLowerCase())) continue;
    if (k.strength !== 'mentioned' && k.strength !== 'implied') continue;
    if (k.importance === 'nice') continue;
    const implied = k.strength === 'implied';
    const bucket = skillBucket(k.category);
    push({
      type: 'keyword', severity: k.importance === 'critical' ? 'high' : 'medium', section: 'skills', target: { section: 'skills', field: bucket }, key: `state:${k.term}`,
      title: `State “${k.term}” explicitly`,
      what: implied
        ? `The job asks for ${k.term}. Your work with ${k.supporting?.join(', ')} demonstrates it, but the term itself never appears.`
        : `${k.term} appears only in your summary or education, not in your Skills section or work.`,
      why: 'ATS keyword filters look for the exact term. Evidence that is not named may not be counted.',
      how: implied ? `Add ${k.term} to your Skills section — only if you would describe your experience that way.` : `Add ${k.term} to your Skills section (you already claim it in your resume).`,
      evidence: k.evidence.map((e) => e.label).join(' · '),
      suggested: `Add to Skills: ${k.term}`,
      truthStatus: implied ? 'INFERRED' : 'SUPPORTED',
      truthReasons: implied ? [`Inferred from ${k.supporting?.join(', ')} — confirm you would describe this as ${k.term}.`] : ['You already mention this skill elsewhere in your resume.'],
      patch: { op: 'add_skills', target: { section: 'skills', field: bucket }, value: [k.term], bucket },
      confidence: implied ? 0.7 : 0.95,
    });
  }

  // ---- Job keywords missing (never auto-added) ------------------------------------------
  if (i.match) {
    const missing = i.match.missing.filter((k) => k.category !== 'domain' && k.category !== 'soft').slice(0, 12);
    for (const k of missing) {
      push({
        type: 'keyword', severity: k.importance === 'critical' ? 'high' : k.importance === 'important' ? 'medium' : 'low', section: 'skills', key: k.term,
        title: `Missing keyword: ${k.term}`,
        what: `${k.term} (${KEYWORD_CATEGORY_LABELS[k.category]}) is ${k.required ? 'listed as a requirement' : k.preferred ? 'listed as a preferred skill' : `mentioned ${k.frequency}× in the job description`} but is not present in your resume.`,
        why: 'This keyword appears in the target job description but not in your resume. Add it only if you have relevant experience.',
        how: `If you have ${k.term} experience, add it to Skills and show it in the project or role where you used it. If you don't, leave it out — consider it a learning goal instead.`,
        truthStatus: 'UNSUPPORTED', truthReasons: ['Not evidenced in your resume — only you can confirm whether you have this skill.'],
        confidence: 0.9,
      });
    }
    // Responsibilities with no supporting bullet
    const uncovered = i.match.responsibilities.filter((r) => r.score < 0.2).slice(0, 4);
    for (const r of uncovered) {
      push({ type: 'relevance', severity: 'low', section: 'experience', key: r.text, title: 'Responsibility not reflected', what: `The job emphasises: “${r.text}”. None of your bullets clearly cover it.`, why: 'Recruiters compare your bullets against the listed responsibilities.', how: 'If you have done similar work, describe it in a bullet using the job’s terminology. If not, focus on adjacent experience you do have.' });
    }
    // Projects with zero overlap with the job
    if (i.job && i.doc.projects.length > 2) {
      const jt = new Set(i.job.keywords.map((k) => k.term));
      for (const p of i.doc.projects) {
        const t = findTerms([p.name, p.description, p.technologies.join(', '), ...p.bullets].join('\n'));
        if (![...t.keys()].some((x) => jt.has(x))) {
          push({ type: 'relevance', severity: 'info', section: 'projects', target: { section: 'projects', itemId: p.id }, key: p.id, title: `Low relevance: ${p.name || 'project'}`, what: 'This project shares no keywords with the target job.', why: 'Space on a targeted resume is best spent on the most relevant work.', how: 'Consider hiding it in this version (sections and items can differ per resume version).' });
        }
      }
    }
  }

  // Resume Truth System classification for every proposed change
  for (const x of out) {
    if (x.claimClass || !x.truthStatus) continue;
    if (x.truthStatus === 'UNSUPPORTED') x.claimClass = 'unsupported';
    else if (x.truthStatus === 'INFERRED') x.claimClass = 'needs-verification';
    else x.claimClass = x.type === 'skills' || x.type === 'keyword' ? 'verified' : 'derived';
  }

  const sev: Record<Severity, number> = { critical: 0, high: 1, medium: 2, low: 3, info: 4 };
  return out.sort((a, b) => sev[a.severity] - sev[b.severity]);
}

function formattingFix(id: string): string {
  switch (id) {
    case 'columns': return 'Use a single-column layout. All ResumeForge templates are single-column and ATS-safe.';
    case 'tables': return 'Replace layout tables with plain paragraphs and bullet lists.';
    case 'textboxes': return 'Move text out of text boxes into the main document body.';
    case 'images': return 'Remove photos, logos and decorative graphics.';
    case 'icons': return 'Replace icons with plain labels, e.g. “Email: you@example.com”.';
    case 'header': return 'Move contact details from the header/footer into the main body.';
    case 'fonts': return 'Use standard fonts such as Arial, Calibri, Helvetica or Times New Roman.';
    case 'chars': return 'Remove emoji and symbol characters; use plain text bullets.';
    case 'headings': return 'Rename sections to conventional headings: Summary, Experience, Education, Skills, Projects.';
    case 'dates': return 'Use a consistent format like “Jan 2024 – Present”.';
    case 'text': return 'Export your resume as a text-based PDF or DOCX (not a scan or image).';
    default: return 'Rebuild the resume with an ATS-safe template.';
  }
}
