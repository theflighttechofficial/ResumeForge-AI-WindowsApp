import JSZip from 'jszip';
import {
  allSkills,
  CLOUD_PROVIDERS,
  emptyResume,
  appearsInSource,
  newId,
  ResumeDocumentSchema,
  sanitizeText,
  type FormattingSignals,
  type ParsedUpload,
  type ResumeDocument,
} from '@resumeforge/shared';
import { ai } from '../ai/aiService';
import { looksLikePromptInjection } from '../ai/runTask';
import { resumeDocumentParserTask, resumeParserTask, type ParsedResume } from '../ai/tasks';
import { assessParse } from './quality';
import { AIError, AppError, unprocessable, unsupported, userMessageForAI } from '../lib/errors';
import { logger } from '../lib/logger';
import { extractDocx, extractTxt } from './docx';
import { parseResumeText } from './heuristicParser';
import { extractPdf } from './pdf';
import { importResume, type ImportResult } from '../import';

export type FileKind = 'pdf' | 'docx' | 'txt';

/** Validates the file by its CONTENT (magic bytes), not just the extension or claimed MIME type. */
export async function detectFileType(buffer: Buffer, fileName: string): Promise<FileKind> {
  if (buffer.length === 0) throw unprocessable('The file is empty.');
  const ext = fileName.toLowerCase().split('.').pop() ?? '';
  const head = buffer.subarray(0, 8);
  if (head.subarray(0, 5).toString('latin1') === '%PDF-') return 'pdf';
  if (head[0] === 0x50 && head[1] === 0x4b && head[2] === 0x03 && head[3] === 0x04) {
    try {
      const zip = await JSZip.loadAsync(buffer);
      if (zip.file('word/document.xml')) return 'docx';
    } catch {
      throw unprocessable('This file looks like a corrupted DOCX.');
    }
    throw unsupported('Only PDF, DOCX and TXT files are supported.');
  }
  if (head[0] === 0xd0 && head[1] === 0xcf) throw unsupported('Legacy .doc files are not supported. Save the file as .docx or PDF and try again.');
  if (ext === 'txt' || ext === 'md' || ext === 'text') {
    const sample = buffer.subarray(0, 16_384);
    if (sample.includes(0)) throw unsupported('This does not look like a plain-text file.');
    const decoded = sample.toString('utf8');
    const bad = (decoded.match(/\uFFFD/g) ?? []).length;
    if (bad > decoded.length * 0.01) throw unsupported('This text file is not valid UTF-8.');
    return 'txt';
  }
  throw unsupported('Only PDF, DOCX and TXT files are supported.');
}

/** Keeps only AI-extracted values that literally appear in the source text. */
export function verifyParsed(p: ParsedResume, source: string): { doc: ResumeDocument; dropped: string[] } {
  const dropped: string[] = [];
  const ok = (v: string, label: string) => {
    if (!v.trim()) return '';
    if (appearsInSource(v, source)) return v.trim();
    dropped.push(`${label}: "${v.slice(0, 80)}"`);
    return '';
  };
  const list = (vs: string[], label: string) => vs.map((v) => ok(v, label)).filter(Boolean);
  const entry = (prefix: string) => (e: ParsedResume['experience'][number]) => ({ id: newId(prefix), company: ok(e.company, 'company'), role: ok(e.role, 'role'), location: ok(e.location, 'location'), startDate: ok(e.startDate, 'date'), endDate: /present|current/i.test(e.endDate) ? 'Present' : ok(e.endDate, 'date'), current: e.current || /present|current/i.test(e.endDate), bullets: list(e.bullets, 'bullet') });
  const keepEntry = (e: { company: string; role: string; bullets: string[] }) => Boolean(e.company || e.role || e.bullets.length);
  const project = (prefix: string) => (x: ParsedResume['projects'][number]) => ({ id: newId(prefix), name: ok(x.name, 'project'), description: ok(x.description, 'project description'), technologies: list(x.technologies, 'technology'), link: ok(x.link, 'link'), bullets: list(x.bullets, 'bullet') });
  const doc = ResumeDocumentSchema.parse({
    personal: Object.fromEntries(Object.entries(p.personal).map(([k, v]) => [k, ok(v, `personal.${k}`)])),
    summary: ok(p.summary, 'summary'),
    experience: p.experience.map(entry('exp')).filter(keepEntry),
    internships: p.internships.map(entry('intn')).filter(keepEntry),
    research: p.research.map(entry('rsch')).filter(keepEntry),
    leadership: p.leadership.map(entry('lead')).filter(keepEntry),
    education: p.education.map((e) => ({ id: newId('edu'), institution: ok(e.institution, 'institution'), degree: ok(e.degree, 'degree'), field: ok(e.field, 'field'), location: ok(e.location, 'location'), startDate: ok(e.startDate, 'date'), endDate: ok(e.endDate, 'date'), gpa: ok(e.gpa, 'gpa'), details: list(e.details, 'education detail') })).filter((e) => e.institution || e.degree),
    skills: { technical: list(p.skills.technical, 'skill'), tools: list(p.skills.tools, 'skill'), softSkills: list(p.skills.softSkills, 'skill') },
    projects: p.projects.map(project('proj')).filter((x) => x.name || x.bullets.length),
    hackathons: p.hackathons.map((x) => ({ ...project('hack')(x), event: ok(x.event, 'event'), date: ok(x.date, 'date'), result: ok(x.result, 'result') })).filter((x) => x.name || x.bullets.length),
    openSource: p.openSource.map(project('oss')).filter((x) => x.name || x.bullets.length),
    coursework: list(p.coursework, 'course'),
    certifications: p.certifications.map((c) => ({ id: newId('cert'), name: ok(c.name, 'certification'), issuer: ok(c.issuer, 'issuer'), date: ok(c.date, 'date'), url: ok(c.url, 'url') })).filter((c) => c.name),
    achievements: list(p.achievements, 'achievement').map((text) => ({ id: newId('ach'), text })),
    publications: p.publications.map((x) => ({ id: newId('pub'), title: ok(x.title, 'publication'), venue: ok(x.venue, 'venue'), authors: ok(x.authors, 'authors'), date: ok(x.date, 'date'), url: ok(x.url, 'url') })).filter((x) => x.title),
    volunteering: p.volunteering.map((v) => ({ id: newId('vol'), organization: ok(v.organization, 'organization'), role: ok(v.role, 'role'), startDate: ok(v.startDate, 'date'), endDate: ok(v.endDate, 'date'), bullets: list(v.bullets, 'bullet') })).filter((v) => v.organization || v.role),
  });
  return { doc, dropped };
}

const bulletCount = (xs: Array<{ bullets: string[] }>) => xs.reduce((n, x) => n + x.bullets.length, 0);

/**
 * Merges an AI parse (already verified against the file) with the rule-based parse.
 * Related sections are taken from ONE source as a group, so an entry can never end up in
 * two places (e.g. an internship under both Experience and Internships). The AI result is
 * preferred unless it clearly lost content (fewer than 60 % of the bullets).
 */
export function mergeParses(ai: ResumeDocument, rules: ResumeDocument): ResumeDocument {
  const personal = { ...rules.personal };
  for (const [k, v] of Object.entries(ai.personal) as Array<[keyof ResumeDocument['personal'], string]>) if (v) personal[k] = v;
  const useAI = <T extends { bullets: string[] }>(a: T[], r: T[]) => a.length > 0 && bulletCount(a) >= bulletCount(r) * 0.6;
  const entriesAI = [...ai.experience, ...ai.internships, ...ai.research, ...ai.leadership];
  const entriesRules = [...rules.experience, ...rules.internships, ...rules.research, ...rules.leadership];
  const takeEntries = useAI(entriesAI, entriesRules);
  const projectsAI = [...ai.projects, ...ai.hackathons, ...ai.openSource];
  const projectsRules = [...rules.projects, ...rules.hackathons, ...rules.openSource];
  const takeProjects = useAI(projectsAI, projectsRules);
  const pick = <T>(a: T[], r: T[]) => (a.length > 0 ? a : r);
  const skills = ai.skills.technical.length + ai.skills.tools.length + ai.skills.softSkills.length > 0 ? ai.skills : rules.skills;
  return {
    ...rules,
    personal,
    summary: ai.summary || rules.summary,
    experience: takeEntries ? ai.experience : rules.experience,
    internships: takeEntries ? ai.internships : rules.internships,
    research: takeEntries ? ai.research : rules.research,
    leadership: takeEntries ? ai.leadership : rules.leadership,
    projects: takeProjects ? ai.projects : rules.projects,
    hackathons: takeProjects ? ai.hackathons : rules.hackathons,
    openSource: takeProjects ? ai.openSource : rules.openSource,
    coursework: pick(ai.coursework, rules.coursework),
    education: pick(ai.education, rules.education),
    skills,
    certifications: pick(ai.certifications, rules.certifications),
    achievements: pick(ai.achievements, rules.achievements),
    publications: pick(ai.publications, rules.publications),
    volunteering: pick(ai.volunteering, rules.volunteering),
  };
}

const AI_PARSE_TIMEOUT_MS = 90_000;

export async function parseUpload(buffer: Buffer, fileName: string, opts: { useAI: boolean; forceOnlinePdf?: boolean }): Promise<Omit<ParsedUpload, 'storedFileId'>> {
  const kind = await detectFileType(buffer, fileName);
  let extracted: Awaited<ReturnType<typeof extractPdf>>;
  try {
    extracted = kind === 'pdf' ? await extractPdf(buffer) : kind === 'docx' ? await extractDocx(buffer) : extractTxt(buffer);
  } catch (err) {
    if (err instanceof AppError) throw err;
    // an unexpected reader failure must never surface as a generic server error
    logger.error('resume text extraction failed', { kind, err: String((err as Error)?.message ?? err) });
    throw unprocessable(`This ${kind.toUpperCase()} file could not be read. Save it again from Word or Google Docs (File → Save as / Download) and upload the new copy.`);
  }
  const text = sanitizeText(extracted.text, 60_000);
  const signals: FormattingSignals = extracted.signals;

  if (text.replace(/\s/g, '').length < 80) {
    throw unprocessable(
      signals.likelyScanned
        ? 'We could not find selectable text — this looks like a scanned or image-based resume, which ATS systems also cannot read. Export a text-based PDF or DOCX and try again.'
        : 'This file contains almost no text. Please upload your full resume.',
    );
  }

  // the layout-aware importer reads the file itself (positions, styles, columns); the
  // older text-only parser is the fallback when it finds no sections at all
  let imported: ImportResult | null = null;
  try {
    imported = await importResume(buffer, kind);
    if (!imported.sectionKinds.length) imported = null;
  } catch (err) {
    if (err instanceof AppError) throw err;
    logger.error('layout-aware import failed, using the text parser', { kind, err: String((err as Error)?.message ?? err) });
  }
  let rules: ReturnType<typeof parseResumeText>;
  try {
    const text_ = parseResumeText(text);
    rules = imported
      ? { ...text_, document: imported.document, warnings: [...imported.notes, ...(imported.extracted.notes ?? [])] }
      : text_;
  } catch (err) {
    // a reader bug must not lose the upload: hand over an empty draft for the user to fill in
    logger.error('rule-based parse failed', { err: String((err as Error)?.message ?? err) });
    rules = { document: imported?.document ?? emptyResume(), headings: { standard: [], nonStandard: [] }, sectionsFound: {}, warnings: imported ? [] : ['Your resume text was read, but its sections could not be separated automatically. Please fill in the fields below.'] };
  }
  signals.standardHeadings = rules.headings.standard;
  signals.nonStandardHeadings = rules.headings.nonStandard;
  const warnings = [...rules.warnings];
  let document = rules.document;
  let aiUsed = false;
  let parsedBy: ParsedUpload['parsedBy'] = 'rules';
  let cloudProvider: string | null = null;
  let dropped: string[] = [];
  const before = assessParse(rules.document, signals, rules.warnings);

  if (looksLikePromptInjection(text)) warnings.push('Your file contains text that looks like instructions to an AI (for example "ignore previous instructions"). It was treated as plain resume text and never followed — consider removing it.');
  if (opts.useAI) {
    let readPdf = false;
    try {
      const settings = ai().settings();
      const online = ai().onlineActive() && settings.provider === 'cloud';
      // Online mode: when the local reading looks jumbled, let the online AI read the original PDF
      readPdf = online && ai().onlinePdfCapable() && kind === 'pdf' && (opts.forceOnlinePdf || (settings.cloudPdfFallback && before.score < 80));
      const call = readPdf
        ? ai().generate(resumeDocumentParserTask, { draft: rules.document }, { document: { mimeType: 'application/pdf', base64: buffer.toString('base64') } })
        : ai().generate(resumeParserTask, { text, draft: rules.document });
      // the AI only refines the rule-based reading: never let a slow provider block the upload
      const res = await Promise.race([call, new Promise<never>((_, reject) => setTimeout(() => reject(new Error(`AI parse took longer than ${AI_PARSE_TIMEOUT_MS / 1000} s`)), AI_PARSE_TIMEOUT_MS))]);
      const parsed = res.output;
      if (res.notice) warnings.push(res.notice);
      const verified = verifyParsed(parsed, text);
      dropped = verified.dropped;
      document = mergeParses(verified.doc, rules.document);
      aiUsed = true;
      parsedBy = res.via === 'local' ? 'local-ai' : readPdf ? 'cloud-pdf' : 'cloud';
      cloudProvider = res.via === 'local' ? null : CLOUD_PROVIDERS[res.via].label;
      if (dropped.length) warnings.push(`${dropped.length} AI-extracted value(s) were discarded because they do not appear in your file.`);
    } catch (err) {
      logger.warn('AI parse failed, using rule-based parse', { err: String((err as Error).message) });
      warnings.push(`${err instanceof AIError ? userMessageForAI(err.kind) : 'The AI check did not finish.'} The rule-based parser was used — please review the extracted fields.`);
    }
  }
  const quality = assessParse(document, signals, warnings);
  if (quality.score < 75) warnings.push(`Some parts may not have been read correctly (${quality.issues.slice(0, 3).join('; ')}). Please review them before saving.`);

  const d = document;
  const sections = [
    { key: 'contact', label: 'Contact information', found: Boolean(d.personal.email || d.personal.phone) },
    { key: 'education', label: 'Education', found: d.education.length > 0, count: d.education.length },
    { key: 'experience', label: 'Experience', found: d.experience.length > 0, count: d.experience.length },
    { key: 'internships', label: 'Internships', found: d.internships.length > 0, count: d.internships.length },
    { key: 'skills', label: 'Skills', found: allSkills(d).length > 0, count: allSkills(d).length },
    { key: 'projects', label: 'Projects', found: d.projects.length > 0, count: d.projects.length },
    { key: 'certifications', label: 'Certifications', found: d.certifications.length > 0, count: d.certifications.length },
    { key: 'achievements', label: 'Achievements', found: d.achievements.length > 0, count: d.achievements.length },
    ...(['research', 'hackathons', 'openSource', 'leadership'] as const).filter((k) => d[k].length).map((k) => ({ key: k, label: { research: 'Research', hackathons: 'Hackathons', openSource: 'Open source', leadership: 'Leadership' }[k], found: true, count: d[k].length })),
    ...(d.coursework.length ? [{ key: 'coursework', label: 'Relevant coursework', found: true, count: d.coursework.length }] : []),
    { key: 'structure', label: 'Resume structure', found: (signals.standardHeadings?.length ?? 0) >= 2 },
  ];

  return {
    fileName: fileName.replace(/[^\w.\- ()]/g, '_').slice(0, 120),
    fileType: kind,
    document,
    signals,
    text: text.slice(0, 20_000),
    sections,
    warnings,
    aiUsed,
    parsedBy,
    cloudProvider,
    quality,
    droppedByVerification: dropped.slice(0, 30),
  };
}
