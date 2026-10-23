import { BULLET_SECTIONS, entryItems, projectItems, workEntries, type ResumeDocument } from '../schema/resume';
import type { Evidence, Importance, JobIntelligence, JobMatchReport, KeywordMatch, KeywordStrength, ResponsibilityMatch } from '../schema/analysis';
import { resumeFragments, type Fragment } from './corpus';
import { findTerms, HARD_SKILL_CATEGORIES } from './taxonomy';
import { contentTokens, coverage, totalYears, clamp } from './text';

const WEIGHT: Record<Importance, number> = { critical: 3, important: 2, nice: 1 };

function snippet(text: string, max = 140): string {
  const t = text.replace(/\s+/g, ' ').trim();
  return t.length > max ? t.slice(0, max - 1) + '…' : t;
}

interface IndexedFragment extends Fragment {
  terms: Set<string>;
  tokens: Set<string>;
}

function indexFragments(doc: ResumeDocument): IndexedFragment[] {
  return resumeFragments(doc).map((f) => ({ ...f, terms: new Set(findTerms(f.text).keys()), tokens: new Set(contentTokens(f.text)) }));
}

/**
 * Supporting technologies that demonstrate a broader keyword.
 * "Built a fraud model with scikit-learn" is evidence of Machine Learning even if
 * the phrase never appears. Implied matches get less credit than explicit ones.
 */
export const SUPPORTING_TERMS: Record<string, string[]> = {
  'Machine Learning': ['scikit-learn', 'PyTorch', 'TensorFlow', 'Keras', 'XGBoost', 'LightGBM', 'Neural Networks', 'Deep Learning', 'Predictive Modeling'],
  'Deep Learning': ['PyTorch', 'TensorFlow', 'Keras', 'Neural Networks', 'Transformers'],
  'Data Analysis': ['Pandas', 'NumPy', 'Power BI', 'Tableau', 'Microsoft Excel', 'Statistics', 'SQL'],
  'Data Visualization': ['Power BI', 'Tableau', 'Matplotlib', 'Seaborn', 'Plotly', 'Looker'],
  'REST APIs': ['Express.js', 'FastAPI', 'Flask', 'Django', 'Spring Boot', 'NestJS'],
  'Cloud Computing': ['AWS', 'Microsoft Azure', 'Google Cloud'],
  'CI/CD': ['GitHub Actions', 'Jenkins'],
  'Version Control': ['Git', 'GitHub', 'GitLab'],
  'Natural Language Processing': ['Transformers', 'Hugging Face', 'LangChain', 'Large Language Models'],
  'Computer Vision': ['OpenCV', 'YOLO'],
  'Generative AI': ['Large Language Models', 'LangChain', 'OpenAI API', 'Retrieval-Augmented Generation'],
  'Big Data': ['Apache Spark', 'Hadoop', 'Databricks'],
  'Data Pipelines': ['Apache Airflow', 'ETL', 'Apache Kafka', 'dbt'],
  'Unit Testing': ['Jest', 'PyTest', 'JUnit', 'Cypress', 'Playwright', 'Selenium'],
  NoSQL: ['MongoDB', 'Redis', 'DynamoDB', 'Cassandra', 'Firebase'],
};

const STRENGTH_RANK: Record<KeywordStrength, number> = { strong: 4, implied: 3, listed: 2, mentioned: 1, missing: 0 };

function fragmentStrength(f: Fragment): KeywordStrength {
  // demonstrated in work: experience, internships, research, leadership, projects, hackathons, open source, volunteering
  if ((BULLET_SECTIONS as readonly string[]).includes(f.section)) return 'strong';
  if (f.section === 'skills' || f.section === 'certifications' || f.section === 'coursework') return 'listed';
  return 'mentioned';
}

/** Matches every job keyword against the resume and records where (and how strongly) it was found. */
export function matchKeywords(doc: ResumeDocument, job: JobIntelligence, frags = indexFragments(doc)): KeywordMatch[] {
  return job.keywords.map((k) => {
    const evidence: Evidence[] = [];
    const seenLabels = new Set<string>();
    const phraseTokens = k.category === 'domain' ? contentTokens(k.term) : [];
    let strength: KeywordStrength = 'missing';
    for (const f of frags) {
      const hit = k.category === 'domain' ? phraseTokens.length > 0 && phraseTokens.every((t) => f.tokens.has(t)) : f.terms.has(k.term);
      if (!hit) continue;
      const st = fragmentStrength(f);
      if (STRENGTH_RANK[st] > STRENGTH_RANK[strength]) strength = st;
      if (seenLabels.has(f.label)) continue;
      seenLabels.add(f.label);
      evidence.push({ section: f.section, label: f.label, snippet: snippet(f.text) });
    }
    // Implied by supporting technology used in real work (never by a skills list alone)
    let supporting: string[] | undefined;
    if (strength !== 'strong' && SUPPORTING_TERMS[k.term]) {
      const sup = new Set<string>();
      const supEvidence: Evidence[] = [];
      for (const f of frags) {
        if (fragmentStrength(f) !== 'strong') continue;
        const found = SUPPORTING_TERMS[k.term].filter((t) => f.terms.has(t));
        if (!found.length) continue;
        found.forEach((t) => sup.add(t));
        if (!seenLabels.has(f.label)) { seenLabels.add(f.label); supEvidence.push({ section: f.section, label: f.label, snippet: snippet(f.text) }); }
      }
      if (sup.size) {
        supporting = [...sup];
        if (STRENGTH_RANK.implied > STRENGTH_RANK[strength]) strength = 'implied';
        evidence.push(...supEvidence);
      }
    }
    return { ...k, matched: strength !== 'missing', strength, supporting, evidence: evidence.slice(0, 5) };
  });
}

function weightedCoverage(items: KeywordMatch[]): number {
  const total = items.reduce((s, k) => s + WEIGHT[k.importance], 0);
  if (!total) return 1;
  return items.filter((k) => k.matched).reduce((s, k) => s + WEIGHT[k.importance], 0) / total;
}

const DEGREE_LEVEL: Array<[number, RegExp]> = [
  [3, /\b(ph\.?d|doctorate|doctoral)\b/i],
  [2, /\b(master'?s?|m\.?\s?tech|m\.?\s?s\.?|m\.?\s?sc|mba|m\.?\s?e\.?|mca|postgraduate)\b/i],
  [1, /\b(bachelor'?s?|b\.?\s?tech|b\.?\s?e\.?|b\.?\s?s\.?c?|b\.?\s?a\.?|bca|undergraduate|degree)\b/i],
];
function degreeLevel(s: string): number {
  for (const [lvl, re] of DEGREE_LEVEL) if (re.test(s)) return lvl;
  return 0;
}

export function matchResumeToJob(doc: ResumeDocument, job: JobIntelligence, now = new Date()): { report: JobMatchReport; keywords: KeywordMatch[] } {
  const frags = indexFragments(doc);
  const keywords = matchKeywords(doc, job, frags);

  // Keywords: weighted by importance
  const keywordScore = weightedCoverage(keywords);

  // Skills: hard skills only, with a bonus for skills demonstrated in experience/projects (not just listed)
  const hard = keywords.filter((k) => HARD_SKILL_CATEGORIES.includes(k.category) || k.category === 'certification');
  const hardCoverage = weightedCoverage(hard);
  const matchedHard = hard.filter((k) => k.matched);
  const demonstrated = matchedHard.filter((k) => k.evidence.some((e) => (BULLET_SECTIONS as readonly string[]).includes(e.section)));
  const demoShare = matchedHard.length ? demonstrated.length / matchedHard.length : 0;
  const skills = hard.length ? 0.75 * hardCoverage + 0.25 * demoShare : 1;

  // Experience: years, responsibilities overlap, title alignment
  const yearsFound = totalYears(workEntries(doc).map((e) => ({ start: e.startDate, end: e.endDate, current: e.current })), now);
  const yearsRequired = job.experience.min;
  const yearsScore = yearsRequired === null || yearsRequired === 0 ? 1 : clamp(yearsFound / yearsRequired, 0, 1);
  const bulletFrags = frags.filter((f) => f.kind === 'bullet' || f.kind === 'description' || f.kind === 'summary');
  const responsibilities: ResponsibilityMatch[] = job.responsibilities.map((r) => {
    const rt = contentTokens(r);
    let best: IndexedFragment | undefined;
    let bestScore = 0;
    for (const f of bulletFrags) {
      const sc = coverage(rt, f.tokens);
      if (sc > bestScore) { bestScore = sc; best = f; }
    }
    return { text: r, score: Math.round(bestScore * 100) / 100, bestEvidence: best && bestScore >= 0.2 ? { section: best.section, label: best.label, snippet: snippet(best.text) } : undefined };
  });
  const respAvg = responsibilities.length ? responsibilities.reduce((s, r) => s + r.score, 0) / responsibilities.length : 0.5;
  const respScore = clamp(respAvg / 0.45, 0, 1);
  const roleTokens = contentTokens(job.role).filter((t) => !['senior', 'junior', 'intern', 'lead', 'associate', 'staff'].includes(t));
  const titleCorpus = new Set(contentTokens([doc.personal.headline, ...entryItems(doc).map((e) => e.item.role), ...projectItems(doc).map((p) => p.item.name), doc.summary].join(' ')));
  const titleScore = roleTokens.length ? coverage(roleTokens, titleCorpus) : 0.5;
  const experience = 0.4 * yearsScore + 0.4 * respScore + 0.2 * titleScore;

  // Education
  let education = 1;
  if (job.education.length) {
    const required = Math.max(...job.education.map(degreeLevel), 0);
    const have = Math.max(0, ...doc.education.map((e) => degreeLevel(`${e.degree} ${e.field}`)));
    if (!doc.education.length) education = 0;
    else if (required === 0 || have >= required) education = 1;
    else if (have > 0) education = 0.6;
    else education = 0.4;
    const fieldTokens = contentTokens(job.education.join(' ')).filter((t) => !['bachelor', 'master', 'degree', 'equivalent', 'ph.d', 'phd'].includes(t));
    const eduTokens = new Set(contentTokens(doc.education.map((e) => `${e.degree} ${e.field}`).join(' ')));
    if (fieldTokens.length && coverage(fieldTokens, eduTokens) === 0 && education === 1) education = 0.85;
  }

  const overall = 0.35 * skills + 0.25 * experience + 0.3 * keywordScore + 0.1 * education;
  const missing = keywords.filter((k) => !k.matched);
  const order: Record<Importance, number> = { critical: 0, important: 1, nice: 2 };
  const byImportance = (a: KeywordMatch, b: KeywordMatch) => order[a.importance] - order[b.importance] || b.frequency - a.frequency;

  const report: JobMatchReport = {
    overall: Math.round(overall * 100),
    skills: Math.round(skills * 100),
    experience: Math.round(experience * 100),
    keywords: Math.round(keywordScore * 100),
    education: Math.round(education * 100),
    strong: keywords.filter((k) => k.matched).sort(byImportance),
    missing: missing.sort(byImportance),
    gaps: {
      critical: missing.filter((k) => k.importance === 'critical' && k.category !== 'soft'),
      important: missing.filter((k) => k.importance === 'important' && k.category !== 'domain'),
      nice: missing.filter((k) => k.importance === 'nice' || (k.importance === 'important' && k.category === 'domain')),
    },
    responsibilities,
    yearsRequired,
    yearsFound,
    components: { years: yearsScore, responsibilities: respScore, title: titleScore },
  };
  return { report, keywords };
}
