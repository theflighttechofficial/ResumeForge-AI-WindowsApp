import { Router } from 'express';
import { ctx, pid } from '../middleware';
import { renderResumeDocx } from '../services/export/docx';
import { renderResumePdf } from '../services/export/pdf';
import { validateGeneratedPdf } from '../services/export/validate';

export const exportRouter = Router();

const fileBase = (name: string, version: string) =>
  `${(name || 'resume').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '')}_${version.replace(/[^A-Za-z0-9]+/g, '_')}`.slice(0, 80) || 'resume';

function sendFile(res: import('express').Response, buf: Buffer, type: string, filename: string) {
  res.setHeader('Content-Type', type);
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('Content-Length', String(buf.length));
  res.end(buf);
}

exportRouter.get('/:id/pdf', async (req, res) => {
  const v = await ctx(req).repo.getVersion(pid(req));
  const pdf = await renderResumePdf(v.document);
  const validation = await validateGeneratedPdf(pdf, v.document);
  res.setHeader('X-ATS-Validation', Buffer.from(JSON.stringify(validation)).toString('base64url'));
  sendFile(res, pdf, 'application/pdf', `${fileBase(v.document.personal.name, v.name)}.pdf`);
});

exportRouter.get('/:id/pdf/validate', async (req, res) => {
  const v = await ctx(req).repo.getVersion(pid(req));
  const pdf = await renderResumePdf(v.document);
  res.json({ validation: await validateGeneratedPdf(pdf, v.document) });
});

exportRouter.get('/:id/docx', async (req, res) => {
  const v = await ctx(req).repo.getVersion(pid(req));
  const buf = await renderResumeDocx(v.document);
  sendFile(res, buf, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', `${fileBase(v.document.personal.name, v.name)}.docx`);
});

exportRouter.get('/:id/json', async (req, res) => {
  const v = await ctx(req).repo.getVersion(pid(req));
  const buf = Buffer.from(JSON.stringify({ schema: 'resumeforge.resume/v1', name: v.name, exportedAt: new Date().toISOString(), document: v.document }, null, 2));
  sendFile(res, buf, 'application/json', `${fileBase(v.document.personal.name, v.name)}.json`);
});
