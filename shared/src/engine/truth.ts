import type { TruthStatus } from '../schema/analysis';
import { findTerms } from './taxonomy';
import { extractNumbers, SCOPE_ESCALATION, stem } from './text';

/**
 * TruthGuard — deterministic fabrication detector.
 *
 * Every AI (or rule) rewrite passes through here before it reaches the user.
 * It compares the suggestion against the original text, the surrounding item
 * (same job / project) and the full resume, and classifies it:
 *
 *  SUPPORTED   – every fact in the suggestion already exists in the resume
 *  INFERRED    – plausible, but connects facts in a new way or adds framing (needs user verification)
 *  UNSUPPORTED – introduces numbers, skills or tools the user never claimed (never auto-applied)
 */
export interface TruthInput {
  original: string;
  suggested: string;
  /** text of the same item (role/company/technologies/other bullets) */
  context?: string;
  /** the whole resume as text */
  corpus: string;
  /** terms the user explicitly confirmed they have (e.g. accepted from a skill-gap prompt) */
  allowTerms?: string[];
}

export interface TruthCheck {
  status: TruthStatus;
  reasons: string[];
  newNumbers: string[];
  newTerms: string[];
  linkedTerms: string[];
  escalations: string[];
  newProperNouns: string[];
}

const SAFE_CAPS = new Set([
  'api', 'apis', 'ui', 'ux', 'ml', 'ai', 'sql', 'etl', 'kpi', 'kpis', 'crud', 'mvp', 'saas', 'b2b', 'b2c', 'url', 'json', 'csv', 'pdf',
  'http', 'https', 'id', 'qa', 'ci', 'cd', 'oop', 'llm', 'llms', 'nlp', 'gpu', 'cpu', 'os', 'it', 'hr', 'erp', 'crm', 'seo', 'roi',
  'i', 'a', 'an', 'the', 'and', 'with', 'for', 'using', 'via', 'to', 'of', 'in', 'on',
]);

const OUTCOME_PHRASES = [
  'resulting in', 'leading to', 'which improved', 'which increased', 'which reduced', 'improving', 'increasing', 'reducing',
  'boosting', 'saving', 'cutting', 'accelerating', 'driving', 'enabling a', 'achieving',
];

const rank: Record<TruthStatus, number> = { SUPPORTED: 0, INFERRED: 1, UNSUPPORTED: 2 };

export function stricterTruth(a: TruthStatus | undefined, b: TruthStatus | undefined): TruthStatus {
  const x = a ?? 'SUPPORTED';
  const y = b ?? 'SUPPORTED';
  return rank[x] >= rank[y] ? x : y;
}

function hasPhrase(text: string, phrase: string): boolean {
  const re = new RegExp(`(^|[^a-z])${phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z]|$)`, 'i');
  return re.test(text);
}

function stemSet(text: string): Set<string> {
  return new Set((text.toLowerCase().match(/[a-z]+/g) ?? []).map(stem));
}

export function verifyRewrite(input: TruthInput): TruthCheck {
  const { original, suggested, corpus } = input;
  const context = `${original}\n${input.context ?? ''}`;
  const allow = new Set((input.allowTerms ?? []).map((t) => t.toLowerCase()));
  const reasons: string[] = [];
  let status: TruthStatus = 'SUPPORTED';
  const bump = (s: TruthStatus) => (status = stricterTruth(status, s));

  // 1. Numbers / metrics never seen in the resume → fabricated
  const known = new Set(extractNumbers(`${context}\n${corpus}`));
  const newNumbers = [...new Set(extractNumbers(suggested))].filter((n) => !known.has(n));
  if (newNumbers.length) {
    bump('UNSUPPORTED');
    reasons.push(`Introduces figure(s) not present in your resume: ${newNumbers.join(', ')}.`);
  }

  // 2. Skills / tools never claimed → fabricated. Claimed elsewhere but not in this item → needs verification.
  const sugTerms = findTerms(suggested);
  const corpusTerms = findTerms(corpus);
  const contextTerms = findTerms(context);
  const newTerms: string[] = [];
  const linkedTerms: string[] = [];
  for (const name of sugTerms.keys()) {
    if (allow.has(name.toLowerCase())) continue;
    if (!corpusTerms.has(name)) newTerms.push(name);
    else if (!contextTerms.has(name)) linkedTerms.push(name);
  }
  if (newTerms.length) {
    bump('UNSUPPORTED');
    reasons.push(`Mentions ${newTerms.join(', ')}, which you have not listed anywhere in your resume.`);
  }
  if (linkedTerms.length) {
    bump('INFERRED');
    reasons.push(`Connects ${linkedTerms.join(', ')} to this item. Confirm you actually used it here.`);
  }

  // 3. Scope / seniority escalation ("led", "team of", "production"...)
  const ctxStems = stemSet(context);
  const escalations = SCOPE_ESCALATION.filter((w) => {
    if (!hasPhrase(suggested, w)) return false;
    if (hasPhrase(context, w)) return false;
    const ws = w.split(/\s+/).map(stem);
    return !ws.every((x) => ctxStems.has(x));
  });
  if (escalations.length) {
    bump('INFERRED');
    reasons.push(`Adds scope or leadership language (${escalations.join(', ')}) not stated in the original.`);
  }

  // 4. Outcome claims without stated outcome
  const outcomes = OUTCOME_PHRASES.filter((p) => hasPhrase(suggested, p) && !hasPhrase(context, p));
  if (outcomes.length) {
    bump('INFERRED');
    reasons.push(`Implies an outcome ("${outcomes[0]}") that the original does not state.`);
  }

  // 5. New proper nouns (possible invented companies / products)
  const corpusLower = `${context}\n${corpus}`.toLowerCase();
  const termText = [...sugTerms.keys()].join(' ').toLowerCase();
  const newProperNouns: string[] = [];
  const sentences = suggested.split(/(?<=[.!?])\s+/);
  for (const s of sentences) {
    const toks = s.match(/[A-Za-z][A-Za-z0-9&.+#-]*/g) ?? [];
    toks.forEach((t, i) => {
      if (i === 0) return;
      if (!/^[A-Z]/.test(t)) return;
      const lower = t.toLowerCase().replace(/[.]+$/, '');
      if (SAFE_CAPS.has(lower) || corpusLower.includes(lower) || termText.includes(lower)) return;
      newProperNouns.push(t);
    });
  }
  if (newProperNouns.length) {
    bump('INFERRED');
    reasons.push(`Introduces name(s) not found in your resume: ${[...new Set(newProperNouns)].join(', ')}.`);
  }

  if (status === 'SUPPORTED') reasons.push('Every fact in this suggestion already appears in your resume.');
  return { status, reasons, newNumbers, newTerms, linkedTerms, escalations, newProperNouns: [...new Set(newProperNouns)] };
}

/** Verifies that an AI-extracted value really occurs in the source document (used by the parser). */
export function appearsInSource(value: string, source: string): boolean {
  const v = value.trim().toLowerCase().replace(/\s+/g, ' ');
  if (!v) return true;
  const src = source.toLowerCase().replace(/\s+/g, ' ');
  if (src.includes(v)) return true;
  // tolerate punctuation/ordering differences: 80% of content tokens must be present
  const toks = v.match(/[a-z0-9+#]+/g) ?? [];
  if (toks.length === 0) return true;
  const hits = toks.filter((t) => src.includes(t)).length;
  return hits / toks.length >= 0.8;
}
