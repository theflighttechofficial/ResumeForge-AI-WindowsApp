import { Router } from 'express';
import { CreateResumeRequest, DuplicateResumeRequest, ResumeDocumentSchema, TEMPLATE_IDS, UpdateResumeRequest, type ParsedUpload } from '@resumeforge/shared';
import { z } from 'zod';
import { env } from '../config/env';
import { badRequest } from '../lib/errors';
import { logger } from '../lib/logger';
import { ctx, pid, uploadSingle, validateBody } from '../middleware';
import { parseUpload } from '../parsing';

export const resumesRouter = Router();

resumesRouter.get('/', async (req, res) => {
  res.json({ resumes: await ctx(req).repo.listVersions() });
});

resumesRouter.post('/', validateBody(CreateResumeRequest.extend({ fileId: z.string().max(64).optional() })), async (req, res) => {
  const { title, document, source, fileId } = req.body as z.infer<typeof CreateResumeRequest> & { fileId?: string };
  const repo = ctx(req).repo;
  const doc = ResumeDocumentSchema.parse(document ?? {});
  // New blank and uploaded resumes start from the user's resume defaults (Settings → Resume).
  if (!document || source === 'upload') {
    const p = (await repo.getProfile()).preferences;
    if (p.defaultTemplate && (TEMPLATE_IDS as readonly string[]).includes(p.defaultTemplate)) doc.layout.template = p.defaultTemplate as typeof doc.layout.template;
    if (p.paper) doc.layout.paper = p.paper;
    if (p.margins) doc.layout.margins = p.margins;
    if (p.font) doc.layout.font = p.font;
  }
  const version = await repo.createResume(title, doc, source);
  if (fileId) await repo.linkFile(fileId, version.id).catch((err) => logger.warn('link file failed', { err: String(err) }));
  res.status(201).json({ resume: version });
});

/**
 * Upload → extract → parse. Returns the parsed resume for the user to REVIEW;
 * nothing becomes a resume until the user confirms (POST /api/resumes).
 */
resumesRouter.post('/upload', uploadSingle('file'), async (req, res) => {
  const file = req.file;
  if (!file) throw badRequest('Attach a resume file (PDF, DOCX or TXT).');
  const useAI = String(req.body?.useAI ?? 'true') !== 'false';
  // the user asked the online AI to re-read the original PDF (Online mode only)
  const forceOnlinePdf = ['cloud', 'gemini'].includes(String(req.body?.reread ?? ''));
  let parsed: Awaited<ReturnType<typeof parseUpload>>;
  try {
    parsed = await parseUpload(file.buffer, file.originalname || 'resume', { useAI: useAI || forceOnlinePdf, forceOnlinePdf });
  } catch (err) {
    // keep a trace of every failed upload (no file content) so problems can be diagnosed
    logger.warn('resume upload failed', { size: file.size, ext: (file.originalname.split('.').pop() ?? '').slice(0, 8), err: String((err as Error)?.message ?? err).slice(0, 200) });
    throw err;
  }
  let storedFileId: string | null = null;
  if (env().storeOriginalUploads) {
    try {
      storedFileId = await ctx(req).repo.saveFile({
        fileName: parsed.fileName,
        mimeType: parsed.fileType === 'pdf' ? 'application/pdf' : parsed.fileType === 'docx' ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' : 'text/plain',
        buffer: file.buffer,
        parseReport: { signals: parsed.signals, warnings: parsed.warnings, aiUsed: parsed.aiUsed },
      });
    } catch (err) {
      logger.warn('could not store original upload', { err: String((err as Error).message) });
    }
  }
  const out: ParsedUpload = { ...parsed, storedFileId };
  res.json(out);
});

resumesRouter.get('/:id', async (req, res) => {
  res.json({ resume: await ctx(req).repo.getVersion(pid(req)) });
});

resumesRouter.put('/:id', validateBody(UpdateResumeRequest), async (req, res) => {
  const body = req.body as z.infer<typeof UpdateResumeRequest>;
  res.json({ resume: await ctx(req).repo.updateVersion(pid(req), body) });
});

resumesRouter.delete('/:id', async (req, res) => {
  await ctx(req).repo.deleteVersion(pid(req));
  res.status(204).end();
});

resumesRouter.post('/:id/duplicate', validateBody(DuplicateResumeRequest), async (req, res) => {
  const body = req.body as z.infer<typeof DuplicateResumeRequest>;
  res.status(201).json({ resume: await ctx(req).repo.duplicateVersion(pid(req), body.name, { jobId: body.jobId ?? null }) });
});

resumesRouter.get('/:id/history', async (req, res) => {
  res.json({ history: await ctx(req).repo.listHistory(pid(req)) });
});

resumesRouter.post('/:id/history/:historyId/restore', async (req, res) => {
  const repo = ctx(req).repo;
  const entry = await repo.getHistoryEntry(pid(req), pid(req, 'historyId'));
  const resume = await repo.updateVersion(pid(req), { document: entry.snapshot!, snapshotReason: 'Before restore' });
  res.json({ resume });
});
