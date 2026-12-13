import { CLOUD_PROVIDER_IDS, type CloudProviderId } from './providers';
import { z } from 'zod';
import { ResumeDocumentSchema, type ResumeDocument } from './schema/resume';
import type {
  AnalysisReport,
  ClaimClass,
  ExportValidationResult,
  FormattingSignals,
  Importance,
  JobIntelligence,
  ReadinessBlocker,
  ReadinessCategoryKey,
  ReadinessReport,
  Suggestion,
  SuggestionPatch,
  SuggestionStatus,
  SuggestionImpact,
  SuggestionTarget,
  TruthStatus,
} from './schema/analysis';
import type { ProjectInsight, SmartQuestion } from './engine/projects';

/** DTOs + request validation shared by API server and client. */

export const JOB_STATUSES = ['saved', 'applied', 'online_assessment', 'interview', 'offer', 'rejected'] as const;
export const JOB_STATUS_LABELS: Record<(typeof JOB_STATUSES)[number], string> = { saved: 'Saved', applied: 'Applied', online_assessment: 'Online Assessment', interview: 'Interview', offer: 'Offer', rejected: 'Rejected' };
export type JobStatus = (typeof JOB_STATUSES)[number];

export interface ResumeVersionRecord {
  id: string;
  resumeId: string;
  name: string;
  isMaster: boolean;
  parentVersionId: string | null;
  jobId: string | null;
  source: 'builder' | 'upload' | 'optimizer' | 'duplicate';
  document: ResumeDocument;
  latestScore: number | null;
  lastAnalyzedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export type ResumeVersionSummary = Omit<ResumeVersionRecord, 'document'> & { resumeTitle: string; template: string };

export interface ResumeHistoryEntry {
  id: string;
  versionId: string;
  reason: string;
  createdAt: string;
  snapshot?: ResumeDocument;
}

export interface JobRecord {
  id: string;
  company: string;
  role: string;
  description: string;
  url: string;
  location: string;
  status: JobStatus;
  appliedAt: string | null;
  /** interview date/time or round notes, free text */
  interviewAt: string | null;
  /** offer details (free text) */
  offer: string;
  resumeVersionId: string | null;
  atsScore: number | null;
  notes: string;
  intelligence: JobIntelligence | null;
  createdAt: string;
  updatedAt: string;
}

export interface AnalysisRecord {
  id: string;
  versionId: string;
  jobId: string | null;
  atsScore: number;
  contentScore: number;
  matchScore: number | null;
  formattingScore: number;
  overallScore: number;
  report: AnalysisReport;
  aiProvider: string | null;
  createdAt: string;
}

export interface AnalysisSummary {
  id: string;
  versionId: string;
  versionName: string;
  jobId: string | null;
  jobLabel: string | null;
  atsScore: number;
  overallScore: number;
  matchScore: number | null;
  /** passed the ATS Ready gate (score >= 80 and every critical check) */
  ready: boolean;
  createdAt: string;
}

export interface ParsedUpload {
  fileName: string;
  fileType: 'pdf' | 'docx' | 'txt';
  document: ResumeDocument;
  signals: FormattingSignals;
  text: string;
  sections: Array<{ key: string; label: string; found: boolean; count?: number }>;
  warnings: string[];
  aiUsed: boolean;
  /** who made the structure: the rules alone, or the rules with AI classification */
  parsedBy: 'rules' | 'local-ai' | 'cloud';
  /** the online AI provider that classified parts of the file (Online mode) */
  cloudProvider: string | null;
  /** how confident the parser is that nothing was jumbled (0–100) and why */
  quality: { score: number; issues: string[] };
  /** AI classifications that were rejected because the result failed the fidelity guard */
  droppedByVerification: string[];
  /** fidelity guard: every source word must be placed in the result and no word may be new */
  fidelity: ImportFidelity | null;
  /** fields the parser placed with low confidence (below 0.8), for the editor to highlight */
  lowConfidence: LowConfidenceField[];
  storedFileId: string | null;
}

export interface ImportFidelity {
  sourceTokens: number;
  placedTokens: number;
  /** placed / source, 0-1 */
  coverage: number;
  /** source lines holding words that are missing from the result ("Unplaced text") */
  unplacedLines: string[];
  /** words in the result that the file never had */
  newWords: string[];
}

export interface LowConfidenceField {
  /** "<section>:<entry id>:<field>", e.g. "experience:exp_1:location"; "personal::name" for the header */
  path: string;
  value: string;
  confidence: number;
  reason: string;
}

export interface OptimizationPlan {
  analysisId: string | null;
  versionId: string;
  jobId: string | null;
  aiUsed: boolean;
  aiProvider: string | null;
  notice?: string;
  opportunities: Suggestion[];
  counts: { total: number; autoApplicable: number; needsReview: number; blocked: number; byType: Record<string, number> };
}

/** Local AI preferences (Settings → AI). Models run through Ollama on this computer only. */
export interface AISettings {
  primaryModel: string;
  fallbackModel: string;
  /** 0 = deterministic, 1 = creative. Low values suit resume editing. */
  temperature: number;
  responseLength: 'concise' | 'standard' | 'detailed';
  /** allow the primary model without a suitable GPU (slower) */
  allowPrimaryOnCpu: boolean;
  /** always use the lightweight model */
  lightweightMode: boolean;
  /** start Ollama automatically when the app needs it */
  autoStartOllama: boolean;
  /** local = Ollama on this computer (default); cloud = Online mode with the user's own API key */
  provider: 'local' | 'cloud';
  /** which connected provider Online mode uses */
  cloudProvider: CloudProviderId | null;
  /** model for Online mode ('' = the provider's recommended model) */
  cloudModel: string;
  /** "Use AI to help import": the AI may only classify ambiguous parts of an upload (labels and indices, never text). Off by default. */
  importAssist: boolean;
  /** the user accepted that text is sent to the online provider in Online mode */
  onlineConsent: boolean;
}

export const DEFAULT_AI_SETTINGS: AISettings = {
  primaryModel: 'qwen3:4b',
  fallbackModel: 'qwen2.5:1.5b',
  temperature: 0.2,
  responseLength: 'standard',
  allowPrimaryOnCpu: false,
  lightweightMode: false,
  autoStartOllama: true,
  provider: 'local',
  cloudProvider: null,
  cloudModel: '',
  importAssist: false,
  onlineConsent: false,
};

export const AISettingsSchema = z.object({
  primaryModel: z.string().trim().min(1).max(80).regex(/^[a-zA-Z0-9._:\/-]+$/, 'Use an Ollama model name such as qwen3:4b').optional(),
  fallbackModel: z.string().trim().min(1).max(80).regex(/^[a-zA-Z0-9._:\/-]+$/, 'Use an Ollama model name such as qwen2.5:1.5b').optional(),
  temperature: z.number().min(0).max(1).optional(),
  responseLength: z.enum(['concise', 'standard', 'detailed']).optional(),
  allowPrimaryOnCpu: z.boolean().optional(),
  lightweightMode: z.boolean().optional(),
  autoStartOllama: z.boolean().optional(),
  /** local = Ollama on this computer; cloud = an online provider with the user's own API key (opt-in) */
  provider: z.enum(['local', 'cloud']).optional(),
  cloudProvider: z.enum(CLOUD_PROVIDER_IDS).nullable().optional(),
  cloudModel: z.string().trim().max(160).regex(/^[a-zA-Z0-9._:\/@+-]*$/, 'Use a model name such as gpt-6-luna or claude-haiku-5-5').optional(),
  /** "Use AI to help import" (classification only, checked by the fidelity guard) */
  importAssist: z.boolean().optional(),
  /** the user accepted that resume/job text is sent to the online provider in Online mode */
  onlineConsent: z.boolean().optional(),
});

/** Paste any provider's API key: the app detects which provider it belongs to and verifies it. */
export const ApiKeyRequest = z.object({
  apiKey: z.string().trim().min(10, 'That key is too short.').max(400).regex(/^[\x21-\x7e]+$/, 'API keys contain no spaces or special characters.'),
  /** only for an OpenAI-compatible server of your own (https, or http on this computer) */
  baseUrl: z.string().trim().url('Enter a full URL such as https://my-server.example.com/v1').max(300).optional(),
  /** skip detection and use this provider */
  provider: z.enum(CLOUD_PROVIDER_IDS).optional(),
});

/** A verified API key stored for this account (the key itself never leaves the core). */
export interface CloudConnection {
  provider: CloudProviderId;
  label: string;
  /** last 4 characters, e.g. "…a1B2" */
  keyHint: string;
  keySource: 'settings' | 'environment';
  baseUrl: string | null;
  /** chat models this key can use (from the provider's model list) */
  models: string[];
  /** recommended model for resume work */
  defaultModel: string;
  verifiedAt: string | null;
  /** e.g. "Valid key, but the account has no credit left" */
  note: string | null;
  /** can read PDFs directly */
  pdf: boolean;
}

export type VerifyKeyResult =
  | { ok: true; connection: CloudConnection; detectedBy: 'prefix' | 'probe' | 'chosen'; ai: LocalAIStatus }
  | { ok: false; error: string; tried: string[] };

export interface PullState {
  model: string;
  status: 'downloading' | 'verifying' | 'done' | 'error' | 'cancelled';
  message: string;
  completed: number;
  total: number;
  percent: number;
  error: string | null;
  startedAt: string;
}

export interface LocalAIStatus {
  /**
   * ready        primary model active
   * lightweight  fallback model active (reason in active.reason)
   * not_running  Ollama installed but not answering
   * not_installed Ollama not found on this computer
   * no_model     Ollama running, no ResumeForge model downloaded
   * online       Online mode with the user's own API key
   * online_not_configured  Online mode selected but no API key yet
   * online_error the last online request failed (bad key, quota, no internet)
   */
  state: 'ready' | 'lightweight' | 'not_running' | 'not_installed' | 'no_model' | 'online' | 'online_not_configured' | 'online_error';
  provider: 'local' | 'cloud';
  online: {
    /** Online mode can be used in this edition */
    available: boolean;
    configured: boolean;
    /** active online provider */
    provider: CloudProviderId | null;
    providerLabel: string | null;
    /** last 4 characters of the active key, e.g. "…a1B2" */
    keyHint: string | null;
    /** where the key comes from */
    keySource: 'settings' | 'environment' | null;
    /** the model requests use */
    model: string;
    lastError: string | null;
    /** keys are encrypted with the operating system's credential protection */
    encryption: 'os' | 'file' | 'environment' | null;
    /** the active provider can re-read PDFs */
    pdfCapable: boolean;
    /** every key saved in this account */
    connections: CloudConnection[];
  };
  /** false in the web edition (no Ollama on the server) */
  localAvailable: boolean;
  ollama: { installed: boolean; running: boolean; version: string | null; url: string };
  models: Array<{ role: 'primary' | 'fallback'; name: string; label: string; installed: boolean; sizeMb: number | null }>;
  active: { model: string; label: string; tier: 'primary' | 'lightweight'; reason: string; acceleration: 'gpu' | 'cpu' | 'unknown' } | null;
  hardware: { cpu: string; cores: number; threads: number; ramMb: number; freeRamMb: number; gpu: string | null; vramMb: number | null; integratedOnly: boolean; os: string };
  /** e.g. "Switched to Lightweight AI mode because…" */
  notice: string | null;
  /** median latency of recent successful requests for the active model */
  latencyMs: number | null;
  settings: AISettings;
  pull: PullState | null;
  checkedAt: string | null;
}

export interface AppConfig {
  ai: LocalAIStatus;
  limits: { maxUploadMb: number };
  version: string;
  /** where everything is stored on this computer */
  dataDir: string;
  shell: 'desktop' | 'dev' | 'test' | 'web';
  edition: 'desktop' | 'web';
  /** local accounts (desktop): who is signed in */
  accounts: { enabled: boolean; current: AccountSummary | null };
}

// ---------------------------------------------------------------------------
// Local accounts (desktop edition)
// ---------------------------------------------------------------------------

export interface AccountSummary {
  id: string;
  name: string;
  /** avatar colour index (0–7) */
  avatar: number;
  initials: string;
  createdAt: string;
  lastSignInAt: string | null;
}

export interface AccountsOverview {
  enabled: boolean;
  accounts: AccountSummary[];
  current: AccountSummary | null;
  /** data from before accounts existed: it moves into the first account created */
  legacyData: boolean;
}

export const CreateAccountRequest = z.object({
  name: z.string().trim().min(1, 'Enter your name.').max(40),
  password: z.string().min(8, 'Use at least 8 characters.').max(200),
});
export const SignInRequest = z.object({ password: z.string().min(1, 'Enter your password.').max(200) });
export const RecoverAccountRequest = z.object({ recoveryCode: z.string().trim().min(10).max(60), newPassword: z.string().min(8, 'Use at least 8 characters.').max(200) });
export const ChangePasswordRequest = z.object({ currentPassword: z.string().min(1).max(200), newPassword: z.string().min(8, 'Use at least 8 characters.').max(200) });
export const UpdateAccountRequest = z.object({ name: z.string().trim().min(1).max(40).optional(), avatar: z.number().int().min(0).max(7).optional() });
export const DeleteAccountRequest = z.object({ password: z.string().min(1).max(200), confirm: z.literal('DELETE') });

export interface SignInResult {
  account: AccountSummary;
  /** send as X-RF-Account on every request */
  session: string;
  /** shown once: lets the user reset a forgotten password */
  recoveryCode?: string;
  importedExistingData?: boolean;
}

/** Human label for an Ollama model tag: "qwen3:4b" → "Qwen3 4B". */
export function modelLabel(tag: string): string {
  const [name, size = ''] = tag.split(':');
  const pretty = name.replace(/^qwen/i, 'Qwen').replace(/^llama/i, 'Llama').replace(/^gemma/i, 'Gemma').replace(/^phi/i, 'Phi').replace(/^mistral/i, 'Mistral');
  const sz = size.split('-')[0].replace(/b$/i, 'B');
  return sz && sz !== 'latest' ? `${pretty} ${sz}` : pretty;
}

export interface AnalyticsOverview {
  /** resume versions whose latest check passed the ATS Ready gate */
  atsReadyResumes: number;
  /** average ATS Readiness of each version's latest check */
  averageReadiness: number | null;
  /** jobs moved past "Saved" in the application tracker */
  applications: number;
  /** most frequent skill gap across analysed jobs (null when no jobs analysed) */
  topSkillGap: { skill: string; jobs: number; total: number } | null;
  averageAts: number | null;
  averageMatch: number | null;
  jobsAnalyzed: number;
  analysesRun: number;
  suggestionsFixed: number;
  resumes: number;
  scoreHistory: Array<{ date: string; ats: number; overall: number; versionName: string }>;
  statusCounts: Record<string, number>;
}

export interface BulletImprovement {
  original: string;
  suggestions: Array<{ text: string; truthStatus: TruthStatus; truthReasons: string[]; rationale: string }>;
  analysis: { issues: string[]; hasMetric: boolean; weakPhrase?: string };
  needsMetric: boolean;
  aiUsed: boolean;
  /** local model that produced the suggestions */
  aiModel?: string | null;
  /** shown when the local AI was unavailable or switched models */
  notice?: string | null;
}

export interface SummaryVariants {
  current: string;
  variants: Array<{ label: 'Conservative' | 'Technical' | 'Job-targeted'; text: string; truthStatus: TruthStatus; truthReasons: string[] }>;
  aiUsed: boolean;
  aiModel?: string | null;
  notice?: string | null;
}

// ---------------------------------------------------------------------------
// Toolkit: cover letter, section rewrite, writing check, interview prep, reminders
// ---------------------------------------------------------------------------

export interface CoverLetterResult {
  greeting: string;
  paragraphs: string[];
  signoff: string;
  truthStatus: TruthStatus;
  truthReasons: string[];
  aiUsed: boolean;
  aiModel?: string | null;
  notice?: string | null;
}

export interface SectionRewriteResult {
  itemId: string;
  label: string;
  changes: Array<{ index: number; original: string; suggested: string; rationale: string; changed: boolean; truthStatus: TruthStatus; truthReasons: string[] }>;
  aiUsed: boolean;
  aiModel?: string | null;
  notice?: string | null;
}

export interface WritingIssue {
  id: string;
  kind: 'too_long' | 'too_short' | 'weak_opening' | 'no_action_verb' | 'tense' | 'passive' | 'first_person' | 'duplicate' | 'repeated_verb' | 'few_metrics' | 'summary_length';
  severity: 'fail' | 'warn' | 'info';
  message: string;
  /** the bullet it is about (absent for resume-wide issues) */
  itemId?: string;
  label?: string;
  index?: number;
  text?: string;
  /** safe rule-based rewrite, when one exists */
  fix?: string;
}

export interface WritingCheckResult {
  score: number;
  bulletCount: number;
  issues: WritingIssue[];
}

export interface InterviewQuestion {
  id: string;
  category: 'Opening' | 'Experience' | 'Behavioural' | 'Projects' | 'Skills' | 'Gaps' | 'Closing';
  question: string;
  why: string;
  talkingPoints: string[];
}

export interface InterviewPrepResult {
  role: string;
  questions: InterviewQuestion[];
}

export interface ApplicationReminder {
  jobId: string;
  company: string;
  role: string;
  kind: 'follow_up' | 'interview' | 'stale' | 'tailor';
  message: string;
  dueAt: string | null;
}

export const CoverLetterRequest = z.object({
  versionId: z.string().min(1).max(64),
  jobId: z.string().max(64).optional(),
  tone: z.enum(['professional', 'warm', 'concise']).default('professional'),
  hiringManager: z.string().trim().max(80).optional(),
});
export const ToolkitVersionRequest = z.object({ versionId: z.string().min(1).max(64), jobId: z.string().max(64).optional() });
export const SectionRewriteRequest = z.object({ versionId: z.string().min(1).max(64), itemId: z.string().min(1).max(64), jobId: z.string().max(64).optional() });
export const ApplySectionRewriteRequest = z.object({
  versionId: z.string().min(1).max(64),
  itemId: z.string().min(1).max(64),
  accepted: z.array(z.object({ index: z.number().int().min(0).max(100), expected: z.string().max(1000), value: z.string().trim().min(1).max(1000) })).min(1).max(50),
});

// ---------------------------------------------------------------------------
// Request schemas
// ---------------------------------------------------------------------------

export const CreateResumeRequest = z.object({
  title: z.string().trim().min(1).max(120),
  document: ResumeDocumentSchema.optional(),
  source: z.enum(['builder', 'upload']).default('builder'),
});

export const UpdateResumeRequest = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  document: ResumeDocumentSchema.optional(),
  jobId: z.string().uuid().nullable().optional(),
  snapshotReason: z.string().max(120).optional(),
});

export const DuplicateResumeRequest = z.object({
  name: z.string().trim().min(1).max(120),
  jobId: z.string().uuid().nullable().optional(),
});

export const AnalyzeResumeRequest = z.object({
  versionId: z.string().min(1).max(64).optional(),
  document: ResumeDocumentSchema.optional(),
  jobId: z.string().min(1).max(64).optional(),
  jobDescription: z.string().max(30000).optional(),
  persist: z.boolean().default(true),
}).refine((v) => v.versionId || v.document, { message: 'Provide versionId or document' });

export const AnalyzeJobRequest = z.object({
  description: z.string().trim().min(40, 'Paste the full job description (at least a few lines).').max(30000),
  company: z.string().max(160).optional(),
  role: z.string().max(160).optional(),
  useAI: z.boolean().default(true),
});

export const MatchRequest = z.object({
  versionId: z.string().min(1).max(64),
  jobId: z.string().min(1).max(64).optional(),
  description: z.string().max(30000).optional(),
}).refine((v) => v.jobId || (v.description && v.description.trim().length >= 40), { message: 'Provide a saved job or a job description' });

export const OptimizeRequest = z.object({
  versionId: z.string().min(1).max(64),
  jobId: z.string().min(1).max(64).optional(),
  useAI: z.boolean().default(true),
});

export const ApplyOptimizationRequest = z.object({
  versionId: z.string().min(1).max(64),
  analysisId: z.string().max(64).nullable().optional(),
  decisions: z.array(z.object({
    suggestionId: z.string().max(64),
    action: z.enum(['accept', 'reject', 'edit']),
    editedText: z.string().max(2000).optional(),
  })).max(200),
  suggestions: z.array(z.any()).max(200),
  saveAs: z.object({ name: z.string().trim().min(1).max(120) }).optional(),
});

export const ImproveBulletRequest = z.object({
  bullet: z.string().trim().min(3).max(600),
  versionId: z.string().min(1).max(64),
  itemId: z.string().max(64).optional(),
  jobId: z.string().max(64).optional(),
});

export const GenerateSummaryRequest = z.object({
  versionId: z.string().min(1).max(64),
  jobId: z.string().max(64).optional(),
});

export const JobUpsertRequest = z.object({
  company: z.string().trim().max(160).default(''),
  role: z.string().trim().max(160).default(''),
  description: z.string().max(30000).default(''),
  url: z.string().max(500).default(''),
  location: z.string().max(160).default(''),
  status: z.enum(JOB_STATUSES).default('saved'),
  appliedAt: z.string().max(40).nullable().optional(),
  interviewAt: z.string().max(80).nullable().optional(),
  offer: z.string().max(1000).default(''),
  resumeVersionId: z.string().max(64).nullable().optional(),
  notes: z.string().max(5000).default(''),
});

export const ProfileUpdateRequest = z.object({
  fullName: z.string().trim().max(120).optional(),
  preferences: z.object({
    defaultTemplate: z.string().max(20).optional(),
    paper: z.enum(['A4', 'LETTER']).optional(),
    studentMode: z.enum(['auto', 'on', 'off']).optional(),
    margins: z.enum(['narrow', 'normal', 'wide']).optional(),
    font: z.enum(['template', 'sans', 'serif']).optional(),
    /** first-run setup finished (or skipped) */
    setupComplete: z.boolean().optional(),
    /** lock the app (sign out) after this many idle minutes; 0 = never */
    autoLockMinutes: z.number().int().min(0).max(240).optional(),
  }).optional(),
});
export type ProfilePreferences = NonNullable<z.infer<typeof ProfileUpdateRequest>['preferences']>;

// ---------------------------------------------------------------------------
// ATS Readiness
// ---------------------------------------------------------------------------

export const STUDENT_MODES = ['auto', 'on', 'off'] as const;
export type StudentModePreference = (typeof STUDENT_MODES)[number];

/** Optional company profile + job description the readiness check runs against. */
const JobTargetFields = {
  jobId: z.string().min(1).max(64).optional(),
  company: z.string().trim().max(160).optional(),
  role: z.string().trim().max(160).optional(),
  location: z.string().trim().max(160).optional(),
  url: z.string().trim().max(500).optional(),
  description: z.string().max(30000).optional(),
  /** save a pasted job description to the job workspace (default true) */
  saveJob: z.boolean().default(true),
  studentMode: z.enum(STUDENT_MODES).optional(),
};
const needsJob = (v: { jobId?: string; description?: string }) => Boolean(v.jobId || (v.description && v.description.trim().length >= 40));
const needsJobMessage = { message: 'ATS Readiness is measured against a specific job: choose a saved job or paste the job description.' };

export const ReadinessRequest = z.object({ versionId: z.string().min(1).max(64), ...JobTargetFields }).refine(needsJob, needsJobMessage);

export const AutoOptimizeRequest = z.object({
  versionId: z.string().min(1).max(64),
  ...JobTargetFields,
  useAI: z.boolean().default(true),
  maxPasses: z.number().int().min(1).max(3).default(3),
  /** preview = propose verified changes without saving; the user approves them with /readiness/apply */
  preview: z.boolean().default(true),
}).refine(needsJob, needsJobMessage);

const PatchBody = z.object({
  op: z.enum(['replace_text', 'set_summary', 'add_skills', 'remove_skills']),
  target: z.object({ section: z.string().max(40), itemId: z.string().max(64).optional(), field: z.string().max(40).optional(), index: z.number().int().min(0).max(200).optional() }),
  value: z.union([z.string().max(2000), z.array(z.string().max(80)).max(50)]),
  expected: z.string().max(2000).optional(),
  bucket: z.enum(['technical', 'tools', 'softSkills']).optional(),
});

/** The changes the user approved from an optimization preview. */
export const ApplyChangesRequest = z.object({
  versionId: z.string().min(1).max(64),
  jobId: z.string().min(1).max(64),
  studentMode: z.enum(STUDENT_MODES).optional(),
  before: z.object({ readiness: z.number(), jobMatch: z.number().nullable(), quality: z.number() }).optional(),
  changes: z.array(z.object({
    id: z.string().max(80),
    pass: z.number().int().min(1).max(3).default(1),
    title: z.string().max(300).default(''),
    claimClass: z.enum(['verified', 'user-provided', 'derived', 'needs-verification', 'unsupported']),
    source: z.enum(['rules', 'ai']).default('rules'),
    patch: PatchBody,
  })).min(1).max(80),
});

export const WithFactsRequest = z.object({
  versionId: z.string().min(1).max(64),
  target: z.object({
    section: z.enum(['experience', 'internships', 'research', 'leadership', 'projects', 'hackathons', 'openSource', 'volunteering']),
    itemId: z.string().min(1).max(64),
    field: z.literal('bullets').default('bullets'),
    index: z.number().int().min(0).max(200),
  }),
  original: z.string().trim().min(3).max(600),
  facts: z.object({
    datasetSize: z.string().max(80).optional(),
    accuracy: z.string().max(80).optional(),
    f1: z.string().max(80).optional(),
    processingTime: z.string().max(80).optional(),
    users: z.string().max(80).optional(),
    timeSaved: z.string().max(80).optional(),
    performance: z.string().max(80).optional(),
    other: z.string().max(80).optional(),
  }),
  apply: z.boolean().default(false),
  jobId: z.string().max(64).optional(),
});

export interface ReadinessResult {
  analysis: AnalysisRecord | null;
  report: AnalysisReport;
  readiness: ReadinessReport;
  exportValidation: ExportValidationResult;
  jobId: string | null;
  projects: ProjectInsight[];
  questions: SmartQuestion[];
}

export interface CategoryDelta {
  key: ReadinessCategoryKey;
  label: string;
  max: number;
  before: number;
  after: number;
  delta: number;
}

export interface OptimizationChange {
  id: string;
  pass: number;
  title: string;
  context: string;
  before: string;
  after: string;
  claimClass: ClaimClass;
  source: 'rules' | 'ai';
  /** the machine-applicable change (sent back when the user approves it) */
  patch?: SuggestionPatch;
}

export interface OptimizationPass {
  pass: number;
  scoreBefore: number;
  scoreAfter: number;
  applied: number;
  rejected: number;
  reverted: boolean;
  note: string;
}

export interface AutoOptimizeResult {
  /** the version that now holds the optimized resume (a tailored copy when the source is the master) */
  version: ResumeVersionRecord;
  sourceVersionId: string;
  createdTailored: boolean;
  jobId: string | null;
  analysisId: string | null;
  aiUsed: boolean;
  notice?: string;
  stoppedBecause: 'ready' | 'no-safe-changes' | 'max-passes' | 'no-improvement' | 'applied';
  /** true = nothing saved yet; the user reviews `changes` and approves them */
  preview: boolean;
  /** changes that could not be applied when approving (stale or no longer verifiable) */
  skipped?: Array<{ id: string; reason: string }>;
  before: { readiness: number; jobMatch: number | null; quality: number; status: ReadinessReport['status']; statusLabel: string };
  after: { readiness: number; jobMatch: number | null; quality: number; status: ReadinessReport['status']; statusLabel: string };
  deltas: CategoryDelta[];
  passes: OptimizationPass[];
  changes: OptimizationChange[];
  readiness: ReadinessReport;
  report: AnalysisReport;
  exportValidation: ExportValidationResult;
  remaining: ReadinessBlocker[];
  questions: SmartQuestion[];
  projects: ProjectInsight[];
}

export interface WithFactsResult {
  original: string;
  text: string;
  added: string;
  truthStatus: TruthStatus;
  truthReasons: string[];
  claimClass: ClaimClass;
  applied: boolean;
  version?: ResumeVersionRecord;
  target: SuggestionTarget;
}

export type SuggestionDecision = z.infer<typeof ApplyOptimizationRequest>['decisions'][number];
export type { SuggestionStatus };

// ---------------------------------------------------------------------------
// Local-AI semantic evidence & review (display only — never changes a score)
// ---------------------------------------------------------------------------

export const EvidenceRequest = z.object({
  versionId: z.string().min(1).max(64),
  jobId: z.string().min(1).max(64),
});

export interface EvidenceItem {
  term: string;
  importance: Importance;
  /** deterministic engine result (what the score uses) */
  deterministic: { matched: boolean; strength: string };
  /** local AI judgement of how well the resume demonstrates it */
  semantic: 'strong' | 'supporting' | 'none';
  note: string;
  /** where the evidence appears in the resume */
  evidence: Array<{ label: string; text: string }>;
}

export interface EvidenceResult {
  items: EvidenceItem[];
  aiModel: string;
  notice?: string | null;
  disclaimer: string;
}

export const ReviewRequest = z.object({
  versionId: z.string().min(1).max(64),
  jobId: z.string().min(1).max(64).optional(),
});

/** One concrete, verified edit from the AI review, tied to a line of the resume. */
export interface ReviewAction {
  id: string;
  /** e.g. "Experience · Data Analyst Intern, Orbit Retail" */
  where: string;
  problem: string;
  change: string;
  original?: string;
  /** improved line (only when it passed TruthGuard) */
  rewrite?: string;
  truthStatus?: TruthStatus;
  truthReasons?: string[];
  claimClass?: ClaimClass;
  /** applying it: send to /readiness/apply like any approved change */
  patch?: SuggestionPatch;
  /** measured by applying the rewrite to a copy and re-scoring */
  impact?: SuggestionImpact;
}

export interface ReviewResult {
  strengths: string[];
  weaknesses: string[];
  /** concrete line edits, biggest measured gain first */
  actions: ReviewAction[];
  suggestions: string[];
  missingKeywords: string[];
  questionsForUser: string[];
  aiModel: string;
  notice?: string | null;
  /** suggestions removed because they introduced facts not in the resume */
  filtered: number;
  disclaimer: string;
}

export interface PrivacyInfo {
  /** where AI requests are processed */
  ai: 'local' | 'cloud';
  /** company that receives AI requests in Online mode, e.g. "OpenAI" */
  cloudVendor: string | null;
  cloudProvider: string | null;
  /** Online mode (the user's own API key) — off unless the user turns it on */
  cloudLLM: 'disabled' | 'enabled';
  uploads: 'local';
  storageLocation: 'local' | 'server';
  internetRequired: boolean;
  telemetry: 'off';
  edition: 'desktop' | 'web';
  storage: StorageInfo;
}

export interface StorageInfo {
  dataDir: string;
  databaseBytes: number;
  resumes: number;
  versions: number;
  jobs: number;
  applications: number;
  analyses: number;
  storedFiles: number;
  exportFiles: number;
}
