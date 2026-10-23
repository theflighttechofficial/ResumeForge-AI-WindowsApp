import type { KeywordCategory } from '../schema/analysis';

/**
 * Skill taxonomy used for deterministic keyword extraction.
 * Each entry: canonical name, category, aliases, flags.
 *  - cs:     case-sensitive match (avoids "go", "rest", "excel" as plain English words)
 *  - strict: single-letter / highly ambiguous terms; only matched in list-like context
 */
type Flag = 'cs' | 'strict';
type Entry = [canonical: string, category: KeywordCategory, aliases?: string[], flags?: Flag[]];

const ENTRIES: Entry[] = [
  // Programming languages
  ['Python', 'language'],
  ['Java', 'language'],
  ['JavaScript', 'language', ['JS', 'ECMAScript', 'ES6'], ['cs']],
  ['TypeScript', 'language', [], []],
  ['C++', 'language', ['CPP']],
  ['C#', 'language', ['C Sharp', 'CSharp']],
  ['C', 'language', [], ['cs', 'strict']],
  ['R', 'language', [], ['cs', 'strict']],
  ['Go', 'language', ['Golang'], ['cs', 'strict']],
  ['Rust', 'language', [], ['cs']],
  ['Kotlin', 'language'],
  ['Swift', 'language', [], ['cs']],
  ['PHP', 'language'],
  ['Ruby', 'language', [], ['cs']],
  ['Scala', 'language', [], ['cs']],
  ['Perl', 'language', [], ['cs']],
  ['Dart', 'language', [], ['cs']],
  ['MATLAB', 'language', ['Matlab']],
  ['SQL', 'language', [], ['cs']],
  ['Bash', 'language', ['Shell Scripting'], ['cs']],
  ['HTML', 'language', ['HTML5']],
  ['CSS', 'language', ['CSS3']],
  ['Solidity', 'language'],
  ['VBA', 'language', [], ['cs']],
  ['SAS', 'language', [], ['cs']],

  // Frameworks & libraries
  ['React', 'framework', ['React.js', 'ReactJS']],
  ['React Native', 'framework'],
  ['Next.js', 'framework', ['NextJS', 'Next JS']],
  ['Angular', 'framework', ['AngularJS']],
  ['Vue.js', 'framework', ['Vue', 'VueJS']],
  ['Svelte', 'framework', ['SvelteKit']],
  ['Redux', 'framework'],
  ['Node.js', 'framework', ['NodeJS', 'Node'], ['cs']],
  ['Express.js', 'framework', ['Express', 'ExpressJS'], ['cs']],
  ['NestJS', 'framework'],
  ['Django', 'framework'],
  ['Flask', 'framework'],
  ['FastAPI', 'framework'],
  ['Spring Boot', 'framework', ['Spring Framework'], []],
  ['Hibernate', 'framework'],
  ['Laravel', 'framework'],
  ['Ruby on Rails', 'framework', ['Rails'], ['cs']],
  ['.NET', 'framework', ['ASP.NET', 'dotnet', '.NET Core']],
  ['Flutter', 'framework'],
  ['Tailwind CSS', 'framework', ['Tailwind', 'TailwindCSS']],
  ['Bootstrap', 'framework', [], ['cs']],
  ['jQuery', 'framework'],
  ['GraphQL', 'framework'],
  ['REST APIs', 'framework', ['REST', 'RESTful', 'REST API', 'RESTful APIs'], ['cs']],
  ['gRPC', 'framework'],
  ['WebSockets', 'framework', ['WebSocket', 'Socket.io']],
  ['Jest', 'framework', [], ['cs']],
  ['Cypress', 'framework', [], ['cs']],
  ['Selenium', 'framework'],
  ['Playwright', 'framework'],
  ['JUnit', 'framework'],
  ['PyTest', 'framework', ['pytest']],
  ['Android', 'framework', ['Android SDK'], ['cs']],
  ['iOS', 'framework', [], ['cs']],

  // Data & AI
  ['Machine Learning', 'data', ['ML'], ['cs']],
  ['Deep Learning', 'data', ['DL'], ['cs']],
  ['Artificial Intelligence', 'data', ['AI'], ['cs']],
  ['Natural Language Processing', 'data', ['NLP']],
  ['Computer Vision', 'data', [], []],
  ['Large Language Models', 'data', ['LLM', 'LLMs']],
  ['Generative AI', 'data', ['GenAI', 'Gen AI']],
  ['Retrieval-Augmented Generation', 'data', ['RAG'], ['cs']],
  ['Prompt Engineering', 'data'],
  ['PyTorch', 'data'],
  ['TensorFlow', 'data'],
  ['Keras', 'data'],
  ['scikit-learn', 'data', ['sklearn', 'scikit learn', 'Scikit-Learn']],
  ['Pandas', 'data', [], []],
  ['NumPy', 'data'],
  ['SciPy', 'data'],
  ['Matplotlib', 'data'],
  ['Seaborn', 'data'],
  ['Plotly', 'data'],
  ['OpenCV', 'data'],
  ['YOLO', 'data', ['YOLOv5', 'YOLOv8'], ['cs']],
  ['Hugging Face', 'data', ['HuggingFace', 'Hugging Face Transformers']],
  ['LangChain', 'data'],
  ['LlamaIndex', 'data'],
  ['OpenAI API', 'data', ['OpenAI']],
  ['Vector Databases', 'data', ['Vector Database', 'Vector DB']],
  ['FAISS', 'data'],
  ['Pinecone', 'data'],
  ['MLOps', 'data'],
  ['MLflow', 'data'],
  ['Kubeflow', 'data'],
  ['XGBoost', 'data'],
  ['LightGBM', 'data'],
  ['Feature Engineering', 'data'],
  ['Model Deployment', 'data', ['deploy models', 'deploying models', 'model serving', 'deploy machine learning models']],
  ['Data Analysis', 'data', ['data analytics', 'analyze data', 'analyzing data', 'analyse data']],
  ['Data Visualization', 'data', ['data visualisation', 'visualization', 'visualisation']],
  ['Data Cleaning', 'data', ['data wrangling', 'data preprocessing', 'data cleansing']],
  ['Data Modeling', 'data', ['data modelling']],
  ['Data Mining', 'data'],
  ['Data Pipelines', 'data', ['data pipeline', 'ML pipeline', 'ETL pipeline', 'machine learning pipeline']],
  ['ETL', 'data', ['ELT'], ['cs']],
  ['Data Warehousing', 'data', ['data warehouse']],
  ['Big Data', 'data'],
  ['Statistics', 'data', ['statistical analysis', 'statistical modeling']],
  ['A/B Testing', 'data', ['AB testing', 'A/B tests', 'experimentation']],
  ['Predictive Modeling', 'data', ['predictive models', 'predictive analytics']],
  ['Time Series', 'data', ['time-series', 'time series forecasting']],
  ['Forecasting', 'data'],
  ['Reinforcement Learning', 'data'],
  ['Neural Networks', 'data', ['neural network', 'CNN', 'RNN', 'LSTM']],
  ['Transformers', 'data', ['transformer models', 'BERT']],
  ['Apache Spark', 'data', ['Spark', 'PySpark'], ['cs']],
  ['Hadoop', 'data'],
  ['Apache Airflow', 'data', ['Airflow']],
  ['Apache Kafka', 'data', ['Kafka']],
  ['dbt', 'data', [], ['cs']],
  ['Databricks', 'data'],
  ['Business Intelligence', 'data', ['BI'], ['cs']],
  ['Dashboards', 'data', ['dashboard', 'dashboarding']],
  ['KPI Reporting', 'data', ['KPIs', 'KPI']],

  // Databases
  ['PostgreSQL', 'database', ['Postgres']],
  ['MySQL', 'database'],
  ['SQLite', 'database'],
  ['MongoDB', 'database', ['Mongo'], ['cs']],
  ['Redis', 'database'],
  ['Elasticsearch', 'database', ['Elastic Search', 'OpenSearch']],
  ['DynamoDB', 'database'],
  ['Cassandra', 'database'],
  ['Oracle Database', 'database', ['Oracle', 'PL/SQL'], ['cs']],
  ['SQL Server', 'database', ['MSSQL', 'MS SQL', 'T-SQL']],
  ['NoSQL', 'database'],
  ['Snowflake', 'database', [], ['cs']],
  ['BigQuery', 'database'],
  ['Amazon Redshift', 'database', ['Redshift']],
  ['Firebase', 'database', ['Firestore']],
  ['Supabase', 'database'],
  ['Neo4j', 'database'],

  // Cloud
  ['AWS', 'cloud', ['Amazon Web Services']],
  ['Microsoft Azure', 'cloud', ['Azure']],
  ['Google Cloud', 'cloud', ['GCP', 'Google Cloud Platform']],
  ['AWS Lambda', 'cloud', ['Lambda'], ['cs']],
  ['Amazon EC2', 'cloud', ['EC2']],
  ['Amazon S3', 'cloud', ['S3'], ['cs']],
  ['Amazon SageMaker', 'cloud', ['SageMaker']],
  ['Vertex AI', 'cloud'],
  ['Serverless', 'cloud'],
  ['Vercel', 'cloud'],
  ['Heroku', 'cloud'],
  ['Netlify', 'cloud'],
  ['Cloud Computing', 'cloud'],

  // Tools / DevOps
  ['Git', 'tool', [], []],
  ['GitHub', 'tool'],
  ['GitLab', 'tool'],
  ['Bitbucket', 'tool'],
  ['Docker', 'tool', ['containerization', 'containerized', 'Dockerfile']],
  ['Kubernetes', 'tool', ['K8s']],
  ['Terraform', 'tool'],
  ['Ansible', 'tool'],
  ['Jenkins', 'tool'],
  ['GitHub Actions', 'tool'],
  ['CI/CD', 'tool', ['CI CD', 'continuous integration', 'continuous deployment', 'continuous delivery']],
  ['Linux', 'tool', ['Unix', 'Ubuntu']],
  ['Nginx', 'tool'],
  ['Jira', 'tool', ['JIRA']],
  ['Confluence', 'tool'],
  ['Figma', 'tool'],
  ['Postman', 'tool'],
  ['Webpack', 'tool'],
  ['Vite', 'tool', [], ['cs']],
  ['Storybook', 'tool'],
  ['Tableau', 'tool'],
  ['Power BI', 'tool', ['PowerBI', 'Power-BI']],
  ['Looker', 'tool', ['Looker Studio']],
  ['Microsoft Excel', 'tool', ['Excel', 'MS Excel', 'Advanced Excel'], ['cs']],
  ['Google Sheets', 'tool'],
  ['Power Query', 'tool'],
  ['DAX', 'tool', [], ['cs']],
  ['SPSS', 'tool'],
  ['Jupyter', 'tool', ['Jupyter Notebook', 'JupyterLab']],
  ['VS Code', 'tool', ['Visual Studio Code']],
  ['Salesforce', 'tool'],
  ['SAP', 'tool', [], ['cs']],
  ['AutoCAD', 'tool'],
  ['Prometheus', 'tool'],
  ['Grafana', 'tool'],
  ['Datadog', 'tool'],
  ['OAuth', 'tool', ['OAuth2', 'OAuth 2.0']],
  ['JWT', 'tool', [], ['cs']],

  // Methodologies & engineering practices
  ['Agile', 'methodology', [], []],
  ['Scrum', 'methodology'],
  ['Kanban', 'methodology'],
  ['DevOps', 'methodology'],
  ['Microservices', 'methodology', ['microservice architecture', 'microservice']],
  ['System Design', 'methodology', ['distributed systems design']],
  ['Distributed Systems', 'methodology'],
  ['Data Structures', 'methodology', ['DSA', 'Data Structures and Algorithms']],
  ['Algorithms', 'methodology'],
  ['Object-Oriented Programming', 'methodology', ['OOP', 'OOPS', 'object oriented programming', 'object-oriented design']],
  ['Test-Driven Development', 'methodology', ['TDD']],
  ['Unit Testing', 'methodology', ['unit tests', 'automated testing', 'test automation']],
  ['Code Review', 'methodology', ['code reviews']],
  ['SDLC', 'methodology', ['software development life cycle', 'software development lifecycle']],
  ['Responsive Design', 'methodology', ['responsive web design', 'mobile-first']],
  ['Accessibility', 'methodology', ['WCAG', 'a11y']],
  ['Performance Optimization', 'methodology', ['performance tuning', 'optimize performance']],
  ['Scalability', 'methodology', ['scalable systems', 'scalable']],
  ['Requirements Gathering', 'methodology', ['requirement analysis', 'requirements analysis']],
  ['UI/UX', 'methodology', ['UX', 'UI design', 'user experience']],
  ['SEO', 'methodology'],
  ['Six Sigma', 'methodology', ['Lean Six Sigma']],
  ['ITIL', 'methodology'],
  ['Project Management', 'methodology'],
  ['Product Management', 'methodology'],
  ['Stakeholder Management', 'methodology', ['stakeholder communication', 'stakeholders']],
  ['Cybersecurity', 'methodology', ['information security', 'security best practices', 'application security']],
  ['Debugging', 'methodology', ['troubleshooting']],
  ['Version Control', 'methodology'],
  ['Documentation', 'methodology', ['technical documentation', 'technical writing']],

  // Certifications
  ['AWS Certified Solutions Architect', 'certification', ['AWS Solutions Architect']],
  ['AWS Certified Cloud Practitioner', 'certification', ['AWS Cloud Practitioner']],
  ['Azure Fundamentals (AZ-900)', 'certification', ['AZ-900', 'Azure Fundamentals']],
  ['Google Data Analytics Certificate', 'certification', ['Google Data Analytics']],
  ['TensorFlow Developer Certificate', 'certification'],
  ['PMP', 'certification', ['Project Management Professional']],
  ['Certified ScrumMaster', 'certification', ['CSM', 'Scrum Master', 'PSM']],
  ['CompTIA Security+', 'certification', ['Security+']],
  ['CCNA', 'certification'],
  ['CFA', 'certification', [], ['cs']],

  // Soft skills
  ['Communication', 'soft', ['communication skills', 'verbal and written communication', 'written communication']],
  ['Collaboration', 'soft', ['teamwork', 'team player', 'collaborate', 'collaborated', 'collaborating', 'cross-functional']],
  ['Leadership', 'soft', ['led a team', 'team lead']],
  ['Problem Solving', 'soft', ['problem-solving', 'solve problems']],
  ['Critical Thinking', 'soft'],
  ['Analytical Skills', 'soft', ['analytical thinking', 'analytical mindset']],
  ['Time Management', 'soft'],
  ['Attention to Detail', 'soft', ['detail-oriented', 'detail oriented']],
  ['Adaptability', 'soft', ['adaptable', 'fast learner', 'quick learner']],
  ['Mentoring', 'soft', ['mentored', 'mentorship']],
  ['Presentation Skills', 'soft', ['presentations', 'presenting']],
  ['Ownership', 'soft', ['take ownership', 'end-to-end ownership']],
];

export interface TaxonomyTerm {
  canonical: string;
  category: KeywordCategory;
  patterns: RegExp[];
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');

function buildPattern(alias: string, flags: Flag[]): RegExp {
  const body = escape(alias).replace(/\\ /g, '[\\s-]+').replace(/ /g, '[\\s-]+');
  const cs = flags.includes('cs');
  if (flags.includes('strict')) {
    // single-letter languages: only in list contexts like "C, C++", "R |", "Go/Python", "(C)"
    return new RegExp(`(?:^|[,|/•;:(]\\s*)${body}(?=\\s*(?:[,|/•;)]|\\.(?:\\s|$)|$|\\s+(?:programming|language)))`, cs ? 'gm' : 'gim');
  }
  // optional plural ("dashboard" → "dashboards", "microservice" → "microservices")
  const plural = /[A-Za-z]$/.test(alias) && alias.length >= 4 && !/s$/i.test(alias) ? 's?' : '';
  // custom word boundaries that respect symbols like C++, C#, .NET, Node.js
  return new RegExp(`(?<![A-Za-z0-9+#])${body}${plural}(?![A-Za-z0-9+#]|\\.[A-Za-z])`, cs ? 'g' : 'gi');
}

export const TAXONOMY: TaxonomyTerm[] = ENTRIES.map(([canonical, category, aliases = [], flags = []]) => {
  const names = [canonical, ...aliases];
  return {
    canonical,
    category,
    patterns: names.map((n) => {
      // Aliases that are long phrases never need case-sensitivity.
      const f = n.includes(' ') && n.length > 6 ? flags.filter((x) => x !== 'cs') : flags;
      return buildPattern(n, f);
    }),
  };
});

const BY_NAME = new Map<string, TaxonomyTerm>();
for (const t of TAXONOMY) BY_NAME.set(t.canonical.toLowerCase(), t);

export function lookupTerm(name: string): TaxonomyTerm | undefined {
  const key = name.trim().toLowerCase();
  const direct = BY_NAME.get(key);
  if (direct) return direct;
  for (const t of TAXONOMY) {
    for (const p of t.patterns) {
      p.lastIndex = 0;
      const m = p.exec(name.trim());
      if (m && m.index === 0 && m[0].trim().length >= name.trim().length - 1) return t;
    }
  }
  return undefined;
}

export interface TermHit {
  term: TaxonomyTerm;
  count: number;
  positions: number[];
}

/** Every alias pattern, longest alias first, so "Power BI" claims its span before "BI". */
const ORDERED_PATTERNS: Array<{ term: TaxonomyTerm; re: RegExp; len: number }> = TAXONOMY.flatMap((term, ti) =>
  term.patterns.map((re, pi) => ({ term, re, len: [ENTRIES[ti][0], ...(ENTRIES[ti][2] ?? [])][pi].length })),
).sort((a, b) => b.len - a.len);

/** Finds all taxonomy terms in a text, counting occurrences. Overlapping shorter matches are suppressed. */
export function findTerms(text: string): Map<string, TermHit> {
  const hits = new Map<string, TermHit>();
  const claimed: Array<[number, number]> = [];
  for (const { term, re } of ORDERED_PATTERNS) {
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text))) {
      if (m[0].length === 0) { re.lastIndex++; continue; }
      const raw = m[0];
      // strict patterns include the leading delimiter; skip to the first letter/symbol of the term
      const offset = Math.max(0, raw.search(/[A-Za-z.#+]/));
      const start = m.index + offset;
      const end = m.index + raw.length;
      if (claimed.some(([s, e]) => start < e && end > s)) continue;
      claimed.push([start, end]);
      const h = hits.get(term.canonical) ?? { term, count: 0, positions: [] };
      h.count++;
      h.positions.push(start);
      hits.set(term.canonical, h);
    }
  }
  return hits;
}

export const HARD_SKILL_CATEGORIES: KeywordCategory[] = ['language', 'framework', 'tool', 'cloud', 'database', 'data', 'methodology'];

/** Maps a taxonomy category onto the resume skills buckets. */
export function skillBucket(category: KeywordCategory): 'technical' | 'tools' | 'softSkills' {
  if (category === 'soft') return 'softSkills';
  if (category === 'tool' || category === 'cloud') return 'tools';
  return 'technical';
}
