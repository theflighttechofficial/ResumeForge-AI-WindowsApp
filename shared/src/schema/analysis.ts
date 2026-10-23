import type { SectionKey } from './resume';

export type Severity = 'critical' | 'high' | 'medium' | 'low' | 'info';
export type TruthStatus = 'SUPPORTED' | 'INFERRED' | 'UNSUPPORTED';
export type SuggestionSource = 'rules' | 'ai';
export type SuggestionStatus = 'open' | 'accepted' | 'rejected' | 'edited';

export type SuggestionType =
  | 'keyword'
  | 'bullet'
  | 'impact'
  | 'quantification'
  | 'redundancy'
  | 'structure'
  | 'formatting'
  | 'summary'
  | 'skills'
  | 'length'
  | 'contact'
  | 'relevance';

export type SectionRef = SectionKey | 'personal' | 'document';

/** Points at an exact place in a ResumeDocument so a change can be applied safely. */
export interface SuggestionTarget {
  section: SectionRef;
  itemId?: string;
  field?: string;
  index?: number;
}

/** A concrete, machine-applicable change attached to a suggestion. */
export interface SuggestionPatch {
  op: 'replace_text' | 'set_summary' | 'add_skills' | 'remove_skills';
  target: SuggestionTarget;
  /** replace_text / set_summary: the new text. add/remove_skills: skill names */
  value: string | string[];
  /** expected current value — patches are refused if the resume changed underneath */
  expected?: string;
  bucket?: 'technical' | 'tools' | 'softSkills';
}

/** Every recommendation answers What / Why / How. */
export interface Suggestion {
  id: string;
  type: SuggestionType;
  severity: Severity;
  section: SectionRef;
  target?: SuggestionTarget;
  title: string;
  what: string;
  why: string;
  how: string;
  evidence?: string;
  original?: string;
  suggested?: string;
  truthStatus?: TruthStatus;
  truthReasons?: string[];
  confidence: number;
  source: SuggestionSource;
  status?: SuggestionStatus;
  patch?: SuggestionPatch;
  /** human-readable alternatives (e.g. summary variants) */
  alternatives?: Array<{ label: string; text: string; truthStatus: TruthStatus; truthReasons: string[] }>;
  /** Resume Truth System class of the proposed change */
  claimClass?: ClaimClass;
  /** measured effect of applying this change (or, for a missing keyword, the potential effect) */
  impact?: SuggestionImpact;
  /** ranking used to order recommendations (higher = do first) */
  priority?: number;
}

/**
 * Score change from one recommendation, measured by applying it to a copy of the resume
 * and scoring the copy with the same engine. "potential" = simulated for a missing skill
 * (only counts if you really have it).
 */
export interface SuggestionImpact {
  kind: 'measured' | 'potential';
  ats: number;
  quality: number;
  match: number | null;
  overall: number;
  /** this change alone takes the resume past the ATS Ready gate */
  unlocksReady: boolean;
}

/** Verified one-click fixes in the order that raises the score most, with the score after each. */
export interface FixPlan {
  start: { ats: number; overall: number; quality: number; match: number | null; ready: boolean };
  end: { ats: number; overall: number; quality: number; match: number | null; ready: boolean };
  steps: Array<{ suggestionId: string; title: string; ats: number; overall: number; quality: number; match: number | null; ready: boolean }>;
  /** biggest gains still possible if the user really has these skills */
  potential: Array<{ suggestionId: string; title: string; overall: number; match: number | null }>;
}

/**
 * Resume Truth System classes.
 *  verified           – already stated in the resume (or confirmed by the user)
 *  user-provided      – new facts the user typed in (e.g. answers to smart questions)
 *  derived            – a safe restructuring of existing facts (no new claims)
 *  needs-verification – plausible but connects facts in a new way; user must confirm
 *  unsupported        – introduces claims not backed by the resume; never applied
 */
export type ClaimClass = 'verified' | 'user-provided' | 'derived' | 'needs-verification' | 'unsupported';
export const AUTO_APPLICABLE_CLASSES: readonly ClaimClass[] = ['verified', 'user-provided', 'derived'];

export type ReadinessCategoryKey = 'parsing' | 'keywords' | 'relevance' | 'skills' | 'structure' | 'quality' | 'formatting' | 'completeness';

export interface ScoreComponent {
  key: ReadinessCategoryKey;
  label: string;
  max: number;
  score: number;
  /** false when the component needs a job description that was not provided */
  available: boolean;
  explanation: string;
  details: string[];
}

export interface ScoreSet {
  mode: 'job' | 'baseline';
  /** ATS Readiness score (0–100) — see readiness.ts */
  ats: number;
  atsComponents: ScoreComponent[];
  /** Resume Quality (0–100), independent of ATS parsing and keywords */
  contentQuality: number;
  jobMatch: number | null;
  formatting: number;
  overall: number;
  status: ReadinessStatus;
  ready: boolean;
}

export interface Evidence {
  section: SectionRef;
  label: string;
  snippet: string;
}

export type KeywordCategory =
  | 'language'
  | 'framework'
  | 'tool'
  | 'cloud'
  | 'database'
  | 'methodology'
  | 'certification'
  | 'domain'
  | 'soft'
  | 'data'
  | 'responsibility';

export const KEYWORD_CATEGORY_LABELS: Record<KeywordCategory, string> = {
  language: 'Programming Languages',
  framework: 'Frameworks & Libraries',
  tool: 'Tools',
  cloud: 'Cloud Platforms',
  database: 'Databases',
  methodology: 'Methodologies',
  certification: 'Certifications',
  domain: 'Domain Terms',
  soft: 'Soft Skills',
  data: 'Data & AI',
  responsibility: 'Job Responsibilities',
};

export type Importance = 'critical' | 'important' | 'nice';

export interface JobKeyword {
  term: string;
  category: KeywordCategory;
  importance: Importance;
  frequency: number;
  required: boolean;
  preferred: boolean;
}

/**
 * How strongly the resume evidences a job keyword.
 *  strong    – used in experience / project / volunteering content
 *  implied   – not named, but demonstrated through supporting technology (e.g. scikit-learn ⇒ Machine Learning)
 *  listed    – only in the Skills / Certifications section
 *  mentioned – only in the summary, headline, education or achievements
 *  missing   – not found
 */
export type KeywordStrength = 'strong' | 'implied' | 'listed' | 'mentioned' | 'missing';

export interface KeywordMatch extends JobKeyword {
  matched: boolean;
  strength: KeywordStrength;
  /** supporting technologies that imply this keyword */
  supporting?: string[];
  evidence: Evidence[];
}

export interface JobIntelligence {
  role: string;
  company: string;
  seniority: 'intern' | 'entry' | 'mid' | 'senior' | 'lead' | 'unknown';
  experience: { min: number | null; max: number | null; text: string };
  education: string[];
  requiredSkills: string[];
  preferredSkills: string[];
  responsibilities: string[];
  qualifications: string[];
  tools: string[];
  technologies: string[];
  certifications: string[];
  domain: string[];
  softSkills: string[];
  keywords: JobKeyword[];
  source: SuggestionSource;
}

export interface FormattingCheck {
  id: string;
  label: string;
  status: 'pass' | 'warn' | 'fail' | 'info';
  message: string;
  why?: string;
}

export type BulletIssue =
  | 'weak_phrase'
  | 'no_action_verb'
  | 'no_metric'
  | 'too_short'
  | 'too_long'
  | 'first_person'
  | 'passive_voice'
  | 'no_technology'
  | 'duplicate';

export interface BulletInsight {
  target: SuggestionTarget;
  context: string;
  text: string;
  issues: BulletIssue[];
  weakPhrase?: string;
  leadingVerb?: string;
  hasMetric: boolean;
  metrics: string[];
  technologies: string[];
  wordCount: number;
  score: number;
}

export interface RedundancyReport {
  verbCounts: { verb: string; count: number }[];
  repeatedPhrases: { phrase: string; count: number }[];
  duplicateBullets: { a: string; b: string; similarity: number }[];
  repeatedSkills: string[];
}

export interface LengthReport {
  words: number;
  estimatedPages: number;
  yearsExperience: number;
  experienceLevel: 'student' | 'entry' | 'mid' | 'senior';
  recommendation: string;
  removable: string[];
  status: 'good' | 'warn';
}

export interface SectionStatus {
  key: SectionKey | 'contact';
  label: string;
  present: boolean;
  required: boolean;
  note?: string;
}

export interface ResponsibilityMatch {
  text: string;
  score: number;
  bestEvidence?: Evidence;
}

export interface JobMatchReport {
  overall: number;
  skills: number;
  experience: number;
  keywords: number;
  education: number;
  strong: KeywordMatch[];
  missing: KeywordMatch[];
  gaps: { critical: KeywordMatch[]; important: KeywordMatch[]; nice: KeywordMatch[] };
  responsibilities: ResponsibilityMatch[];
  yearsRequired: number | null;
  yearsFound: number;
  components: { years: number; responsibilities: number; title: number };
}

export interface SummaryInsight {
  present: boolean;
  words: number;
  issues: string[];
}

// ---------------------------------------------------------------------------
// ATS Readiness
// ---------------------------------------------------------------------------

export type ReadinessStatus =
  | 'excellent'
  | 'ready'
  | 'needs_improvement'
  | 'significant'
  | 'not_ready'
  | 'action_required'
  | 'baseline';

export interface CriticalCheck {
  id: 'text' | 'sections' | 'contact' | 'images' | 'reading-order' | 'critical-keywords' | 'claims' | 'pdf-text' | 'parser';
  label: string;
  passed: boolean;
  detail: string;
  fix: string;
}

export type FixMode = 'auto' | 'user-input' | 'manual';

export interface ReadinessBlocker {
  id: string;
  kind: 'critical' | 'keyword' | 'evidence' | 'formatting' | 'content' | 'structure' | 'relevance' | 'skills';
  title: string;
  detail: string;
  /** estimated readiness points recoverable by fixing this */
  points: number;
  fix: FixMode;
  term?: string;
}

/** Result of re-reading the exported PDF (computed server-side). */
export interface ExportValidationResult {
  passed: boolean;
  pages: number;
  checks: Array<{ id: string; label: string; ok: boolean; detail: string }>;
}

export interface StuffingReport {
  flagged: boolean;
  details: string[];
}

export interface ReadinessReport {
  score: number;
  threshold: number;
  status: ReadinessStatus;
  statusLabel: string;
  ready: boolean;
  headline: string;
  disclaimer: string;
  categories: ScoreComponent[];
  criticalChecks: CriticalCheck[];
  blockers: ReadinessBlocker[];
  jobContext: { company: string; role: string; basis: string } | null;
  studentMode: boolean;
  exportVerified: boolean;
  stuffing: StuffingReport;
  generalRecommendations: string[];
  headlineScores: { readiness: number; jobMatch: number | null; quality: number };
}

export interface AnalysisReport {
  engineVersion: string;
  createdAt: string;
  scores: ScoreSet;
  structure: SectionStatus[];
  formatting: FormattingCheck[];
  bullets: BulletInsight[];
  redundancy: RedundancyReport;
  length: LengthReport;
  summary: SummaryInsight;
  keywords: KeywordMatch[];
  match: JobMatchReport | null;
  job: JobIntelligence | null;
  suggestions: Suggestion[];
  /** server-side: verified fixes ordered by measured gain */
  fixPlan?: FixPlan;
  readiness: ReadinessReport;
}

/** Layout signals detected from an uploaded file (PDF/DOCX/TXT). */
export interface FormattingSignals {
  source: 'builder' | 'pdf' | 'docx' | 'txt';
  pages?: number;
  textLength?: number;
  multiColumn?: boolean;
  tables?: number;
  textBoxes?: number;
  images?: number;
  iconGlyphs?: number;
  headerFooterText?: boolean;
  contactInHeader?: boolean;
  fonts?: string[];
  unusualFonts?: string[];
  unusualCharacters?: number;
  nonStandardHeadings?: string[];
  standardHeadings?: string[];
  likelyScanned?: boolean;
}
