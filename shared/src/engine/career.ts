import type { ResumeDocument } from '../schema/resume';
import type { JobIntelligence, KeywordCategory, KeywordStrength } from '../schema/analysis';
import { HARD_SKILL_CATEGORIES } from './taxonomy';
import { matchKeywords } from './matcher';

/**
 * Career Intelligence: aggregates every saved job description to show which
 * skills the user's target market asks for, and where the biggest gaps are.
 */
export interface CareerSkill {
  term: string;
  category: KeywordCategory;
  jobs: number;
  pct: number;
  critical: number;
  resumeStrength: KeywordStrength;
}

export interface CareerIntelligence {
  jobsAnalyzed: number;
  skills: CareerSkill[];
  strengths: CareerSkill[];
  opportunity: { skill: CareerSkill; message: string; advice: string; learningPath: string[] | null } | null;
  gaps: CareerSkill[];
}

/** General learning paths — clearly NOT derived from any job posting. */
export const LEARNING_PATHS: Record<string, string[]> = {
  Docker: ['Docker basics: images and containers', 'Write a Dockerfile for one of your projects', 'Multi-container apps with Docker Compose', 'Deploy a containerised project'],
  Kubernetes: ['Containers with Docker first', 'Pods, Deployments and Services', 'Run a local cluster (kind or minikube)', 'Deploy a small app with a Helm chart'],
  AWS: ['Cloud fundamentals (IAM, regions, billing alerts)', 'Host a static site on S3', 'Run an API on EC2 or Lambda', 'Add a managed database (RDS/DynamoDB)'],
  'Microsoft Azure': ['Azure fundamentals (AZ-900 topics)', 'Deploy a web app with App Service', 'Use Azure SQL or Cosmos DB', 'Set up CI/CD to Azure'],
  'Google Cloud': ['GCP fundamentals', 'Deploy a container to Cloud Run', 'Query data with BigQuery', 'Automate deploys with Cloud Build'],
  SQL: ['SELECT, WHERE, GROUP BY', 'JOINs and subqueries', 'Window functions', 'Build an analysis project on a real dataset'],
  'Power BI': ['Import and model data', 'DAX measures', 'Build an interactive dashboard', 'Publish a portfolio dashboard'],
  Tableau: ['Connect and shape data', 'Calculated fields and parameters', 'Dashboards and stories', 'Publish to Tableau Public'],
  PyTorch: ['Tensors and autograd', 'Train a model on a standard dataset', 'Write a custom training loop', 'Ship a model project with evaluation metrics'],
  TensorFlow: ['Keras sequential models', 'Training, validation and callbacks', 'Transfer learning', 'Serve a trained model'],
  'CI/CD': ['Git branching and pull requests', 'Run tests on every push with GitHub Actions', 'Build and publish artifacts', 'Automate deployment'],
  TypeScript: ['Types and interfaces', 'Generics', 'Type a React or Node project', 'Strict mode in a real project'],
  React: ['Components, props and state', 'Hooks and effects', 'Data fetching and routing', 'Ship a deployed React app'],
  'Apache Spark': ['DataFrames API', 'Transformations vs actions', 'Spark SQL', 'Process a large public dataset'],
  'Apache Airflow': ['DAGs and operators', 'Scheduling and retries', 'Build an ETL pipeline', 'Monitor and alert on failures'],
  Statistics: ['Descriptive statistics', 'Probability distributions', 'Hypothesis testing', 'Apply A/B testing to a dataset'],
  Git: ['Commits and branches', 'Merging and resolving conflicts', 'Pull requests and code review', 'Contribute to an open-source repo'],
  'Machine Learning': ['Supervised learning with scikit-learn', 'Train/validation/test splits and metrics', 'Feature engineering', 'An end-to-end project with reported metrics'],
};

export function careerIntelligence(doc: ResumeDocument | null, jobs: JobIntelligence[]): CareerIntelligence {
  const n = jobs.length;
  const agg = new Map<string, { category: KeywordCategory; jobs: number; critical: number }>();
  for (const j of jobs) {
    const seen = new Set<string>();
    for (const k of j.keywords) {
      if (!(HARD_SKILL_CATEGORIES.includes(k.category) || k.category === 'certification')) continue;
      if (seen.has(k.term)) continue;
      seen.add(k.term);
      const a = agg.get(k.term) ?? { category: k.category, jobs: 0, critical: 0 };
      a.jobs++;
      if (k.importance === 'critical') a.critical++;
      agg.set(k.term, a);
    }
  }
  // Resume strength per skill (evaluate as if every aggregated skill were critical)
  const pseudoJob: JobIntelligence = {
    role: '', company: '', seniority: 'unknown', experience: { min: null, max: null, text: '' }, education: [], requiredSkills: [], preferredSkills: [],
    responsibilities: [], qualifications: [], tools: [], technologies: [], certifications: [], domain: [], softSkills: [], source: 'rules',
    keywords: [...agg.entries()].map(([term, a]) => ({ term, category: a.category, importance: 'critical' as const, frequency: a.jobs, required: true, preferred: false })),
  };
  const strengths = new Map((doc ? matchKeywords(doc, pseudoJob) : []).map((k) => [k.term, k.strength] as const));

  const skills: CareerSkill[] = [...agg.entries()]
    .map(([term, a]) => ({ term, category: a.category, jobs: a.jobs, critical: a.critical, pct: n ? Math.round((a.jobs / n) * 100) : 0, resumeStrength: strengths.get(term) ?? 'missing' }))
    .sort((a, b) => b.jobs - a.jobs || b.critical - a.critical || a.term.localeCompare(b.term));

  const gaps = skills.filter((s) => s.resumeStrength === 'missing' && s.jobs >= Math.min(2, n));
  const top = gaps[0] ?? null;
  return {
    jobsAnalyzed: n,
    skills: skills.slice(0, 25),
    strengths: skills.filter((s) => s.resumeStrength === 'strong' || s.resumeStrength === 'implied').slice(0, 8),
    gaps: gaps.slice(0, 8),
    opportunity: top
      ? {
          skill: top,
          message: `${top.term} appears in ${top.pct}% of the jobs you analyzed (${top.jobs}/${n}) but is not currently represented in your resume.`,
          advice: `If you already have ${top.term} experience, add the project or role where you used it. If not, consider learning ${top.term} and adding a project that demonstrates it before claiming it as a skill.`,
          learningPath: LEARNING_PATHS[top.term] ?? null,
        }
      : null,
  };
}
