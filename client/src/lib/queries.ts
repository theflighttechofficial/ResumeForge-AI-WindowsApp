import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  AnalysisRecord,
  AnalysisReport,
  AnalysisSummary,
  AnalyticsOverview,
  JobIntelligence,
  JobRecord,
  ResumeDocument,
  ResumeHistoryEntry,
  ResumeVersionRecord,
  ResumeVersionSummary,
} from '@resumeforge/shared';
import { api } from './api';

export const qk = {
  resumes: ['resumes'] as const,
  resume: (id: string) => ['resume', id] as const,
  history: (id: string) => ['history', id] as const,
  jobs: ['jobs'] as const,
  analyses: (versionId?: string) => ['analyses', versionId ?? 'all'] as const,
  analytics: ['analytics'] as const,
  profile: ['profile'] as const,
};

export const useResumes = () => useQuery({ queryKey: qk.resumes, queryFn: () => api<{ resumes: ResumeVersionSummary[] }>('/resumes').then((r) => r.resumes) });
export const useResume = (id: string | undefined) =>
  useQuery({ queryKey: qk.resume(id ?? ''), queryFn: () => api<{ resume: ResumeVersionRecord }>(`/resumes/${id}`).then((r) => r.resume), enabled: Boolean(id) });
export const useHistory = (id: string | undefined, enabled = true) =>
  useQuery({ queryKey: qk.history(id ?? ''), queryFn: () => api<{ history: ResumeHistoryEntry[] }>(`/resumes/${id}/history`).then((r) => r.history), enabled: Boolean(id) && enabled });
export const useJobs = () => useQuery({ queryKey: qk.jobs, queryFn: () => api<{ jobs: JobRecord[] }>('/jobs').then((r) => r.jobs) });
export const useAnalyses = (versionId?: string, limit = 20) =>
  useQuery({ queryKey: [...qk.analyses(versionId), limit], queryFn: () => api<{ analyses: AnalysisSummary[] }>(`/analyses?limit=${limit}${versionId ? `&versionId=${versionId}` : ''}`).then((r) => r.analyses) });
export const useAnalytics = () => useQuery({ queryKey: qk.analytics, queryFn: () => api<AnalyticsOverview>('/analytics/overview') });

export function useInvalidate() {
  const qc = useQueryClient();
  return (...keys: ReadonlyArray<readonly unknown[]>) => Promise.all(keys.map((k) => qc.invalidateQueries({ queryKey: k as unknown[] })));
}

export function useCreateResume() {
  const inv = useInvalidate();
  return useMutation({
    mutationFn: (input: { title: string; document?: ResumeDocument; source?: 'builder' | 'upload'; fileId?: string | null }) =>
      api<{ resume: ResumeVersionRecord }>('/resumes', { body: { ...input, fileId: input.fileId ?? undefined } }).then((r) => r.resume),
    onSuccess: () => inv(qk.resumes),
  });
}

export function useRunAnalysis() {
  const inv = useInvalidate();
  return useMutation({
    mutationFn: (input: { versionId: string; jobId?: string }) => api<{ analysis: AnalysisRecord | null; report: AnalysisReport }>('/analyze/resume', { body: { ...input, persist: true } }),
    onSuccess: () => inv(qk.resumes, ['analyses'], qk.analytics, qk.jobs),
  });
}

export function useAnalyzeJob() {
  return useMutation({
    mutationFn: (input: { description: string; company?: string; role?: string; useAI?: boolean }) =>
      api<{ intelligence: JobIntelligence; aiUsed: boolean; notice?: string }>('/analyze/job', { body: input }),
  });
}
