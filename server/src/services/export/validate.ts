import { allSkills, buildRenderModel, headingText, type ExportValidationResult, type ResumeDocument } from '@resumeforge/shared';
import { extractPdf } from '../../parsing/pdf';
import { parseResumeText } from '../../parsing/heuristicParser';
import { importResume } from '../../import';

export type ExportValidation = ExportValidationResult;

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9@.+]/g, '');

/**
 * Internal post-generation check: re-reads the generated PDF exactly like an ATS
 * would (text extraction + our own parser) and verifies the result.
 */
export async function validateGeneratedPdf(buffer: Buffer, doc: ResumeDocument): Promise<ExportValidation> {
  const model = buildRenderModel(doc);
  const { text, signals } = await extractPdf(buffer);
  const flat = norm(text);
  const checks: ExportValidation['checks'] = [];

  checks.push({ id: 'text', label: 'Selectable text', ok: (signals.textLength ?? 0) > 50, detail: `${signals.textLength ?? 0} characters extracted` });
  if (model.name) checks.push({ id: 'name', label: 'Name readable', ok: flat.includes(norm(model.name)), detail: model.name });
  if (doc.personal.email) checks.push({ id: 'email', label: 'Email readable', ok: flat.includes(norm(doc.personal.email)), detail: doc.personal.email });

  // Section headings appear, in the intended order
  // match whole heading LINES so words like "experience" inside the summary don't count
  const lines = text.split('\n').map((l) => l.trim().toUpperCase());
  const positions = model.sections.filter((s) => s.title).map((s) => ({ title: s.title, pos: lines.indexOf(headingText(s.title, model.template).trim().toUpperCase()) }));
  const missing = positions.filter((p) => p.pos < 0).map((p) => p.title);
  const ordered = positions.filter((p) => p.pos >= 0).every((p, i, arr) => i === 0 || p.pos > arr[i - 1].pos);
  checks.push({ id: 'headings', label: 'Section headings in reading order', ok: missing.length === 0 && ordered, detail: missing.length ? `Missing: ${missing.join(', ')}` : `${positions.length} headings, correct order` });

  checks.push({ id: 'images', label: 'No images', ok: (signals.images ?? 0) === 0, detail: `${signals.images ?? 0} image(s)` });
  checks.push({ id: 'columns', label: 'Single-column reading order', ok: !signals.multiColumn, detail: signals.multiColumn ? 'Multiple columns detected' : 'Single column' });

  // Round-trip: our importer should recover the same structure an ATS would
  let parsed;
  try {
    parsed = (await importResume(buffer, 'pdf')).document;
  } catch {
    parsed = parseResumeText(text).document;
  }
  const visible = new Set(model.sections.map((s) => s.key));
  if (visible.has('experience')) checks.push({ id: 'roundtrip-exp', label: 'Experience entries re-parsed', ok: parsed.experience.length >= doc.experience.length, detail: `${parsed.experience.length}/${doc.experience.length} roles` });
  if (visible.has('skills')) {
    const want = allSkills(doc).length;
    const got = allSkills(parsed).length;
    checks.push({ id: 'roundtrip-skills', label: 'Skills re-parsed', ok: got >= Math.floor(want * 0.9), detail: `${got}/${want} skills` });
  }
  return { passed: checks.every((c) => c.ok), pages: signals.pages ?? 1, checks };
}
