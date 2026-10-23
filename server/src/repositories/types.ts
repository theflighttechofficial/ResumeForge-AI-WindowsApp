import type { ProfilePreferences } from '@resumeforge/shared';
import type {
  AnalysisRecord,
  AnalysisReport,
  AnalysisSummary,
  JobIntelligence,
  JobRecord,
  JobStatus,
  ResumeDocument,
  ResumeHistoryEntry,
  ResumeVersionRecord,
  ResumeVersionSummary,
  SuggestionStatus,
} from '@resumeforge/shared';

export interface Profile {
  id: string;
  email: string;
  fullName: string;
  preferences: ProfilePreferences;
  createdAt: string;
}

export interface JobInput {
  company: string;
  role: string;
  description: string;
  url: string;
  location: string;
  status: JobStatus;
  appliedAt?: string | null;
  interviewAt?: string | null;
  offer?: string;
  resumeVersionId?: string | null;
  notes: string;
  intelligence?: JobIntelligence | null;
  atsScore?: number | null;
}

export interface StoredFileInput {
  versionId?: string | null;
  fileName: string;
  mimeType: string;
  buffer: Buffer;
  parseReport: unknown;
}

export type { StorageInfo } from '@resumeforge/shared';
import type { StorageInfo } from '@resumeforge/shared';

/** Data access for the local user. Everything lives in the local SQLite database and AppData folder. */
export interface Repository {
  readonly userId: string;

  getProfile(): Promise<Profile>;
  updateProfile(patch: { fullName?: string; preferences?: Profile['preferences'] }): Promise<Profile>;

  listVersions(): Promise<ResumeVersionSummary[]>;
  getVersion(id: string): Promise<ResumeVersionRecord>;
  createResume(title: string, document: ResumeDocument, source: 'builder' | 'upload'): Promise<ResumeVersionRecord>;
  updateVersion(id: string, patch: { name?: string; document?: ResumeDocument; jobId?: string | null; snapshotReason?: string }): Promise<ResumeVersionRecord>;
  duplicateVersion(id: string, name: string, opts?: { jobId?: string | null; source?: 'duplicate' | 'optimizer' }): Promise<ResumeVersionRecord>;
  deleteVersion(id: string): Promise<void>;
  listHistory(versionId: string): Promise<ResumeHistoryEntry[]>;
  getHistoryEntry(versionId: string, historyId: string): Promise<ResumeHistoryEntry>;
  setVersionScore(id: string, score: number): Promise<void>;

  listJobs(): Promise<JobRecord[]>;
  getJob(id: string): Promise<JobRecord>;
  createJob(input: JobInput): Promise<JobRecord>;
  updateJob(id: string, input: Partial<JobInput>): Promise<JobRecord>;
  deleteJob(id: string): Promise<void>;

  createAnalysis(input: { versionId: string; jobId: string | null; report: AnalysisReport; aiProvider: string | null }): Promise<AnalysisRecord>;
  getAnalysis(id: string): Promise<AnalysisRecord>;
  listAnalyses(opts: { versionId?: string; limit?: number }): Promise<AnalysisSummary[]>;
  updateSuggestionStatuses(analysisId: string, decisions: Array<{ key: string; status: SuggestionStatus }>): Promise<void>;
  countFixedSuggestions(): Promise<number>;

  saveFile(input: StoredFileInput): Promise<string>;
  linkFile(fileId: string, versionId: string): Promise<void>;

  deleteAllData(): Promise<void>;
  exportAllData(): Promise<unknown>;
  storageInfo(): Promise<StorageInfo>;

  /** app settings (JSON values) */
  getSetting<T>(key: string, fallback: T): T;
  setSetting(key: string, value: unknown): void;

  /** local AI result cache + latency metrics */
  getCachedAI(key: string): unknown | undefined;
  putCachedAI(key: string, task: string, model: string, output: unknown): void;
  recordAIMetric(model: string, task: string, ms: number, ok: boolean): void;
  recentAIMetrics(model: string, limit?: number): Array<{ task: string; ms: number; ok: boolean }>;
}
