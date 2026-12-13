# ResumeForge AI — Architecture

ResumeForge AI is an offline-first Windows desktop app with password-protected local accounts. Storage, parsing and scoring always run on the user's computer; AI runs locally by default, or — only if the user turns it on — at the online provider whose API key they add. This document explains how the pieces fit together.

## 1. Guiding principles

- **Local first.** The default AI runtime is Ollama on `127.0.0.1`; a non-loopback Ollama URL is refused at start-up (`assertLoopbackUrl`). Online providers are used only after the user opts in with consent and their own key, and there is never an automatic fallback from local to the cloud. No telemetry.
- **Deterministic scores.** ATS Readiness, Job Match and Resume Quality are calculated by transparent rules. The local AI writes suggestions and explanations; it never changes a score.
- **Truthful.** Nothing the user did not state is ever added. Every change carries a claim class and is re-verified before it is saved.
- **User approval.** Optimization proposes; the user approves. The master resume is never overwritten.
- **Works without AI.** If Ollama or a model is missing, every feature degrades to rule-based behaviour with a clear message.

## 2. Packages

| Package | Role |
| --- | --- |
| `shared/` | Pure TypeScript: resume schema, taxonomy, job analyzer, matcher, readiness engine, TruthGuard, render model, API types. Used by the core and the UI. |
| `server/` | The **local core**: Express 5 API on 127.0.0.1, SQLite storage (sql.js / WebAssembly), parsing, PDF/DOCX export, the AI service. `startCore()` boots it. |
| `client/` | React 19 UI (Vite, Tailwind 4, TanStack Query, Radix). Uses a hash router so it can be served as static files. |
| `desktop/` | Electron shell: starts the core in the main process, opens a sandboxed window, native Save dialogs, Windows installer (electron-builder, NSIS). |
| `e2e/` | Browser test of the whole UI against the real core with an Ollama stand-in. |

```
┌──────────────── Electron main process ────────────────┐
│ startCore({ dataDir: %APPDATA%\ResumeForge AI, token }) │
│   Express API + UI on http://127.0.0.1:<random port>   │
│   SQLite (sql.js) · parsing · export · AIService ──────┼──► Ollama 127.0.0.1:11434
│ IPC: save file · open allow-listed link · data folder  │
└───────────────▲───────────────────────────────────────┘
                │ preload (contextBridge): apiBase, token
┌───────────────┴──────────── Renderer (sandboxed) ─────┐
│ React UI — fetch(apiBase + /api/…, X-RF-Token)          │
└────────────────────────────────────────────────────────┘
```

## 3. Data model and storage

### 3.1 ResumeDocument

A versioned JSON document validated by `ResumeDocumentSchema` (zod): personal details, summary, and the sections Experience, Internships, Education, Skills, Projects, Research, Hackathons & Competitions, Open Source, Leadership, Certifications, Achievements, Publications, Volunteering and Relevant Coursework. Experience-shaped sections share one schema (`ENTRY_SECTIONS`), project-shaped ones another (`PROJECT_SECTIONS`; hackathons add event, date and result). `layout` holds the template, paper size, section order, hidden sections, margins and font. `provenance` maps a fragment (`section:itemId:field:index`) to its claim class.

### 3.2 Local accounts (`server/src/core/accounts.ts`)

Several people can use the desktop app on one PC. `accounts.json` in the data folder lists the accounts (name, avatar colour, created / last sign-in, scrypt password hash, hashed recovery code, failed-attempt counter). Each account has its own folder with the same layout as a single-user data folder:

```
<data>/accounts.json
<data>/accounts/<uuid>/data/database.sqlite   …/data/resumes/   …/data/exports/
```

- **Hashing:** scrypt (N=2^15, r=8, p=1, 64-byte key, 16-byte salt) for passwords and recovery codes; constant-time comparison. Recovery codes are 24 characters from an unambiguous alphabet (~120 bits), shown once, replaced on every password change or reset.
- **Lock-out:** 5 free attempts, then 30 s doubling up to 15 min; stored in `accounts.json`, so it survives restarts.
- **Sessions:** one account's data is open at a time (one database). Sign-in returns a random session token sent as `X-RF-Account` together with the per-launch app token; signing in again to the open account adds a session, signing in to another account closes the database and ends all sessions. Sign-out (lock) ends them too.
- **Switching:** `setAccountSwitchHook` opens the account's database (`storage.ts`) and resets the AI service (settings, keys, caches belong to the account).
- **Migration:** data from before accounts existed (`<data>/data/database.sqlite`) moves into the first account created.
- The web edition does not use accounts (`env().accounts = false`): it is single-user behind an access code.

### 3.3 SQLite database

`server/src/db` embeds SQLite compiled to WebAssembly (sql.js), so there is no native module to rebuild for Electron. The database lives at `<data>/accounts/<id>/data/database.sqlite` on the desktop (one per account) and `<data>/data/database.sqlite` in the web edition. Writes happen in memory and are flushed (debounced 120 ms) by writing a temp file and renaming it; the previous file is kept as `.bak`, and a corrupt file is moved aside and the backup restored. Tables (`schema.ts`, versioned migrations):

`profile`, `settings`, `resumes`, `resume_versions`, `experiences` (all experience-shaped sections), `education`, `projects` (all project-shaped sections), `skills` (incl. coursework), `certifications`, `achievements`, `publications`, `volunteering`, `resume_history`, `jobs` (+ application fields), `job_requirements`, `analyses`, `suggestions`, `files`, `ai_cache`, `ai_metrics`, and an `applications` view.

Folder layout (Windows: `%APPDATA%\ResumeForge AI\`):

```
accounts.json   accounts/<id>/data/database.sqlite   accounts/<id>/data/resumes/ (original uploads, uuid names)
accounts/<id>/data/exports/ (default Save folder)   data/.secret-key (only without DPAPI)   logs/resumeforge.log
```

### 3.4 Repository

`SqliteRepository` implements the `Repository` interface used by every service: document ⇄ tables, versions and history (30 snapshots per version), analyses (50 per version), jobs and applications, files (safe generated names, path-traversal-proof), privacy info, delete-all, AI cache (500 entries) and latency metrics.

## 4. Deterministic engine (`shared/src/engine`)

### 4.1 Taxonomy and matching

`taxonomy.ts` holds 240 canonical terms in categories (language, framework, data/AI, database, cloud, tool, methodology, certification, soft) with aliases. Matching rules:

- Symbol-aware boundaries so `C++`, `C#`, `.NET`, `Node.js` match correctly and `Java` does not match inside `JavaScript`.
- Case-sensitive aliases for words that are also English (`Go`, `REST`, `Excel`, `Swift`); single-letter languages (`C`, `R`) only in list context.
- Longest alias first, with span claiming, so `Power BI` wins over `BI` and `React Native` over `React`.
- Optional plural (`dashboard` → `dashboards`).

### 4.2 Job description analyzer

Splits the JD into sections (responsibilities / required / preferred / ignored boilerplate such as benefits), extracts role, company, seniority, experience range, education, keywords and their importance:

- `critical` — in the title or in a required section / "must" line
- `important` — in responsibilities or repeated
- `nice` — preferred / bonus / "a plus"

Domain phrases that are not in the taxonomy are mined as repeated 2–3-word n-grams. When AI enrichment is on, AI-found skills are merged **only if they literally appear in the JD**, and the merged intelligence is stored with the job so later scoring stays deterministic.

### 4.3 Resume analysis

- **Bullets:** weak opening phrase, action verb, metrics (percentages, multipliers, counts with units, currency incl. ₹/lakh/crore, durations; years excluded), length, first person, passive voice, technology named, near-duplicates (Jaccard on content tokens). Each bullet gets a 0–100 score.
- **Redundancy:** repeated opening verbs (≥3), repeated 3-word phrases, near-duplicate bullets, duplicate skills.
- **Length:** words → estimated pages; experience level from merged date ranges and education status; recommendation depends on level (one page expected for students/early career, two pages normal with experience); removable-content hints (high-school education, too many projects, long soft-skill lists, objective statements, references line).
- **Structure:** contact, summary, experience (optional for students), education, skills, projects (required when experience is absent).
- **Formatting:** combines file signals (columns, tables, text boxes, images, icon glyphs, header/footer contact, fonts, scanned) with document checks (emoji/private-use characters, contact info, date formats).

### 4.4 Matching

For each JD keyword the matcher scans located resume fragments and records evidence (`Experience → XYZ Technologies: "…"`). Match sub-scores:

- Keywords: importance-weighted coverage (critical ×3, important ×2, nice ×1)
- Skills: 75% hard-skill coverage + 25% share of matched skills demonstrated in experience/projects
- Experience: 40% years vs requirement, 40% responsibility coverage (best bullet overlap per responsibility), 20% title alignment
- Education: degree level and field
- Overall: skills 35%, keywords 30%, experience 25%, education 10%

### 4.5 Scoring and the ATS Readiness engine (`readiness.ts`, `scoring.ts`)

The ATS score **is** the ATS Readiness benchmark. Its weights are frozen (`Object.freeze`) and live in their own module; the optimizer imports nothing from it except the result.

```
ATS Readiness = parsing 20 + keywords 20 + relevance 15 + skills 15 + structure 10 + quality 10 + formatting 5 + completeness 5
```

| Category | Measurement |
| --- | --- |
| Parsing | text extractable 6, contact parseable 4, headings detectable 4, single-column reading order 3, nothing in images/text boxes 3; −2 per structure lost when the exported PDF is re-parsed. On the server this uses `validateGeneratedPdf` on a freshly rendered PDF. |
| Keywords | Σ importance weight (critical 3 / important 2 / nice 1) × evidence credit (demonstrated 1.0, implied by supporting technology 0.75, listed only 0.7, mentioned only 0.5, missing 0) ÷ Σ weights. ×0.85 when keyword stuffing is detected. |
| Relevance | 8 × responsibility coverage + 4 × title alignment + 3 × experience fit. In student mode for intern/entry jobs, two or more project/experience entries satisfy the experience requirement. |
| Skills | job-match skills sub-score (coverage, with extra credit for demonstrated skills). |
| Structure | core sections 6, order suited to the profile 2, parseable dates 2. |
| Quality | average bullet strength 5, share of quantified bullets 3, natural non-repetitive language 2. |
| Formatting / Completeness | formatting checks; summary, profile link, skills, education, ≥ 2 entries. |

`SUPPORTING_TERMS` (matcher) maps umbrella keywords to the technologies that evidence them (e.g. scikit-learn / PyTorch / XGBoost → Machine Learning; Express.js / FastAPI → REST APIs). Evidence is graded by where a term appears: a bullet in any experience- or project-shaped section (experience, internships, research, leadership, projects, hackathons, open source, volunteering) = demonstrated; skills, coursework or certifications = listed; summary or education = mentioned.

**Gate.** `ready = hasJob && score ≥ 80 && every critical check passes`. The nine critical checks are text, sections, contact, images, reading-order, critical-keywords (a critical hard skill is implied or mentioned but never stated), claims (any `needs-verification` / `unsupported` provenance on text still in the resume), pdf-text and parser. A score ≥ 80 with a failed check yields `action_required`. Without a job the status is `baseline`.

**Blockers** are generated from failed checks and from the gap in each category (missing keyword, weak evidence, state-explicitly, weak/unquantified bullets, uncovered responsibilities, formatting, structure, completeness, stuffing). Each has recoverable `points` and a `fix` mode (`auto`, `user-input`, `manual`), criticals first, then by points.

Other scores: Resume Quality (bullets 50%, summary 20%, redundancy 15%, length 15%, −20 for stuffing), Job Match (skills 35%, keywords 30%, experience 25%, education 10%), formatting, overall health (readiness 40%, quality 30%, match 30%; or 60/40 without a job).

**Never stated:** probabilities, pass rates, or rules of any specific employer's ATS. The job context line is always "Based on the job description provided for this … position."

### 4.5.1 Optimization loop with user approval (`server/src/services/readinessService.ts`)

```
evaluate(doc) = analyzeResume(doc, { job, exportValidation: validateGeneratedPdf(renderResumePdf(doc)) })
for pass in 1..3:
  stop if ready
  candidates = suggestions with a patch (+ local-AI bullet rewrites on pass 1, + fact-based summary)
  safe = candidates where truth = SUPPORTED, claimClass ∈ {verified, user-provided, derived},
         re-verified, skills only if evidenced AND relevant to this job, target not touched before
  greedily apply each safe patch to an in-memory copy; keep it only if readiness and quality do not drop
  re-score the pass on a newly exported PDF; revert the whole pass if it scored lower
preview (default): return every proposed change + projected before/after — nothing is saved
```

`POST /api/readiness/optimize` (preview) proposes; the user ticks the changes they approve; `POST /api/readiness/apply` applies **only** those. The server re-verifies every approved change (claim class, TruthGuard, `expected` text still present) and skips anything stale or forged, then saves: master → a new tailored version `"<Company> — <Role>"` linked to the job; tailored → in place with a history snapshot. The master resume is never overwritten (the line-by-line optimizer enforces the same rule). The response has before/after headline scores, per-category deltas, the pass log, applied and skipped changes, remaining blockers and smart questions.

### 4.5.2 Smart questions and project optimization (`projects.ts`)

`analyzeProjects` scores each project on seven facets (problem, solution, technology, complexity, contribution, result, scale) and asks a domain-specific question when result or scale is missing. `bulletQuestions` covers unquantified bullets. Each question offers fact fields (dataset size, accuracy, F1, processing time, users, time saved, performance, other). `composeWithFacts` rebuilds the bullet from the user's own answers only; the added phrase is passed to TruthGuard as context and the change is recorded as `user-provided`.

### 4.5.3 Career intelligence (`career.ts`)

Aggregates the hard-skill and certification keywords of every saved job, computes the share of jobs requiring each one, grades the resume's evidence for each, and reports strengths, gaps and the most frequent missing skill with a general learning path (clearly labeled as not coming from any posting).

### 4.6 Suggestions

`buildRuleSuggestions` turns findings into `Suggestion`s with `what / why / how`, severity, target, optional `original → suggested`, `truthStatus` and an optional machine-applicable `patch` (`replace_text`, `set_summary`, `add_skills`, `remove_skills`). Ids are stable hashes so statuses survive re-analysis. Notable rules:

- Skills found in experience/projects but missing from the Skills section → `add_skills`, `SUPPORTED` (the evidence exists).
- Missing JD keywords → information only, `UNSUPPORTED`, no patch: "Add it only if you have relevant experience."
- Weak openings → conservative rule rewrite of the user's own words (e.g. "Responsible for maintaining X" → "Maintained X"), run through TruthGuard.

### 4.7 Measured impact and the fix plan (`impact.ts`)

`measureImpact(doc, report)` gives every recommendation a measured effect instead of a guessed one:

- A suggestion with a patch is applied to a copy of the resume and the copy is analysed again with the same job, export validation and student mode. `impact = {ats, quality, match, overall, unlocksReady}` is the difference; `overall` uses the score before rounding (`preciseOverall`), so a one-point quality gain shows as +0.3 instead of disappearing in rounding. A patch that would lower the scores loses its patch and becomes advice.
- A missing job keyword is simulated as an added skill and marked `potential` ("only if you really have it"); it never gets a patch.
- `priorityOf` ranks by measured gain, then severity; potential gains count half and their severity weight is reduced, so changes the user can make from what the resume already says come first.
- `buildFixPlan` applies the auto-applicable verified fixes greedily (biggest gain first), re-scores after each, and keeps a step only if no score goes down and the overall rises. The plan shows the scores after each step and at the end, plus the top potential gains.

The same `impactBetween` helper measures AI rewrites in the optimizer and the AI review, so every number the UI shows has the same meaning.

## 5. TruthGuard (`shared/src/engine/truth.ts`)

Input: original text, suggestion, the same item's context, the whole resume. Checks, from strictest:

| Check | Result |
| --- | --- |
| A number in the suggestion that appears nowhere in the resume | UNSUPPORTED |
| A skill/tool (taxonomy term) the user never listed anywhere | UNSUPPORTED |
| A skill the user lists elsewhere but not in this item | INFERRED ("confirm you used it here") |
| Scope/leadership language not in the original (led, managed, team of, architected, production, at scale…) | INFERRED |
| Outcome phrasing not in the original (resulting in, improving, reducing…) | INFERRED |
| Capitalised names not found in the resume (possible invented company/product) | INFERRED |

The final status is the **stricter** of TruthGuard's result and the model's self-assessment. Policy:

- `SUPPORTED` — may be accepted in bulk ("Accept all supported").
- `INFERRED` — requires an explicit "I verified — accept".
- `UNSUPPORTED` — shown with reasons, never applicable. `/optimize/apply` and `/readiness/apply` re-run TruthGuard on every accepted text patch and re-checks that skills to add are evidenced, so a forged client request cannot bypass it (covered by a test).
- A user's own edited wording is applied as written: the user is the source of truth about their experience.

The parser has a related guard: `appearsInSource` drops any AI-extracted value that does not occur in the uploaded file.

## 6. AI layer (`server/src/ai`)

Two providers sit behind one `AIService.generate(task, input)` call. **Local** (Ollama, the default) keeps everything on the computer. **Online** (any supported provider, with the user's own API key) is opt-in, needs explicit consent, and is the only kind of AI in the web edition. Both use the same tasks, prompts, JSON schemas, zod validation, retry and verification.

### 6.1 Local (Ollama)

```
UI ──► routes ──► services ──► AIService.generate(task, input)
                                   │ cache (sha256 of task/model/settings/prompt)
                                   │ choose model (hardware + installed models + settings)
                                   │ unload other models (never two in memory)
                                   └► runTask ─► OllamaClient.chat (127.0.0.1 only)
                                        schema-constrained JSON → zod → retry once
                                   primary fails → unload it → retry on lightweight → notice
                                   both fail → typed error → rule-based fallback in the service
```

- **Models:** primary Qwen3 4B (`qwen3:4b`), lightweight Qwen2.5 1.5B (`qwen2.5:1.5b`), configurable in Settings. Models are downloaded through Ollama's `/api/pull` only when the user clicks Download (progress streamed to the UI).
- **Model choice (`chooseModel`, pure and unit-tested):** primary when a dedicated GPU has ≥ 5 GB VRAM, or on a strong CPU (16 GB RAM, 8 threads, 6 GB free) if the user allows it; lightweight otherwise, when only it is installed, in Lightweight mode, for 10 minutes after a primary failure, or when the primary's median latency exceeds 60 s. Low memory (< 8 GB total or < 2.5 GB free) reduces the context window to 4096 tokens.
- **Hardware detection (`hardware.ts`):** `nvidia-smi` for NVIDIA cards; on Windows, PowerShell reads `Win32_VideoController` plus the driver's 64-bit `HardwareInformation.qwMemorySize` (the WMI value caps at 4 GB). Integrated GPUs are recognised and never counted as acceleration. Ollama's `/api/ps` `size_vram` confirms whether the model actually runs on the GPU.
- **Ollama management:** detects the official Windows install (`%LOCALAPPDATA%\Programs\Ollama\ollama.exe`) or PATH, can start `ollama serve`, and never downloads or installs executables. The setup wizard links to the official download page in the user's browser.
- **Prompts:** compact, each with a JSON shape, the truthfulness policy, and the untrusted-data notice. Resume and job text are wrapped in tags (`asData`) that the content cannot close. Long job descriptions are condensed (`condenseJobDescription`, 7 000 chars) by dropping boilerplate first. Qwen3 runs with `think: false`.
- **Tasks (`tasks.ts`):** `resumeParser`, `jobParser`, `bulletImprover`, `optimizationEngine` (5 bullets per call, max 15), `summaryGenerator`, `evidenceMatcher` (semantic evidence; citations must reference fragments that exist), `resumeReview` (suggestions that introduce numbers not in the resume are dropped; missing keywords are limited to real job keywords the engine also found missing), `healthCheck`.
- **Errors:** `not_installed`, `not_running`, `model_missing`, `load_failed`, `insufficient_memory`, `timeout`, `malformed_output` — each mapped to a plain-language message, never a stack trace.

### 6.2 Online mode (`providers/`)

```
AIService.generate ──► provider = cloud? ──► generateOnline(account's active connection)
                         │  redactContactDetails(prompt)  (email / phone / profile links → [EMAIL_1] …)
                         │  createCloudClient(provider, key).generate(…)
                         │     openai wire     POST {base}/chat/completions        (OpenAI, Groq, Mistral, OpenRouter, DeepSeek,
                         │                                                          xAI, Together, Cohere compat, Fireworks, Cerebras, custom)
                         │     anthropic wire  POST /v1/messages  output_config.format = json_schema
                         │     gemini wire     POST /v1beta/models/{m}:generateContent  (AQ. keys: OpenAI-compatible endpoint)
                         │     perplexity wire POST /v1/responses
                         │  unsupported parameter (json schema, temperature, token field) → retry without it
                         │  restore placeholders locally → zod → retry once
                         └► fails? ─► Local AI if installed and running (notice "… Local AI was used instead.")
```

- **Key detection (`registry.ts`, `detectCandidates`):** distinctive prefixes map to one provider (`sk-ant-`, `sk-or-`, `gsk_`, `xai-`, `pplx-`, `csk-`, `fw_`, `tgp_`, `AIza`/`AQ.`, OpenAI's `sk-proj-`/`sk-svcacct-`/`sk-admin-` or the `T3BlbkFJ` marker, DeepSeek's `sk-` + 32 lowercase characters). Keys without a prefix (32 / 40 alphanumeric, 64 hex) get a short candidate list (Mistral, Cohere, Together).
- **Verification (`verify.ts`):** each candidate's model list (or key-info endpoint: OpenRouter `/key`, xAI `/api-key`; Perplexity a tiny request, because its model list needs no key) is called in turn until one accepts the key; a prefixed key is only ever sent to its own provider. 401/403 = rejected, 402/429 = valid but no credit / rate limited. The list is filtered to chat models and a fast, low-cost default is picked by provider-specific preference rules.
- **Storage:** keys are stored per account, encrypted (`os1:` DPAPI via Electron `safeStorage`, otherwise `v1:` AES-256-GCM with `data/.secret-key`), with the verified model list and default model. The UI only ever receives `…abcd`. `GEMINI_API_KEY` in the environment provides a server-wide Gemini key for the web edition.
- **Only allowed fallback:** Online → Local. A request that carries a document does not fall back.
- **Resume import:** the AI never reads or writes resume text. With "Use AI to help import" on (off by default), it only classifies what the rules left open (which header part is the job title, what an unknown heading is). The importer rebuilds the document from those labels, and the result must pass the fidelity guard (no new words, no lower coverage) or the rule-based result is kept.
- **Errors:** `online_not_configured`, `online_auth`, `online_quota`, `online_unreachable`, `online_blocked`, `model_missing`, plus `timeout` and `malformed_output`, each with a plain-language message naming the provider.
- **Cache:** the AI cache key includes provider and model, so answers from different providers never mix.

## 7. Parsing pipeline (`server/src/parsing`)

1. `detectFileType` — magic bytes (`%PDF-`, ZIP with `word/document.xml`, UTF-8 text); legacy `.doc` and other types are rejected.
2. Extraction
   - **PDF (`pdf.ts`, `pdfjs-dist`, font evaluation disabled)** rebuilds the page layout from positioned text items:
     1. Rotated text is skipped; letter-spaced headings (`E X P E R I E N C E`) are collapsed; lone private-use or control glyphs used as bullets become `•`.
     2. `findGutter` looks for a vertical band with no text across most of the page height. If found, the page is read column by column (left, then right; a narrow sidebar on either side works). If not, a date column on the right is kept on the same row as its entry ("timeline" rows).
     3. `pageLines` groups items into lines by baseline; gaps wider than a few characters become a 3-space field separator, so `Role   Company   Dates` stays parseable. Bold is detected from font names.
     4. Repeated header/footer text and page numbers are removed across pages; contact details found there are kept.
     5. `joinWrappedLines` joins wrapped bullets and paragraphs by geometry (indent, line spacing, no bullet glyph, lowercase continuation) and removes end-of-line hyphenation.
     6. Signals: columns, images, icon fonts, private-use glyphs, decorative fonts, image-only pages, Type3 fonts.
   - **DOCX** (`mammoth` for text with list bullets + raw XML via `jszip`): tabs and table cells become the same 3-space field separator; tables, text boxes, images, section columns, header/footer text (prepended, flagged), fonts, symbol characters.
3. `parseResumeText` (`heuristicParser.ts`)
   - `normaliseLines` joins lines that end or start with a connector (`at`, `|`, `–`, `,`), and puts a dash between two adjacent dates.
   - Heading dictionary (with non-standard heading detection), contact block (also a "Contact" section), name joined when split over two lines, location taken from the rest of the contact line.
   - Section parsers for experience (`Role | Company | Place` headers, lookahead for the date line), education, skills (label-aware bucketing; a "Languages:" label inside Skills means programming languages), projects (title / tech line / bullets, also without bullet glyphs), certifications, achievements, publications, volunteering.
4. **Quality (`quality.ts`)** — `assessParse` scores the result 0–100 and lists issues (no name or contact, no sections, entries without dates or titles, bullets glued together, text left over, multi-column layout).
5. **AI refinement (optional)**
   - Local or Online text refinement: the model receives the text and the rule-based draft. `verifyParsed` drops every value that is not present in the source text; `mergeParses` then merges field by field, taking each group of sections (entries, projects) from one source so entries cannot be duplicated.
   - **Gemini PDF re-read (Online mode, `geminiPdfFallback`):** when the local score is below 80, or the user clicks *Re-read the PDF with Gemini*, the PDF itself is sent (`inlineData`) with the draft. The answer goes through the same `verifyParsed` against the locally extracted text and the same merge.
   - The response says how it was read: `parsedBy = rules | local-ai | gemini | gemini-pdf`, plus the quality score and issues.
6. The client shows the parsed result for correction, how it was read, the quality issues and the original file's formatting report.

The parsing corpus (`server/test/fixtures/resumes/`, generated by `generate.py`) has one fictional resume in eight layouts and eleven files: Jake's LaTeX template, two-column LaTeX, a two-page Type3-font LaTeX PDF, Word with tabs, Word with a table, a Google Docs export (each of these three as PDF and DOCX), a Canva-style left sidebar and a right sidebar. `parsing-corpus.test.ts` asserts every field for every layout with the rule-based parser alone.

## 8. Rendering and export

`shared/src/render.ts` converts a document into a template-independent model (header, sections, entries, key-value rows, bullet lists). The HTML preview, `pdfkit` exporter and `docx` exporter all render that model, so content and order are identical.

PDF rules: standard fonts, real text, single column, logical order, no images/tables/icons, contact line wrapped between items (never inside an email/URL). After generation, `validateGeneratedPdf` re-extracts the PDF with the same code used for uploads and checks: selectable text, name and email readable, every heading present in order, no images, single column, and a round-trip parse of roles and skills. The result is returned in the `X-ATS-Validation` header and shown in the UI.

DOCX uses real paragraphs, a native bullet numbering definition and a right-aligned tab stop for dates (no tables).


Exports are fetched by the UI and saved through the native Save dialog (default folder `data/exports`). A PDF that fails re-validation is not saved silently: the user sees "The exported PDF may not be ATS-safe. Fix formatting before downloading." with the failed checks.

## 9. Frontend (`client/`)

- **Windows 11 shell:** the Electron window is frameless (`titleBarStyle: 'hidden'`) with `titleBarOverlay`, so Windows draws the real minimize / maximize / close buttons (with Snap layouts) over the app's own title bar (`TitleBar.tsx`: back button, app name, Ctrl+K search box, AI status, account menu; the whole bar is a drag region). On Windows 11 22H2+ the window uses the Mica material (`backgroundMaterial: 'mica'`) and the page background is transparent; the Windows accent colour is passed in and followed live; the caption-button colours follow the app theme (`rf:set-theme` IPC). No menu bar in production builds.
- **Navigation:** a Fluent NavigationView (`AppShell.tsx`) with grouped items (Home · Resumes · Improve · Career · Help/Settings), a sliding selection pill, collapsible to an icon rail (remembered) and a flyout on narrow windows; the page sits on a rounded content layer that scrolls on its own. Page changes fade and rise in (framer-motion); Alt+← goes back.
- **Command palette (Ctrl+K):** pages, actions (new resume, import, theme, lock, switch account), resumes and saved jobs, fully keyboard-driven.
- **Lock screen (`LockScreen.tsx`):** Windows-style sign-in with clock, account tiles, password box, recovery and account creation; shown whenever no account is signed in. Ctrl+L locks; auto-lock after inactivity.
- **Settings:** Windows 11 Settings layout — category list on the left, setting cards (row / expander) on the right: Account, Personal, Appearance, AI & API keys, Hardware, Privacy & data, Resume defaults, About.
- First run (per account) shows the setup wizard (welcome, system check, choose AI, model download, test) in an installer-style layout.
- `lib/bridge.ts` reads `window.resumeforge` (from the Electron preload) for the core address, token, Save dialog and allow-listed links; `lib/app.tsx` loads config/profile and polls the local AI status (every 20 s, every 3 s during a download).
- **Data consistency:** the builder route is keyed by resume id, so switching resumes remounts the editor. The editor loads a fresh server copy, saves only the document it loaded (`loadedFor` guard), and writes the saved document back into the query cache. Pages that take `?resume=` or `?job=` reset their state when the query changes. Queries are stale after 2 s, and deleting all data clears every cached query.
- **Editions:** `config.edition` is `desktop` or `web`. The web edition shows the access-code page until a session exists, uses the online-provider setup steps instead of the Ollama ones, and hides accounts, hardware and data-folder controls.
- **Recommendations UI:** suggestion cards show their measured effect (`ImpactChips`); the ATS Analyzer and analysis pages show the fix plan (`FixPlanCard`) and the highest-impact changes; the AI review shows line-by-line edits with before/after and their measured effect.
- AI is called only on explicit actions — never on keystrokes. The live analysis in the builder uses the deterministic engine in the browser.
- **Learn More prompts (`lib/prompts.ts`):** ready-made prompts for ATS issues, missing skills, bullets, projects, interviews and career roadmaps. Personal details are replaced with `[NAME]`, `[EMAIL]`, `[PHONE]`, `[LOCATION]`, `[LINK]` unless the user turns that off. The app copies the text to the clipboard; it never sends it anywhere.
- Accessibility: labelled controls (labels are linked automatically), focus rings, text labels for every score, keyboard section reordering. Light and dark themes.

## 10. Security

| Threat | Mitigation |
| --- | --- |
| Other programs or web pages calling the local API | Bound to 127.0.0.1; per-launch random token (`X-RF-Token`) required on every `/api` route; Host header must be loopback (DNS rebinding); cross-origin requests refused unless same-origin or an allow-listed dev origin. |
| Renderer compromise | `contextIsolation`, `sandbox`, no Node integration, CSP (`default-src 'self'`), navigation and new windows blocked, permission requests denied, every renderer request outside the core cancelled. IPC handlers validate input; Save writes only where the user chose; `openExternal` is allow-listed (ollama.com, chatgpt.com and each provider's API-key page). |
| Malicious uploads | Magic-byte type detection, size limit (8 MB), parsing as data only, sanitised text, files stored under generated names in the data folder, never executed. |
| Prompt injection in resumes/JDs | Untrusted-data notice in every prompt, tag wrapping, constrained JSON output, schema validation, TruthGuard on every rewrite, and a user-visible warning when a file contains instruction-like text. |
| API key theft | Encrypted at rest per account (DPAPI on Windows, otherwise AES-256-GCM with a 0600 key file), never returned to the UI or logged, sent only to the provider it belongs to (HTTPS; a custom server must be https or on this computer; redirects refused). |
| Another person on the same PC | Local accounts: scrypt hashes, increasing lock-out, hashed one-time recovery codes, per-account folders and databases, only the signed-in account's database is open, every request needs that account's session, auto-lock. (Not disk encryption: use Windows accounts / BitLocker against someone with file access.) |
| Unintended cloud use | Online mode is off by default, needs explicit consent, and is shown in the header and sidebar. Local AI never falls back to the cloud. Contact details are replaced with placeholders before prompt text leaves the computer. |
| Web edition access | Access code (constant-time compare, 10 attempts per 15 minutes per IP) issues an HMAC-signed 30-day session token; every `/api` route needs it. Host allow-list (`RF_PUBLIC_HOSTS`), same-origin check, HSTS. The server refuses to start without an access code. |
| Fabricated content | TruthGuard + claim classes + server-side re-verification before any save. |

## 11. Extending

- **New AI task:** add it to `server/src/ai/tasks.ts` with a zod schema and call it through `ai().generate()` from a service. Verify output against the resume before showing or saving it.
- **New section:** extend `ResumeDocumentSchema`, `SECTION_KEYS`, `ITEM_LABELS`, the render model, the editor and `sqliteRepository` (`writeDocument` / `readDocument`); add a migration if a new column is needed.
- **New readiness check:** add a `CriticalCheck` in `schema/analysis.ts` and `evaluateReadiness`, with a test proving the gate fails when it fails. The optimizer must never read or change weights.
