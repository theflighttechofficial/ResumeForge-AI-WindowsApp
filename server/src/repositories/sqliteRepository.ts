import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import {
  ENTRY_SECTIONS,
  PROJECT_SECTIONS,
  ResumeDocumentSchema,
  type AnalysisRecord,
  type AnalysisReport,
  type AnalysisSummary,
  type JobIntelligence,
  type JobRecord,
  type ResumeDocument,
  type ResumeHistoryEntry,
  type ResumeVersionRecord,
  type ResumeVersionSummary,
  type SuggestionStatus,
} from '@resumeforge/shared';
import type { LocalDatabase } from '../db/database';
import { notFound } from '../lib/errors';
import type { JobInput, Profile, Repository, StorageInfo, StoredFileInput } from './types';

const now = () => new Date().toISOString();
const HISTORY_LIMIT = 30;
const ANALYSES_PER_VERSION = 50;
const json = (v: unknown) => JSON.stringify(v ?? null);
function parse<T>(s: unknown, fallback: T): T {
  if (typeof s !== 'string') return fallback;
  try { return JSON.parse(s) as T; } catch { return fallback; }
}

export interface DataPaths {
  root: string;
  resumes: string;
  exports: string;
}

type Row = Record<string, string | number | null>;

/**
 * The single local user's data, stored in SQLite (see db/schema.ts).
 * Resume documents are normalised into per-section tables and reassembled on read.
 */
export class SqliteRepository implements Repository {
  readonly userId = 'local';
  constructor(private readonly db: LocalDatabase, private readonly paths: DataPaths) {
    for (const d of [paths.resumes, paths.exports]) mkdirSync(d, { recursive: true });
    if (!this.db.get('SELECT id FROM profile WHERE id = 1')) this.db.run('INSERT INTO profile (id, full_name, preferences, created_at) VALUES (1, ?, ?, ?)', ['', '{}', now()]);
  }

  // ---- profile & settings -----------------------------------------------------
  async getProfile(): Promise<Profile> {
    const r = this.db.get<Row>('SELECT * FROM profile WHERE id = 1')!;
    return { id: this.userId, email: '', fullName: String(r.full_name ?? ''), preferences: parse(r.preferences, {}), createdAt: String(r.created_at) };
  }

  async updateProfile(patch: { fullName?: string; preferences?: Profile['preferences'] }): Promise<Profile> {
    const cur = await this.getProfile();
    this.db.run('UPDATE profile SET full_name = ?, preferences = ? WHERE id = 1', [patch.fullName ?? cur.fullName, json({ ...cur.preferences, ...(patch.preferences ?? {}) })]);
    return this.getProfile();
  }

  getSetting<T>(key: string, fallback: T): T {
    const r = this.db.get<Row>('SELECT value FROM settings WHERE key = ?', [key]);
    return r ? parse<T>(r.value, fallback) : fallback;
  }

  setSetting(key: string, value: unknown): void {
    this.db.run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', [key, json(value)]);
  }

  // ---- resume documents ⇄ tables -------------------------------------------------
  private writeDocument(versionId: string, input: ResumeDocument) {
    const d = ResumeDocumentSchema.parse(input);
    const p = d.personal;
    const L = d.layout;
    this.db.run(
      `UPDATE resume_versions SET template = ?, paper = ?, margins = ?, font = ?, section_order = ?, hidden_sections = ?,
         full_name = ?, headline = ?, email = ?, phone = ?, location = ?, linkedin = ?, github = ?, portfolio = ?, summary = ?, provenance = ?
       WHERE id = ?`,
      [L.template, L.paper, L.margins, L.font, json(L.sectionOrder), json(L.hiddenSections), p.name, p.headline, p.email, p.phone, p.location, p.linkedin, p.github, p.portfolio, d.summary, json(d.provenance), versionId],
    );
    for (const t of ['experiences', 'education', 'projects', 'skills', 'certifications', 'achievements', 'publications', 'volunteering']) this.db.run(`DELETE FROM ${t} WHERE version_id = ?`, [versionId]);
    for (const section of ENTRY_SECTIONS) {
      d[section].forEach((e, i) =>
        this.db.run('INSERT INTO experiences (version_id, section, client_id, position, company, role, location, start_date, end_date, is_current, bullets) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
          [versionId, section, e.id, i, e.company, e.role, e.location, e.startDate, e.endDate, e.current ? 1 : 0, json(e.bullets)]),
      );
    }
    for (const section of PROJECT_SECTIONS) {
      (d[section] as Array<ResumeDocument['projects'][number] & { event?: string; date?: string; result?: string }>).forEach((x, i) =>
        this.db.run('INSERT INTO projects (version_id, section, client_id, position, name, description, technologies, link, bullets, event, event_date, result) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
          [versionId, section, x.id, i, x.name, x.description, json(x.technologies), x.link, json(x.bullets), x.event ?? '', x.date ?? '', x.result ?? '']),
      );
    }
    d.education.forEach((e, i) =>
      this.db.run('INSERT INTO education (version_id, client_id, position, institution, degree, field, location, start_date, end_date, gpa, details) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
        [versionId, e.id, i, e.institution, e.degree, e.field, e.location, e.startDate, e.endDate, e.gpa, json(e.details)]),
    );
    for (const cat of ['technical', 'tools', 'softSkills'] as const) d.skills[cat].forEach((name, i) => this.db.run('INSERT INTO skills (version_id, category, position, name) VALUES (?,?,?,?)', [versionId, cat, i, name]));
    d.coursework.forEach((name, i) => this.db.run('INSERT INTO skills (version_id, category, position, name) VALUES (?,?,?,?)', [versionId, 'coursework', i, name]));
    d.certifications.forEach((c, i) => this.db.run('INSERT INTO certifications (version_id, client_id, position, name, issuer, issued_date, url) VALUES (?,?,?,?,?,?,?)', [versionId, c.id, i, c.name, c.issuer, c.date, c.url]));
    d.achievements.forEach((a, i) => this.db.run('INSERT INTO achievements (version_id, client_id, position, text) VALUES (?,?,?,?)', [versionId, a.id, i, a.text]));
    d.publications.forEach((x, i) => this.db.run('INSERT INTO publications (version_id, client_id, position, title, venue, authors, published_date, url) VALUES (?,?,?,?,?,?,?,?)', [versionId, x.id, i, x.title, x.venue, x.authors, x.date, x.url]));
    d.volunteering.forEach((v, i) => this.db.run('INSERT INTO volunteering (version_id, client_id, position, organization, role, start_date, end_date, bullets) VALUES (?,?,?,?,?,?,?,?)', [versionId, v.id, i, v.organization, v.role, v.startDate, v.endDate, json(v.bullets)]));
  }

  private readDocument(v: Row): ResumeDocument {
    const id = String(v.id);
    const q = <T = Row>(sql: string) => this.db.all<T & Row>(sql, [id]);
    const entries = q('SELECT * FROM experiences WHERE version_id = ? ORDER BY position');
    const projects = q('SELECT * FROM projects WHERE version_id = ? ORDER BY position');
    const skills = q('SELECT category, name FROM skills WHERE version_id = ? ORDER BY position');
    const skillsOf = (c: string) => skills.filter((s) => s.category === c).map((s) => String(s.name));
    const entry = (r: Row) => ({ id: String(r.client_id), company: String(r.company), role: String(r.role), location: String(r.location), startDate: String(r.start_date), endDate: String(r.end_date), current: Boolean(r.is_current), bullets: parse<string[]>(r.bullets, []) });
    const project = (r: Row) => ({ id: String(r.client_id), name: String(r.name), description: String(r.description), technologies: parse<string[]>(r.technologies, []), link: String(r.link), bullets: parse<string[]>(r.bullets, []) });
    const doc: Record<string, unknown> = {
      personal: { name: v.full_name, headline: v.headline, email: v.email, phone: v.phone, location: v.location, linkedin: v.linkedin, github: v.github, portfolio: v.portfolio },
      summary: v.summary,
      education: q('SELECT * FROM education WHERE version_id = ? ORDER BY position').map((r) => ({ id: r.client_id, institution: r.institution, degree: r.degree, field: r.field, location: r.location, startDate: r.start_date, endDate: r.end_date, gpa: r.gpa, details: parse<string[]>(r.details, []) })),
      skills: { technical: skillsOf('technical'), tools: skillsOf('tools'), softSkills: skillsOf('softSkills') },
      coursework: skillsOf('coursework'),
      certifications: q('SELECT * FROM certifications WHERE version_id = ? ORDER BY position').map((r) => ({ id: r.client_id, name: r.name, issuer: r.issuer, date: r.issued_date, url: r.url })),
      achievements: q('SELECT * FROM achievements WHERE version_id = ? ORDER BY position').map((r) => ({ id: r.client_id, text: r.text })),
      publications: q('SELECT * FROM publications WHERE version_id = ? ORDER BY position').map((r) => ({ id: r.client_id, title: r.title, venue: r.venue, authors: r.authors, date: r.published_date, url: r.url })),
      volunteering: q('SELECT * FROM volunteering WHERE version_id = ? ORDER BY position').map((r) => ({ id: r.client_id, organization: r.organization, role: r.role, startDate: r.start_date, endDate: r.end_date, bullets: parse<string[]>(r.bullets, []) })),
      layout: { template: v.template, paper: v.paper, margins: v.margins, font: v.font, sectionOrder: parse(v.section_order, []), hiddenSections: parse(v.hidden_sections, []) },
      provenance: parse(v.provenance, {}),
    };
    for (const s of ENTRY_SECTIONS) doc[s] = entries.filter((r) => r.section === s).map(entry);
    for (const s of PROJECT_SECTIONS) doc[s] = projects.filter((r) => r.section === s).map((r) => (s === 'hackathons' ? { ...project(r), event: String(r.event), date: String(r.event_date), result: String(r.result) } : project(r)));
    return ResumeDocumentSchema.parse(doc);
  }

  private versionRow(id: string): Row {
    const v = this.db.get<Row>('SELECT * FROM resume_versions WHERE id = ?', [id]);
    if (!v) throw notFound('Resume');
    return v;
  }

  private toRecord(v: Row): ResumeVersionRecord {
    return {
      id: String(v.id), resumeId: String(v.resume_id), name: String(v.name), isMaster: Boolean(v.is_master), parentVersionId: (v.parent_version_id as string) ?? null,
      jobId: (v.job_id as string) ?? null, source: v.source as ResumeVersionRecord['source'], document: this.readDocument(v),
      latestScore: v.latest_score === null ? null : Number(v.latest_score), lastAnalyzedAt: (v.last_analyzed_at as string) ?? null, createdAt: String(v.created_at), updatedAt: String(v.updated_at),
    };
  }

  // ---- resumes -----------------------------------------------------------------------
  async listVersions(): Promise<ResumeVersionSummary[]> {
    return this.db.all<Row>('SELECT v.*, r.title AS resume_title FROM resume_versions v JOIN resumes r ON r.id = v.resume_id ORDER BY v.updated_at DESC').map((v) => ({
      id: String(v.id), resumeId: String(v.resume_id), name: String(v.name), isMaster: Boolean(v.is_master), parentVersionId: (v.parent_version_id as string) ?? null,
      jobId: (v.job_id as string) ?? null, source: v.source as ResumeVersionRecord['source'], latestScore: v.latest_score === null ? null : Number(v.latest_score),
      lastAnalyzedAt: (v.last_analyzed_at as string) ?? null, createdAt: String(v.created_at), updatedAt: String(v.updated_at), resumeTitle: String(v.resume_title), template: String(v.template),
    }));
  }

  async getVersion(id: string): Promise<ResumeVersionRecord> {
    return this.toRecord(this.versionRow(id));
  }

  async createResume(title: string, document: ResumeDocument, source: 'builder' | 'upload'): Promise<ResumeVersionRecord> {
    const ts = now();
    const resumeId = randomUUID();
    const id = randomUUID();
    this.db.transaction(() => {
      this.db.run('INSERT INTO resumes (id, title, created_at, updated_at) VALUES (?,?,?,?)', [resumeId, title, ts, ts]);
      this.db.run('INSERT INTO resume_versions (id, resume_id, name, is_master, source, created_at, updated_at) VALUES (?,?,?,1,?,?,?)', [id, resumeId, title, source, ts, ts]);
      this.writeDocument(id, document);
    });
    return this.getVersion(id);
  }

  async updateVersion(id: string, patch: { name?: string; document?: ResumeDocument; jobId?: string | null; snapshotReason?: string }): Promise<ResumeVersionRecord> {
    const v = this.versionRow(id);
    if (patch.jobId) await this.getJob(patch.jobId);
    const ts = now();
    this.db.transaction(() => {
      if (patch.snapshotReason && patch.document) {
        this.db.run('INSERT INTO resume_history (id, version_id, reason, snapshot, created_at) VALUES (?,?,?,?,?)', [randomUUID(), id, patch.snapshotReason.slice(0, 120), json(this.readDocument(v)), ts]);
        this.db.run(`DELETE FROM resume_history WHERE version_id = ? AND id NOT IN (SELECT id FROM resume_history WHERE version_id = ? ORDER BY created_at DESC LIMIT ${HISTORY_LIMIT})`, [id, id]);
      }
      if (patch.document) this.writeDocument(id, patch.document);
      if (patch.name !== undefined) this.db.run('UPDATE resume_versions SET name = ? WHERE id = ?', [patch.name, id]);
      if (patch.jobId !== undefined) this.db.run('UPDATE resume_versions SET job_id = ? WHERE id = ?', [patch.jobId, id]);
      this.db.run('UPDATE resume_versions SET updated_at = ? WHERE id = ?', [ts, id]);
      this.db.run('UPDATE resumes SET updated_at = ? WHERE id = ?', [ts, v.resume_id]);
      if (v.is_master && patch.name) this.db.run('UPDATE resumes SET title = ? WHERE id = ?', [patch.name, v.resume_id]);
    });
    return this.getVersion(id);
  }

  async duplicateVersion(id: string, name: string, opts: { jobId?: string | null; source?: 'duplicate' | 'optimizer' } = {}): Promise<ResumeVersionRecord> {
    const src = await this.getVersion(id);
    if (opts.jobId) await this.getJob(opts.jobId);
    const ts = now();
    const newId = randomUUID();
    this.db.transaction(() => {
      this.db.run('INSERT INTO resume_versions (id, resume_id, name, is_master, parent_version_id, job_id, source, created_at, updated_at) VALUES (?,?,?,0,?,?,?,?,?)',
        [newId, src.resumeId, name, src.id, opts.jobId ?? src.jobId, opts.source ?? 'duplicate', ts, ts]);
      this.writeDocument(newId, src.document);
    });
    return this.getVersion(newId);
  }

  async deleteVersion(id: string): Promise<void> {
    const v = this.versionRow(id);
    const files = v.is_master
      ? this.db.all<Row>('SELECT f.stored_name FROM files f JOIN resume_versions v ON v.id = f.version_id WHERE v.resume_id = ?', [v.resume_id])
      : this.db.all<Row>('SELECT stored_name FROM files WHERE version_id = ?', [id]);
    this.db.transaction(() => {
      if (v.is_master) {
        // deleting the master deletes the whole resume and every tailored version
        this.db.run('DELETE FROM files WHERE version_id IN (SELECT id FROM resume_versions WHERE resume_id = ?)', [v.resume_id]);
        this.db.run('DELETE FROM resumes WHERE id = ?', [v.resume_id]);
      } else {
        this.db.run('DELETE FROM files WHERE version_id = ?', [id]);
        this.db.run('DELETE FROM resume_versions WHERE id = ?', [id]);
      }
    });
    for (const f of files) rmSync(this.filePath(String(f.stored_name)), { force: true });
  }

  async listHistory(versionId: string): Promise<ResumeHistoryEntry[]> {
    this.versionRow(versionId);
    return this.db.all<Row>('SELECT id, version_id, reason, created_at FROM resume_history WHERE version_id = ? ORDER BY created_at DESC', [versionId]).map((h) => ({ id: String(h.id), versionId: String(h.version_id), reason: String(h.reason), createdAt: String(h.created_at) }));
  }

  async getHistoryEntry(versionId: string, historyId: string): Promise<ResumeHistoryEntry> {
    const h = this.db.get<Row>('SELECT * FROM resume_history WHERE id = ? AND version_id = ?', [historyId, versionId]);
    if (!h) throw notFound('History entry');
    return { id: String(h.id), versionId: String(h.version_id), reason: String(h.reason), createdAt: String(h.created_at), snapshot: ResumeDocumentSchema.parse(parse(h.snapshot, {})) };
  }

  async setVersionScore(id: string, score: number): Promise<void> {
    this.versionRow(id);
    this.db.run('UPDATE resume_versions SET latest_score = ?, last_analyzed_at = ? WHERE id = ?', [Math.round(score), now(), id]);
  }

  // ---- jobs & applications --------------------------------------------------------------
  private jobRecord(j: Row): JobRecord {
    return {
      id: String(j.id), company: String(j.company), role: String(j.role), description: String(j.description), url: String(j.url), location: String(j.location),
      status: j.status as JobRecord['status'], appliedAt: (j.applied_at as string) ?? null, interviewAt: (j.interview_at as string) ?? null, offer: String(j.offer ?? ''),
      resumeVersionId: (j.resume_version_id as string) ?? null, atsScore: j.ats_score === null ? null : Number(j.ats_score), notes: String(j.notes),
      intelligence: parse<JobIntelligence | null>(j.intelligence, null), createdAt: String(j.created_at), updatedAt: String(j.updated_at),
    };
  }

  private writeRequirements(jobId: string, intel: JobIntelligence | null | undefined) {
    this.db.run('DELETE FROM job_requirements WHERE job_id = ?', [jobId]);
    for (const k of intel?.keywords ?? []) {
      this.db.run('INSERT INTO job_requirements (job_id, term, category, importance, required, preferred, frequency) VALUES (?,?,?,?,?,?,?)', [jobId, k.term, k.category, k.importance, k.required ? 1 : 0, k.preferred ? 1 : 0, k.frequency]);
    }
  }

  async listJobs(): Promise<JobRecord[]> {
    return this.db.all<Row>('SELECT * FROM jobs ORDER BY updated_at DESC').map((j) => this.jobRecord(j));
  }

  async getJob(id: string): Promise<JobRecord> {
    const j = this.db.get<Row>('SELECT * FROM jobs WHERE id = ?', [id]);
    if (!j) throw notFound('Job');
    return this.jobRecord(j);
  }

  async createJob(input: JobInput): Promise<JobRecord> {
    if (input.resumeVersionId) this.versionRow(input.resumeVersionId);
    const ts = now();
    const id = randomUUID();
    this.db.transaction(() => {
      this.db.run(
        'INSERT INTO jobs (id, company, role, description, url, location, status, applied_at, interview_at, offer, resume_version_id, ats_score, notes, intelligence, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
        [id, input.company, input.role, input.description, input.url, input.location, input.status, input.appliedAt ?? null, input.interviewAt ?? null, input.offer ?? '', input.resumeVersionId ?? null, input.atsScore ?? null, input.notes, input.intelligence ? json(input.intelligence) : null, ts, ts],
      );
      this.writeRequirements(id, input.intelligence);
    });
    return this.getJob(id);
  }

  async updateJob(id: string, input: Partial<JobInput>): Promise<JobRecord> {
    await this.getJob(id);
    if (input.resumeVersionId) this.versionRow(input.resumeVersionId);
    const cols: Record<string, string> = { company: 'company', role: 'role', description: 'description', url: 'url', location: 'location', status: 'status', appliedAt: 'applied_at', interviewAt: 'interview_at', offer: 'offer', resumeVersionId: 'resume_version_id', atsScore: 'ats_score', notes: 'notes' };
    this.db.transaction(() => {
      for (const [k, col] of Object.entries(cols)) {
        const v = (input as Record<string, unknown>)[k];
        if (v !== undefined) this.db.run(`UPDATE jobs SET ${col} = ? WHERE id = ?`, [v as string | number | null, id]);
      }
      if (input.intelligence !== undefined) {
        this.db.run('UPDATE jobs SET intelligence = ? WHERE id = ?', [input.intelligence ? json(input.intelligence) : null, id]);
        this.writeRequirements(id, input.intelligence);
      }
      this.db.run('UPDATE jobs SET updated_at = ? WHERE id = ?', [now(), id]);
    });
    return this.getJob(id);
  }

  async deleteJob(id: string): Promise<void> {
    await this.getJob(id);
    this.db.run('DELETE FROM jobs WHERE id = ?', [id]);
  }

  // ---- analyses ----------------------------------------------------------------------------
  private analysisRecord(a: Row): AnalysisRecord {
    const report = parse<AnalysisReport>(a.report, {} as AnalysisReport);
    const statuses = new Map(this.db.all<Row>('SELECT key, status FROM suggestions WHERE analysis_id = ?', [a.id]).map((s) => [String(s.key), s.status as SuggestionStatus]));
    report.suggestions = (report.suggestions ?? []).map((s) => ({ ...s, status: statuses.get(s.id) ?? 'open' }));
    return {
      id: String(a.id), versionId: String(a.version_id), jobId: (a.job_id as string) ?? null, atsScore: Number(a.ats_score), contentScore: Number(a.content_score),
      matchScore: a.match_score === null ? null : Number(a.match_score), formattingScore: Number(a.formatting_score), overallScore: Number(a.overall_score),
      report, aiProvider: (a.ai_model as string) ?? null, createdAt: String(a.created_at),
    };
  }

  async createAnalysis(input: { versionId: string; jobId: string | null; report: AnalysisReport; aiProvider: string | null }): Promise<AnalysisRecord> {
    this.versionRow(input.versionId);
    if (input.jobId) await this.getJob(input.jobId);
    const id = randomUUID();
    const s = input.report.scores;
    this.db.transaction(() => {
      this.db.run(
        'INSERT INTO analyses (id, version_id, job_id, ats_score, content_score, match_score, formatting_score, overall_score, ready, report, ai_model, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
        [id, input.versionId, input.jobId, s.ats, s.contentQuality, s.jobMatch, s.formatting, s.overall, input.report.readiness?.ready ? 1 : 0, json(input.report), input.aiProvider, now()],
      );
      for (const sug of input.report.suggestions) this.db.run('INSERT OR IGNORE INTO suggestions (analysis_id, key, type, severity, title) VALUES (?,?,?,?,?)', [id, sug.id, sug.type, sug.severity, sug.title.slice(0, 300)]);
      this.db.run(`DELETE FROM analyses WHERE version_id = ? AND id NOT IN (SELECT id FROM analyses WHERE version_id = ? ORDER BY created_at DESC LIMIT ${ANALYSES_PER_VERSION})`, [input.versionId, input.versionId]);
    });
    return this.getAnalysis(id);
  }

  async getAnalysis(id: string): Promise<AnalysisRecord> {
    const a = this.db.get<Row>('SELECT * FROM analyses WHERE id = ?', [id]);
    if (!a) throw notFound('Analysis');
    return this.analysisRecord(a);
  }

  async listAnalyses(opts: { versionId?: string; limit?: number }): Promise<AnalysisSummary[]> {
    const limit = Math.min(opts.limit ?? 20, 200);
    const rows = this.db.all<Row>(
      `SELECT a.id, a.version_id, a.job_id, a.ats_score, a.overall_score, a.match_score, a.ready, a.created_at, v.name AS version_name, j.role AS job_role, j.company AS job_company
       FROM analyses a JOIN resume_versions v ON v.id = a.version_id LEFT JOIN jobs j ON j.id = a.job_id
       ${opts.versionId ? 'WHERE a.version_id = ?' : ''} ORDER BY a.created_at DESC LIMIT ${limit}`,
      opts.versionId ? [opts.versionId] : [],
    );
    return rows.map((a) => ({
      id: String(a.id), versionId: String(a.version_id), versionName: String(a.version_name), jobId: (a.job_id as string) ?? null,
      jobLabel: a.job_id ? [a.job_role, a.job_company].filter(Boolean).join(' · ') || null : null,
      atsScore: Number(a.ats_score), overallScore: Number(a.overall_score), matchScore: a.match_score === null ? null : Number(a.match_score), ready: Boolean(a.ready), createdAt: String(a.created_at),
    }));
  }

  async updateSuggestionStatuses(analysisId: string, decisions: Array<{ key: string; status: SuggestionStatus }>): Promise<void> {
    await this.getAnalysis(analysisId);
    this.db.transaction(() => {
      for (const d of decisions) this.db.run('UPDATE suggestions SET status = ? WHERE analysis_id = ? AND key = ?', [d.status, analysisId, d.key]);
    });
  }

  async countFixedSuggestions(): Promise<number> {
    return Number(this.db.get<Row>("SELECT count(*) AS n FROM suggestions WHERE status IN ('accepted','edited')")?.n ?? 0);
  }

  // ---- files ------------------------------------------------------------------------------------
  private filePath(storedName: string): string {
    // stored names are generated here (uuid + safe extension); never trust anything else
    const safe = path.basename(storedName).replace(/[^a-zA-Z0-9.-]/g, '');
    return path.join(this.paths.resumes, safe);
  }

  async saveFile(input: StoredFileInput): Promise<string> {
    const id = randomUUID();
    const ext = path.extname(input.fileName).toLowerCase().replace(/[^.a-z0-9]/g, '').slice(0, 6);
    const stored = `${id}${ext}`;
    writeFileSync(this.filePath(stored), input.buffer, { mode: 0o600 });
    this.db.run('INSERT INTO files (id, version_id, file_name, stored_name, mime_type, size_bytes, parse_report, created_at) VALUES (?,?,?,?,?,?,?,?)',
      [id, input.versionId ?? null, input.fileName.slice(0, 200), stored, input.mimeType, input.buffer.length, json(input.parseReport), now()]);
    return id;
  }

  async linkFile(fileId: string, versionId: string): Promise<void> {
    this.versionRow(versionId);
    this.db.run('UPDATE files SET version_id = ? WHERE id = ?', [versionId, fileId]);
  }

  // ---- privacy ------------------------------------------------------------------------------------
  async exportAllData(): Promise<unknown> {
    const versions = await Promise.all((await this.listVersions()).map((v) => this.getVersion(v.id)));
    return {
      exportedAt: now(),
      profile: await this.getProfile(),
      versions,
      jobs: await this.listJobs(),
      analyses: await this.listAnalyses({ limit: 200 }),
      files: this.db.all<Row>('SELECT id, version_id, file_name, mime_type, size_bytes, created_at FROM files'),
    };
  }

  async deleteAllData(): Promise<void> {
    this.db.transaction(() => {
      for (const t of ['suggestions', 'analyses', 'resume_history', 'files', 'experiences', 'education', 'projects', 'skills', 'certifications', 'achievements', 'publications', 'volunteering', 'resume_versions', 'resumes', 'job_requirements', 'jobs', 'ai_cache', 'ai_metrics']) this.db.run(`DELETE FROM ${t}`);
      this.db.run("UPDATE profile SET full_name = '', preferences = '{}' WHERE id = 1");
    });
    this.db.flushSync();
    for (const dir of [this.paths.resumes, this.paths.exports]) {
      if (!existsSync(dir)) continue;
      for (const f of readdirSync(dir)) rmSync(path.join(dir, f), { recursive: true, force: true });
    }
  }

  async storageInfo(): Promise<StorageInfo> {
    const n = (sql: string) => Number(this.db.get<Row>(sql)?.n ?? 0);
    const count = (dir: string) => (existsSync(dir) ? readdirSync(dir).length : 0);
    return {
      dataDir: this.paths.root,
      databaseBytes: this.db.sizeBytes(),
      resumes: n('SELECT count(*) AS n FROM resumes'),
      versions: n('SELECT count(*) AS n FROM resume_versions'),
      jobs: n('SELECT count(*) AS n FROM jobs'),
      applications: n('SELECT count(*) AS n FROM applications'),
      analyses: n('SELECT count(*) AS n FROM analyses'),
      storedFiles: count(this.paths.resumes),
      exportFiles: count(this.paths.exports),
    };
  }

  // ---- local AI cache & metrics -----------------------------------------------------------------------
  getCachedAI(key: string): unknown | undefined {
    const r = this.db.get<Row>('SELECT output FROM ai_cache WHERE key = ?', [key]);
    return r ? parse(r.output, undefined) : undefined;
  }

  putCachedAI(key: string, task: string, model: string, output: unknown): void {
    this.db.run('INSERT INTO ai_cache (key, task, model, output, created_at) VALUES (?,?,?,?,?) ON CONFLICT(key) DO UPDATE SET output = excluded.output, created_at = excluded.created_at', [key, task, model, json(output), now()]);
    this.db.run('DELETE FROM ai_cache WHERE key NOT IN (SELECT key FROM ai_cache ORDER BY created_at DESC LIMIT 500)');
  }

  recordAIMetric(model: string, task: string, ms: number, ok: boolean): void {
    this.db.run('INSERT INTO ai_metrics (model, task, ms, ok, created_at) VALUES (?,?,?,?,?)', [model, task, Math.round(ms), ok ? 1 : 0, now()]);
    this.db.run('DELETE FROM ai_metrics WHERE id NOT IN (SELECT id FROM ai_metrics ORDER BY id DESC LIMIT 1000)');
  }

  recentAIMetrics(model: string, limit = 20): Array<{ task: string; ms: number; ok: boolean }> {
    return this.db.all<Row>('SELECT task, ms, ok FROM ai_metrics WHERE model = ? ORDER BY id DESC LIMIT ?', [model, limit]).map((r) => ({ task: String(r.task), ms: Number(r.ms), ok: Boolean(r.ok) }));
  }
}
