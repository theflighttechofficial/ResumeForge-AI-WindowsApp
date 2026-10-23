/**
 * Local SQLite schema. Migrations run in order, once, inside a transaction.
 * Resume content is normalised (one table per section) — the JSON document the
 * app works with is assembled from these rows by the repository.
 */
export const MIGRATIONS: Array<{ version: number; sql: string }> = [
  {
    version: 1,
    sql: `
CREATE TABLE profile (
  id          INTEGER PRIMARY KEY CHECK (id = 1),
  full_name   TEXT NOT NULL DEFAULT '',
  preferences TEXT NOT NULL DEFAULT '{}',
  created_at  TEXT NOT NULL
);

CREATE TABLE settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE resumes (
  id         TEXT PRIMARY KEY,
  title      TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE jobs (
  id                TEXT PRIMARY KEY,
  company           TEXT NOT NULL DEFAULT '',
  role              TEXT NOT NULL DEFAULT '',
  description       TEXT NOT NULL DEFAULT '',
  url               TEXT NOT NULL DEFAULT '',
  location          TEXT NOT NULL DEFAULT '',
  status            TEXT NOT NULL DEFAULT 'saved' CHECK (status IN ('saved','applied','online_assessment','interview','offer','rejected')),
  applied_at        TEXT,
  interview_at      TEXT,
  offer             TEXT NOT NULL DEFAULT '',
  resume_version_id TEXT REFERENCES resume_versions(id) ON DELETE SET NULL,
  ats_score         INTEGER,
  notes             TEXT NOT NULL DEFAULT '',
  intelligence      TEXT,
  created_at        TEXT NOT NULL,
  updated_at        TEXT NOT NULL
);

CREATE TABLE job_requirements (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  job_id     TEXT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  term       TEXT NOT NULL,
  category   TEXT NOT NULL,
  importance TEXT NOT NULL CHECK (importance IN ('critical','important','nice')),
  required   INTEGER NOT NULL DEFAULT 0,
  preferred  INTEGER NOT NULL DEFAULT 0,
  frequency  INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX job_requirements_job ON job_requirements(job_id);
CREATE INDEX job_requirements_term ON job_requirements(term);

CREATE TABLE resume_versions (
  id                TEXT PRIMARY KEY,
  resume_id         TEXT NOT NULL REFERENCES resumes(id) ON DELETE CASCADE,
  name              TEXT NOT NULL,
  is_master         INTEGER NOT NULL DEFAULT 0,
  parent_version_id TEXT REFERENCES resume_versions(id) ON DELETE SET NULL,
  job_id            TEXT REFERENCES jobs(id) ON DELETE SET NULL,
  source            TEXT NOT NULL DEFAULT 'builder',
  template          TEXT NOT NULL DEFAULT 'classic',
  paper             TEXT NOT NULL DEFAULT 'A4',
  margins           TEXT NOT NULL DEFAULT 'normal',
  font              TEXT NOT NULL DEFAULT 'template',
  section_order     TEXT NOT NULL DEFAULT '[]',
  hidden_sections   TEXT NOT NULL DEFAULT '[]',
  full_name         TEXT NOT NULL DEFAULT '',
  headline          TEXT NOT NULL DEFAULT '',
  email             TEXT NOT NULL DEFAULT '',
  phone             TEXT NOT NULL DEFAULT '',
  location          TEXT NOT NULL DEFAULT '',
  linkedin          TEXT NOT NULL DEFAULT '',
  github            TEXT NOT NULL DEFAULT '',
  portfolio         TEXT NOT NULL DEFAULT '',
  summary           TEXT NOT NULL DEFAULT '',
  provenance        TEXT NOT NULL DEFAULT '{}',
  latest_score      INTEGER,
  last_analyzed_at  TEXT,
  created_at        TEXT NOT NULL,
  updated_at        TEXT NOT NULL
);
CREATE INDEX resume_versions_resume ON resume_versions(resume_id);

-- Experience-shaped sections: experience, internships, research, leadership
CREATE TABLE experiences (
  version_id TEXT NOT NULL REFERENCES resume_versions(id) ON DELETE CASCADE,
  section    TEXT NOT NULL CHECK (section IN ('experience','internships','research','leadership')),
  client_id  TEXT NOT NULL,
  position   INTEGER NOT NULL,
  company    TEXT NOT NULL DEFAULT '',
  role       TEXT NOT NULL DEFAULT '',
  location   TEXT NOT NULL DEFAULT '',
  start_date TEXT NOT NULL DEFAULT '',
  end_date   TEXT NOT NULL DEFAULT '',
  is_current INTEGER NOT NULL DEFAULT 0,
  bullets    TEXT NOT NULL DEFAULT '[]',
  PRIMARY KEY (version_id, section, client_id)
);

CREATE TABLE education (
  version_id  TEXT NOT NULL REFERENCES resume_versions(id) ON DELETE CASCADE,
  client_id   TEXT NOT NULL,
  position    INTEGER NOT NULL,
  institution TEXT NOT NULL DEFAULT '',
  degree      TEXT NOT NULL DEFAULT '',
  field       TEXT NOT NULL DEFAULT '',
  location    TEXT NOT NULL DEFAULT '',
  start_date  TEXT NOT NULL DEFAULT '',
  end_date    TEXT NOT NULL DEFAULT '',
  gpa         TEXT NOT NULL DEFAULT '',
  details     TEXT NOT NULL DEFAULT '[]',
  PRIMARY KEY (version_id, client_id)
);

-- Project-shaped sections: projects, hackathons, openSource
CREATE TABLE projects (
  version_id   TEXT NOT NULL REFERENCES resume_versions(id) ON DELETE CASCADE,
  section      TEXT NOT NULL CHECK (section IN ('projects','hackathons','openSource')),
  client_id    TEXT NOT NULL,
  position     INTEGER NOT NULL,
  name         TEXT NOT NULL DEFAULT '',
  description  TEXT NOT NULL DEFAULT '',
  technologies TEXT NOT NULL DEFAULT '[]',
  link         TEXT NOT NULL DEFAULT '',
  bullets      TEXT NOT NULL DEFAULT '[]',
  event        TEXT NOT NULL DEFAULT '',
  event_date   TEXT NOT NULL DEFAULT '',
  result       TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (version_id, section, client_id)
);

CREATE TABLE skills (
  version_id TEXT NOT NULL REFERENCES resume_versions(id) ON DELETE CASCADE,
  category   TEXT NOT NULL CHECK (category IN ('technical','tools','softSkills','coursework')),
  position   INTEGER NOT NULL,
  name       TEXT NOT NULL,
  PRIMARY KEY (version_id, category, position)
);

CREATE TABLE certifications (
  version_id  TEXT NOT NULL REFERENCES resume_versions(id) ON DELETE CASCADE,
  client_id   TEXT NOT NULL,
  position    INTEGER NOT NULL,
  name        TEXT NOT NULL DEFAULT '',
  issuer      TEXT NOT NULL DEFAULT '',
  issued_date TEXT NOT NULL DEFAULT '',
  url         TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (version_id, client_id)
);

CREATE TABLE achievements (
  version_id TEXT NOT NULL REFERENCES resume_versions(id) ON DELETE CASCADE,
  client_id  TEXT NOT NULL,
  position   INTEGER NOT NULL,
  text       TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (version_id, client_id)
);

CREATE TABLE publications (
  version_id     TEXT NOT NULL REFERENCES resume_versions(id) ON DELETE CASCADE,
  client_id      TEXT NOT NULL,
  position       INTEGER NOT NULL,
  title          TEXT NOT NULL DEFAULT '',
  venue          TEXT NOT NULL DEFAULT '',
  authors        TEXT NOT NULL DEFAULT '',
  published_date TEXT NOT NULL DEFAULT '',
  url            TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (version_id, client_id)
);

CREATE TABLE volunteering (
  version_id   TEXT NOT NULL REFERENCES resume_versions(id) ON DELETE CASCADE,
  client_id    TEXT NOT NULL,
  position     INTEGER NOT NULL,
  organization TEXT NOT NULL DEFAULT '',
  role         TEXT NOT NULL DEFAULT '',
  start_date   TEXT NOT NULL DEFAULT '',
  end_date     TEXT NOT NULL DEFAULT '',
  bullets      TEXT NOT NULL DEFAULT '[]',
  PRIMARY KEY (version_id, client_id)
);

CREATE TABLE resume_history (
  id         TEXT PRIMARY KEY,
  version_id TEXT NOT NULL REFERENCES resume_versions(id) ON DELETE CASCADE,
  reason     TEXT NOT NULL,
  snapshot   TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX resume_history_version ON resume_history(version_id, created_at);

CREATE TABLE analyses (
  id               TEXT PRIMARY KEY,
  version_id       TEXT NOT NULL REFERENCES resume_versions(id) ON DELETE CASCADE,
  job_id           TEXT REFERENCES jobs(id) ON DELETE SET NULL,
  ats_score        INTEGER NOT NULL,
  content_score    INTEGER NOT NULL,
  match_score      INTEGER,
  formatting_score INTEGER NOT NULL,
  overall_score    INTEGER NOT NULL,
  ready            INTEGER NOT NULL DEFAULT 0,
  report           TEXT NOT NULL,
  ai_model         TEXT,
  created_at       TEXT NOT NULL
);
CREATE INDEX analyses_version ON analyses(version_id, created_at);

CREATE TABLE suggestions (
  analysis_id TEXT NOT NULL REFERENCES analyses(id) ON DELETE CASCADE,
  key         TEXT NOT NULL,
  type        TEXT NOT NULL,
  severity    TEXT NOT NULL,
  title       TEXT NOT NULL,
  status      TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','accepted','rejected','edited')),
  PRIMARY KEY (analysis_id, key)
);

CREATE TABLE files (
  id           TEXT PRIMARY KEY,
  version_id   TEXT REFERENCES resume_versions(id) ON DELETE SET NULL,
  file_name    TEXT NOT NULL,
  stored_name  TEXT NOT NULL,
  mime_type    TEXT NOT NULL,
  size_bytes   INTEGER NOT NULL,
  parse_report TEXT,
  created_at   TEXT NOT NULL
);

-- Local AI: cached results for unchanged inputs, and per-request latency (model routing)
CREATE TABLE ai_cache (
  key        TEXT PRIMARY KEY,
  task       TEXT NOT NULL,
  model      TEXT NOT NULL,
  output     TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE ai_metrics (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  model      TEXT NOT NULL,
  task       TEXT NOT NULL,
  ms         INTEGER NOT NULL,
  ok         INTEGER NOT NULL,
  created_at TEXT NOT NULL
);

-- Application tracker view: every job you have acted on
CREATE VIEW applications AS
  SELECT id, company, role, resume_version_id, applied_at, status, interview_at, offer, notes, updated_at
  FROM jobs WHERE status <> 'saved';
`,
  },
];
