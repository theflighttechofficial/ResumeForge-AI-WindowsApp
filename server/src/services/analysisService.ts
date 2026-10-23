import { analyzeJobDescription, analyzeResume, measureImpact, type AnalysisRecord, type AnalysisReport, type JobIntelligence, type ResumeDocument } from '@resumeforge/shared';
import { badRequest } from '../lib/errors';
import type { Repository } from '../repositories/types';

export async function resolveJob(repo: Repository, opts: { jobId?: string; jobDescription?: string }): Promise<{ job: JobIntelligence | null; jobId: string | null }> {
  if (opts.jobId) {
    const job = await repo.getJob(opts.jobId);
    if (job.intelligence) return { job: job.intelligence, jobId: job.id };
    if (!job.description.trim()) throw badRequest('This saved job has no description to analyse.');
    const intelligence = analyzeJobDescription({ text: job.description, company: job.company, role: job.role });
    await repo.updateJob(job.id, { intelligence });
    return { job: intelligence, jobId: job.id };
  }
  if (opts.jobDescription && opts.jobDescription.trim().length >= 40) {
    return { job: analyzeJobDescription({ text: opts.jobDescription }), jobId: null };
  }
  return { job: null, jobId: null };
}

export interface RunAnalysisInput {
  versionId?: string;
  document?: ResumeDocument;
  jobId?: string;
  jobDescription?: string;
  persist: boolean;
}

/** Deterministic analysis, optionally persisted with its suggestions and score history. */
export async function runAnalysis(repo: Repository, input: RunAnalysisInput): Promise<{ record: AnalysisRecord | null; report: AnalysisReport; document: ResumeDocument }> {
  const document = input.versionId ? (await repo.getVersion(input.versionId)).document : input.document;
  if (!document) throw badRequest('Provide a resume to analyse.');
  const { job, jobId } = await resolveJob(repo, input);
  // every recommendation carries its measured effect on the scores, best first
  const report = measureImpact(document, analyzeResume(document, { job }), { job });
  if (!input.persist || !input.versionId) return { record: null, report, document };

  const record = await repo.createAnalysis({ versionId: input.versionId, jobId, report, aiProvider: null });
  await repo.setVersionScore(input.versionId, report.scores.ats);
  if (jobId) {
    const saved = await repo.getJob(jobId);
    if (!saved.resumeVersionId || saved.resumeVersionId === input.versionId) await repo.updateJob(jobId, { atsScore: report.scores.ats, resumeVersionId: input.versionId });
  }
  return { record, report, document };
}
