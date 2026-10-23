import { ITEM_LABELS, projectItems, type Project, type ProjectSection, type ResumeDocument } from '../schema/resume';
import type { BulletInsight, SuggestionTarget } from '../schema/analysis';
import { findTerms } from './taxonomy';
import { extractMetrics, firstWord, STRONG_VERBS } from './text';

/**
 * Project optimization + Smart Questions.
 * Instead of inventing missing details, we detect which facets of a project are
 * missing and ask the user targeted questions. Answers become user-provided facts.
 */

export type FacetKey = 'problem' | 'solution' | 'technology' | 'complexity' | 'contribution' | 'result' | 'scale';

export const FACET_LABELS: Record<FacetKey, string> = {
  problem: 'Problem',
  solution: 'Solution',
  technology: 'Technology',
  complexity: 'Technical complexity',
  contribution: 'Personal contribution',
  result: 'Result',
  scale: 'Scale',
};

export interface ProjectFacet {
  key: FacetKey;
  label: string;
  present: boolean;
  evidence?: string;
}

export type FactKey = 'datasetSize' | 'accuracy' | 'f1' | 'processingTime' | 'users' | 'timeSaved' | 'performance' | 'other';

export const FACT_FIELDS: Record<FactKey, { label: string; placeholder: string }> = {
  datasetSize: { label: 'Dataset size', placeholder: 'e.g. 15,000 records' },
  accuracy: { label: 'Model accuracy', placeholder: 'e.g. 92%' },
  f1: { label: 'F1 score', placeholder: 'e.g. 0.89' },
  processingTime: { label: 'Processing time', placeholder: 'e.g. under 2 seconds per request' },
  users: { label: 'Number of users', placeholder: 'e.g. 300' },
  timeSaved: { label: 'Time saved', placeholder: 'e.g. 6 hours per week' },
  performance: { label: 'Performance improvement', placeholder: 'e.g. page load time by 40%' },
  other: { label: 'Other measurable result', placeholder: 'e.g. won 2nd place among 120 teams' },
};

export interface SmartQuestion {
  id: string;
  target: SuggestionTarget;
  context: string;
  original: string;
  prompt: string;
  fields: FactKey[];
}

export interface ProjectInsight {
  section: ProjectSection;
  itemId: string;
  name: string;
  facets: ProjectFacet[];
  completeness: number;
  questions: SmartQuestion[];
}

const PROBLEM_RE = /\b(to|for|that|which)\s+(predict|detect|classify|automate|help|reduce|enable|solve|improve|track|analy[sz]e|forecast|recommend|manage|monitor|identify|score|optimi[sz]e|simplify|streamline)\w*/i;
const COMPLEXITY_RE = /\b(pipeline|architecture|real[- ]?time|distributed|scal|concurren|algorithm|model|neural|api|database|schema|deploy|microservice|authentication|cach|queue|stream|optimi[sz]|index|embedding|vector|inference|training|fine[- ]?tun)/i;
const RESULT_RE = /\b(achiev|improv|reduc|increas|accura|won|award|deployed|launched|adopted|used by|served|saved|cut|boost|rank|placed|selected|published|f1|precision|recall)/i;
const SCALE_RE = /\b\d[\d,.]*\s*(k|m|\+)?\s*(users|records|rows|images|documents|requests|samples|transactions|students|customers|visitors|datasets|gb|tb|mb|files|pages|endpoints|teams)\b/i;
const TEAM_RE = /\b(team of|with a team|teammates|group project|collaborat)/i;

function domainOf(text: string): 'ml' | 'web' | 'data' | 'generic' {
  const t = findTerms(text);
  const cats = new Set([...t.values()].map((h) => h.term.category));
  if (/\b(model|classif|predict|train|neural|accuracy|dataset|detect)\w*/i.test(text) || [...t.keys()].some((k) => /Learning|PyTorch|TensorFlow|scikit|Keras|YOLO|OpenCV|NLP|Language/i.test(k))) return 'ml';
  if (cats.has('framework') && /\b(web|app|website|frontend|backend|api|portal|dashboard|platform|store|site)\b/i.test(text)) return 'web';
  if (/\b(dashboard|report|sql|etl|analysis|analy[sz]ed|insight|kpi)\b/i.test(text)) return 'data';
  return 'generic';
}

export function factFieldsFor(text: string): FactKey[] {
  switch (domainOf(text)) {
    case 'ml': return ['datasetSize', 'accuracy', 'f1', 'processingTime', 'users', 'other'];
    case 'web': return ['users', 'performance', 'processingTime', 'timeSaved', 'other'];
    case 'data': return ['datasetSize', 'timeSaved', 'users', 'other'];
    default: return ['users', 'timeSaved', 'performance', 'datasetSize', 'other'];
  }
}

function questionPrompt(text: string): string {
  switch (domainOf(text)) {
    case 'ml': return 'What dataset did you use and what evaluation metric did you achieve?';
    case 'web': return 'How many people used it, or what did it measurably improve?';
    case 'data': return 'How much data did you work with, and what did the analysis change or save?';
    default: return 'Do you know a measurable result for this work?';
  }
}

export function projectFacets(p: Project): ProjectFacet[] {
  const all = [p.name, p.description, ...p.bullets].join('\n');
  const techs = p.technologies.length ? p.technologies : [...findTerms(all).keys()];
  const verbs = p.bullets.filter((b) => STRONG_VERBS.has(firstWord(b)));
  const metrics = extractMetrics(all);
  const facets: ProjectFacet[] = [
    { key: 'problem', label: FACET_LABELS.problem, present: PROBLEM_RE.test(all) || p.description.split(/\s+/).length >= 6, evidence: p.description || undefined },
    { key: 'solution', label: FACET_LABELS.solution, present: verbs.length > 0 || p.description.length > 0 },
    { key: 'technology', label: FACET_LABELS.technology, present: techs.length > 0, evidence: techs.slice(0, 5).join(', ') || undefined },
    { key: 'complexity', label: FACET_LABELS.complexity, present: COMPLEXITY_RE.test(all) || techs.length >= 3 },
    { key: 'contribution', label: FACET_LABELS.contribution, present: verbs.length > 0 && !(TEAM_RE.test(all) && verbs.length < 2) },
    { key: 'result', label: FACET_LABELS.result, present: metrics.length > 0 || RESULT_RE.test(all), evidence: metrics[0] },
    { key: 'scale', label: FACET_LABELS.scale, present: SCALE_RE.test(all) },
  ];
  return facets;
}

/** Facet checklist + smart questions for every project. */
export function analyzeProjects(doc: ResumeDocument): ProjectInsight[] {
  return projectItems(doc).map(({ section, item: p }) => {
    const facets = projectFacets(p);
    const questions: SmartQuestion[] = [];
    const all = [p.name, p.description, ...p.bullets].join(' ');
    const missing = new Set(facets.filter((f) => !f.present).map((f) => f.key));
    if (missing.has('result') || missing.has('scale')) {
      const idx = Math.max(0, p.bullets.findIndex((b) => b.trim() && !extractMetrics(b).length));
      const bullet = p.bullets[idx] ?? '';
      if (bullet.trim()) {
        questions.push({ id: `pq:${p.id}:${idx}`, target: { section, itemId: p.id, field: 'bullets', index: idx }, context: `${ITEM_LABELS[section]} → ${p.name}`, original: bullet, prompt: questionPrompt(all), fields: factFieldsFor(all) });
      }
    }
    const completeness = Math.round((facets.filter((f) => f.present).length / facets.length) * 100);
    return { section, itemId: p.id, name: p.name, facets, completeness, questions };
  });
}

/** Smart questions for experience/project bullets that lack a measurable result. */
export function bulletQuestions(bullets: BulletInsight[], limit = 8): SmartQuestion[] {
  return bullets
    .filter((b) => !b.hasMetric && b.wordCount >= 4)
    .slice(0, limit)
    .map((b) => ({
      id: `bq:${b.target.itemId}:${b.target.index}`,
      target: b.target,
      context: b.context,
      original: b.text,
      prompt: `Your bullet says: “${b.text}”. To improve it, do you know any of these?`,
      fields: factFieldsFor(`${b.context} ${b.text}`),
    }));
}

const clean = (v: string | undefined) => (v ?? '').replace(/\s+/g, ' ').replace(/[<>]/g, '').trim().slice(0, 80);

/**
 * Rebuilds a bullet with facts the USER supplied. Never adds anything else.
 * Returns the new text plus the exact phrase added (used as TruthGuard context).
 */
export function composeWithFacts(bullet: string, facts: Partial<Record<FactKey, string>>): { text: string; added: string } {
  const f = Object.fromEntries(Object.entries(facts).map(([k, v]) => [k, clean(v)]).filter(([, v]) => v)) as Partial<Record<FactKey, string>>;
  const base = bullet.trim().replace(/[.;,\s]+$/, '');
  const parts: string[] = [];
  if (f.datasetSize) parts.push(`on a dataset of ${f.datasetSize.replace(/^a dataset of\s+/i, '')}`);
  const metrics = [f.accuracy && `${f.accuracy.replace(/\s*accuracy$/i, '')} accuracy`, f.f1 && `an F1 score of ${f.f1.replace(/^f1\s*(score)?\s*(of)?\s*/i, '')}`].filter(Boolean);
  if (metrics.length) parts.push(`achieving ${metrics.join(' and ')}`);
  if (f.users) parts.push(`used by ${f.users.replace(/\s*users?$/i, '')} users`);
  if (f.performance) parts.push(`improving ${f.performance.replace(/^improving\s+/i, '')}`);
  if (f.timeSaved) parts.push(`saving ${f.timeSaved.replace(/^saving\s+/i, '')}`);
  if (f.processingTime) parts.push(`with a processing time of ${f.processingTime.replace(/^(with a )?processing time of\s+/i, '')}`);
  if (f.other) parts.push(f.other);
  if (!parts.length) return { text: bullet, added: '' };
  const [first, ...rest] = parts;
  const joiner = first.startsWith('on a dataset') ? ' ' : ', ';
  const added = [first, ...rest].join(', ');
  return { text: `${base}${joiner}${first}${rest.length ? ', ' + rest.join(', ') : ''}.`, added };
}
