# ResumeForge AI

<p align="center">
  <img src="client/public/favicon.svg" alt="ResumeForge AI logo" width="72" height="72" />
</p>

<p align="center"><strong>Check and tailor your resume for applicant tracking systems (ATS) on your own PC, with a local AI that never sends your data anywhere.</strong></p>

<p align="center">
  <a href="https://github.com/theflighttechofficial/ResumeForge-AI-WindowsApp/releases/latest"><b>⬇ Download for Windows</b></a>
  &nbsp;·&nbsp;
  <a href="https://render.com/deploy?repo=https://github.com/theflighttechofficial/ResumeForge-AI-WindowsApp"><b>☁ Deploy the web edition on Render</b></a>
  &nbsp;·&nbsp;
  <a href="#run-with-docker"><b>🐳 Run with Docker</b></a>
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-informational?style=flat-square" alt="MIT license" /></a>
  <img src="https://img.shields.io/badge/Windows-10%20%7C%2011-0078D4?style=flat-square" alt="Windows 10 and 11" />
  <img src="https://img.shields.io/badge/local%20AI-Ollama-blue?style=flat-square" alt="Local AI with Ollama" />
</p>

<p align="center">
  <img src="docs/screenshots/ats-analyzer.png" alt="ATS Analyzer showing the score breakdown and fix plan" width="860" />
</p>

## Try it

**Windows app** (no account, no sign-in):

1. Download `ResumeForgeAI-Setup.exe` from [Releases](https://github.com/theflighttechofficial/ResumeForge-AI-WindowsApp/releases/latest) and run it.
2. Import your resume (PDF or DOCX) or load the sample resume.
3. Open **ATS Analyzer**, paste a job description and click **Check ATS Readiness**.

AI features need [Ollama](https://ollama.com/download/windows); the setup wizard installs the right model for your hardware. Scoring, parsing, the writing check and interview prep work without it.

**Web edition** — self-host it in one click:

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/theflighttechofficial/ResumeForge-AI-WindowsApp)

Or with Docker, see [Run with Docker](#run-with-docker).

## What it does

- **ATS score with a fix plan.** A 100-point score in 8 categories, computed by rules, not by an AI. Each suggested fix shows how many points it adds.
- **Job matching.** Compares your resume with a job description and lists the missing keywords you can honestly add.
- **AI rewrites that don't invent facts.** Every suggestion is checked against your resume and labelled *Supported*, *Verify first* or *Not in your resume*.
- **Toolkit.** Cover letters, whole-section rewrites, a writing check and interview prep.
- **Application tracker.** Saved → Applied → Interview → Offer, with follow-up reminders.
- **Private by default.** Data stays in a local SQLite database. Online AI (12 providers, your own key) is opt-in, and contact details are removed before anything is sent.

---

## 📸 Visual Tour

### Desktop app
| Windows 11 desktop app | Job matcher with local AI evidence |
| :---: | :---: |
| ![Desktop Home](docs/screenshots/desktop-home.png) | ![Semantic Evidence](docs/screenshots/job-matcher-evidence.png) |
| *Mica window, Windows caption buttons with Snap layouts, Ctrl+K search.* | *The local AI points to the resume lines that show each job requirement.* |

### ATS Diagnostics & Measurable Recommendations
| Deterministic ATS Readiness Analyzer | Fastest Path to Higher Score (Fix Plan) |
| :---: | :---: |
| ![ATS Analyzer](docs/screenshots/ats-analyzer.png) | ![ATS Fix Plan](docs/screenshots/ats-fix-plan.png) |
| *8-category transparent scoring breakdown (Parsing, Keywords, Relevance, Skills, Structure, Quality, Formatting, Completeness).* | *Fixes ranked strictly by simulated score gain (+0.3 overall, +4 match). Evaluated on virtual copies before you apply.* |

### AI review and builder
| AI review with truth labels | Resume builder |
| :---: | :---: |
| ![AI Review](docs/screenshots/ai-review.png) | ![Resume Builder](docs/screenshots/builder.png) |
| *Each suggestion shows whether its facts come from your resume.* | *Live preview; exports ATS-safe PDF and DOCX.* |

| Multi-Provider API Key Auto-Detection | Comprehensive Privacy Center |
| :---: | :---: |
| ![API Keys Setup](docs/screenshots/api-keys.png) | ![Privacy Center](docs/screenshots/privacy-center.png) |
| *Paste keys from OpenAI, Claude, Gemini, Groq, DeepSeek, and more. Keys are encrypted via Windows DPAPI.* | *Shows where your data is stored; export or delete all of it.* |

| Dark mode | Self-hosted web edition |
| :---: | :---: |
| ![Dashboard Dark](docs/screenshots/dashboard-dark.png) | ![Web Sign-In](docs/screenshots/web-sign-in.png) |
| *Follows your Windows theme and accent colour.* | *Single-user, Docker-ready, protected by an access code.* |

---

## ⚡ Deployment Editions

| Feature | Desktop · Local AI *(Default)* | Desktop · Online Mode | Web Edition (Self-Hosted) |
| :--- | :--- | :--- | :--- |
| **Target Runtime** | Windows 10/11 x64 Installer | Windows 10/11 x64 Installer | Docker / Render / Linux Server |
| **AI Engine** | Ollama on `127.0.0.1` (Qwen3 4B / Qwen2.5 1.5B) | 12+ Cloud Providers (BYO API Key) | Cloud Providers (BYO API Key) |
| **Internet Dependency** | 100% Offline (Setup only) | Only during active AI generation | Yes (Web server hosting) |
| **Authentication** | None (opens straight into your data) | None | Secret access code (`RF_ACCESS_CODE`) |
| **Data Storage** | Local SQLite (Wasm) in `%APPDATA%` | Local SQLite (Wasm) in `%APPDATA%` | Persistent SQLite volume (`/data`) |
| **PII Protection** | 100% On-Device (No data leaves) | Automatic PII Tokenization/Redaction | Automatic PII Tokenization/Redaction |
| **Key Protection** | Windows DPAPI / AES-256-GCM | Windows DPAPI / AES-256-GCM | Encrypted Server-side Storage |

---

## 🚀 Key Features

### 1. Deterministic ATS Scoring & Simulated Fix Plans
- **100-point score:**
  - **Parsing (20 pts):** Evaluates geometry, column gutters, text extraction integrity, and font encoding.
  - **Keywords (20 pts):** Detects hard skill presence, symbol-aware terms (`C++`, `.NET`, `Node.js`), and keyword-stuffing penalties.
  - **Relevance (15 pts):** Measures job description alignment, experience level weighting, and title matching.
  - **Skills (15 pts):** Canonical taxonomy normalization (240+ skills mapped to aliases and categories).
  - **Structure (10 pts):** Standardized ATS section headings, contact links, date formats, and layout order.
  - **Quality (10 pts):** Quantified bullet impact (metrics, multipliers, currency including ₹/lakh/crore, action verbs).
  - **Formatting (5 pts):** Margin bounds, single/multi-page budget thresholds, and page budgets.
  - **Completeness (5 pts):** Essential contact details, portfolio links, and academic credentials.
- **Fastest Path to a Higher Score:** Simulates recommended edits in an isolated sandbox, ranking them by actual measurable score deltas (e.g., `+0.4 Quality`, `+5 Job Match`). Fixes that degrade scores are quarantined.
- **Skill Addition Guard:** Missing skills are flagged as *"Only if you possess this experience"*, preventing fabricated claims.

### 2. Privacy Center
- **No sign-in, no telemetry:** the desktop app opens straight into your data, stored in a local SQLite database.
- **Export or delete everything:** one click exports all data as JSON or deletes it.
- **Optional local accounts:** start the app with `RF_ACCOUNTS=on` to give each person on a shared PC a password-protected account (scrypt hashes, recovery codes, auto-lock).

### 3. TruthGuard: AI suggestions checked against your resume
- **Provenance Tracking:** Every bullet point and summary statement is tagged with a claim class:
  - `Verified`: Ground truth directly sourced from your uploaded resume.
  - `User Provided`: Factually entered by you during onboarding or interactive prompting.
  - `Derived`: Formatted or synthesized without adding new facts.
  - `Needs Verification`: Flagged for review if an unconfirmed fact is introduced.
  - `Unsupported`: Prohibited from being automatically merged into your master resume.
- **Non-Destructive Workflows:** Generates targeted versions; your primary master resume is never overwritten without explicit confirmation.

### 4. Layout-Aware Geometry Parser
- **Reconstructs Reading Order Geometrically:** Accurately parses complex resume layouts (Canva sidebars, LaTeX Jake's Resume, AltaCV multi-column formats, Word tab-stops, and Google Docs).
- **Quality Score Diagnostics:** Flags damaged ligature fonts, unmapped Unicode characters, or scanned PDFs.

### 5. Multi-Provider "Bring Your Own Key" (Online Mode)
- **Automatic provider detection:** paste an API key and ResumeForge recognises the provider from its format:
  - **OpenAI:** `sk-proj-...`
  - **Anthropic Claude:** `sk-ant-...`
  - **Google Gemini:** `AIza...`, `AQ....`
  - **Groq:** `gsk_...`
  - **OpenRouter:** `sk-or-...`
  - **DeepSeek:** `sk-...` (32 characters)
  - **xAI:** `xai-...`
  - **Perplexity:** `pplx-...`
  - **Cohere:** `csk-...`
  - **Fireworks / Cerebras / Mistral / Together** & Custom OpenAI-compatible endpoints (LM Studio, vLLM).
- **Client-Side PII Redaction:** Before prompt generation, personal contact info (names, phone numbers, emails, URLs) is replaced with placeholders (`[EMAIL_1]`, `[PHONE_1]`) and re-injected locally after response generation.
- **Local fallback:** if the online provider fails, the local Ollama model answers instead.

---

## 🖥️ System Architecture

```
┌────────────────────────────────────────────────────────────────────────┐
│                      Desktop Shell (Electron 43)                       │
│  - Windows 11 Mica translucent window backdrop & Snap Layouts          │
│  - Frameless custom TitleBar, native caption controls & shortcuts      │
│  - Sandboxed renderer with strict Content Security Policy (CSP)        │
│  - Context isolation: Inter-process communication via contextBridge    │
└───────────────────────────────────┬────────────────────────────────────┘
                                    │ Preload RPC / Loopback Token (X-RF-Token)
                                    ▼
┌────────────────────────────────────────────────────────────────────────┐
│                 Local Core Express Engine (127.0.0.1)                  │
│                                                                        │
│  ┌───────────────────────┐  ┌───────────────────────────────────────┐  │
│  │ SQLite (sql.js Wasm)  │  │ Deterministic Engine (shared/)        │  │
│  │ - Per-account storage │  │ - Taxonomy (240+ skills & aliases)    │  │
│  │ - Debounced flushes   │  │ - ATS Readiness Engine (8 categories) │  │
│  │ - Automated backups   │  │ - JD Requirement & Gap Extraction     │  │
│  └───────────────────────┘  │ - Geometry-aware Resume Parser        │  │
│                             │ - TruthGuard Provenance Validator     │  │
│                             └───────────────────────────────────────┘  │
│                                                 │                      │
│                                                 ▼                      │
│  ┌──────────────────────────────────────────────────────────────────┐  │
│  │                      AIService & Task Pipeline                   │  │
│  │  - Prompt sanitization & PII redaction                           │  │
│  │  - JSON schema enforcement, validation & retry logic             │  │
│  │  - Hardware-aware dynamic model switching                        │  │
│  └───────────────┬──────────────────────────────────┬───────────────┘  │
└──────────────────┼──────────────────────────────────┼──────────────────┘
                   ▼                                  ▼
      ┌─────────────────────────┐        ┌─────────────────────────┐
      │   Local AI (Default)    │        │  Online Mode (Opt-In)   │
      │  Ollama on 127.0.0.1    │        │  Cloud REST APIs        │
      │  - Qwen3 4B (Primary)   │        │  - OpenAI, Claude,      │
      │  - Qwen2.5 1.5B (Fast)  │        │    Gemini, Groq, etc.   │
      └─────────────────────────┘        └─────────────────────────┘
```

---

## ⚙️ Hardware and Model Selection

ResumeForge AI automatically analyzes your workstation hardware (`server/src/ai/hardware.ts`) using `nvidia-smi` and Windows Management Instrumentation (WMI / PowerShell) to configure the optimal execution profile:

| Hardware Profile | Primary Model | Fallback Model | Execution Context |
| :--- | :--- | :--- | :--- |
| **Discrete GPU (≥ 5 GB VRAM)**<br/>*RTX 3060, 4070, RX 6700, etc.* | **Qwen3 4B** | Qwen2.5 1.5B | Full GPU acceleration via Ollama. Low latency (< 4s per pass). |
| **Entry GPU (< 5 GB VRAM)**<br/>*GTX 1650, MX450, etc.* | **Qwen2.5 1.5B** | — | Lightweight mode preventing memory spill to system RAM. |
| **Integrated GPU / CPU Only**<br/>*Intel Iris Xe, AMD Radeon 680M* | **Qwen2.5 1.5B** | — | Optimized CPU quantization. High responsiveness. |
| **Low Memory Systems (< 8 GB RAM)** | **Qwen2.5 1.5B** | — | Constrained 4K context window to protect system stability. |

> [!NOTE]
> **Dynamic Degradation:** If the primary model encounters an out-of-memory error or latency exceeds 60 seconds, ResumeForge AI safely unloads it from VRAM and temporarily switches to the lightweight 1.5B model for 10 minutes while notifying you in the UI.

---

## 📥 Installation

### Windows 11 / 10 Desktop Application

1. **Download the Setup Executable:**
   Grab `ResumeForgeAI-Setup.exe` from the latest release or [build it from source](#building-the-windows-installer).
   A Microsoft Store (MSIX) package is also built (`ResumeForgeAI-<version>.msix`). The Store version is updated by the Store and, unlike the installer, removes its data when uninstalled — see [docs/DESKTOP.md](docs/DESKTOP.md#microsoft-store-msix).
2. **Launch:**
   Run the installer and open ResumeForge AI from the Start menu. There is no account to create.
3. **Onboarding Setup Wizard:**
   - **System Audit:** Automatically verifies your CPU, RAM, and GPU capacity.
   - **Ollama Integration:** Follow the built-in wizard to launch or install [Ollama](https://ollama.com).
   - **Model Fetching:** Single-click installation of `qwen3:4b` and `qwen2.5:1.5b`.
   - **Readiness Verification:** Sends a local test prompt to verify offline execution.

---

## 🌐 Self-Hosted Web Edition

Deploy ResumeForge AI as a secure, private web application on your homelab or cloud server:

### Run with Docker
```bash
# 1. Build the production container image
docker build -t resumeforge-web .

# 2. Run container with persistent data storage and access protection
docker run -d \
  --name resumeforge-web \
  -p 8080:8080 \
  -v resumeforge-data:/data \
  -e RF_ACCESS_CODE="your-super-secret-access-code" \
  resumeforge-web
```
Access the application at `http://localhost:8080`. Authenticate using your configured `RF_ACCESS_CODE`, then paste your AI provider key in the web setup wizard.

### Deploy on Render
Use the included [render.yaml](render.yaml) blueprint:
1. Connect this repository to your Render account.
2. Select **New Blueprint Instance**.
3. Render automatically provisions the web service with a persistent disk mounted at `/data`.

---

## 🛠️ Developer Guide

### Prerequisites
- **Node.js:** `^20.19.0` or `>=22.12.0`
- **npm:** `^10.0.0`
- **Ollama:** Installed locally on `http://127.0.0.1:11434` (for local AI features)

### Local Development Setup

```powershell
# Clone the repository
git clone https://github.com/yourusername/resumeforge-ai.git
cd resumeforge-ai

# Install root & workspace dependencies
npm install

# Start development servers (Core Express API on :8787 + React Vite UI on :5173)
npm run dev
```

To run the full desktop Electron shell in development mode:
```powershell
npm run dev:desktop
```

### Building the Windows Installer

The desktop build script bundles the Vite client, packages the Express backend with `esbuild`, and compiles the NSIS installer via `electron-builder`:

```powershell
# Compile the Windows 11 NSIS Installer
npm run dist:win

# The executable will be generated at:
# desktop/release/ResumeForgeAI-Setup.exe

# Microsoft Store package (unsigned; the Store signs it). Needs the Partner Center identity
# in desktop/electron-builder.yml — see docs/DESKTOP.md → Microsoft Store (MSIX)
npm run dist:msix
# desktop/release/ResumeForgeAI-<version>.msix
```

---

## 🧪 Testing & Verification

The codebase includes an extensive testing matrix covering parsing geometry, deterministic matching algorithms, local AI services, and end-to-end browser workflows:

```powershell
# 1. Run strict TypeScript checks across all workspaces (shared, server, client, desktop)
npm run typecheck

# 2. Run the unit and integration tests (Vitest)
npm test

# 3. Run full desktop end-to-end suite (Playwright automated Chromium workflow)
npm run e2e

# 4. Run web edition end-to-end suite
npm run e2e:web
```

For the Microsoft Store package, also inspect `AppxManifest.xml` in the `.msix`, install a test-signed copy, run the manual checklist and the Windows App Certification Kit (steps in [docs/DESKTOP.md → Microsoft Store (MSIX)](docs/DESKTOP.md#microsoft-store-msix)).

### Parsing Corpus Verification
The test suite validates parsing fidelity against standardized real-world resume formats in `server/test/fixtures/resumes`:
- **LaTeX Templates:** Jake's Resume, two-column formats, multi-page documents with running headers.
- **Word & Google Docs:** DOCX and PDF exports with tab stops, tables, and Symbol-font bullets.
- **Design Layouts:** Canva-style sidebars with letter-spaced typography and custom glyphs.

---

## 📂 Project Structure

```text
resumeforge-ai/
├── shared/                 # Isomorphic TypeScript shared library
│   └── src/
│       ├── engine/         # Deterministic matching, taxonomy, readiness, TruthGuard
│       └── schema/         # Zod schemas for resumes, jobs, analyses, and APIs
├── server/                 # Express backend core (127.0.0.1)
│   └── src/
│       ├── ai/             # Ollama client, cloud provider registry, PII redaction
│       ├── core/           # Local accounts, session tokens, DPAPI secrets, storage
│       ├── db/             # WebAssembly SQLite (sql.js), migrations, schemas
│       ├── parsing/        # Geometry-aware layout parsing for PDF, DOCX, LaTeX
│       └── routes/         # REST API endpoints
├── client/                 # React 19 Frontend (Vite, Tailwind CSS, Radix UI)
│   └── src/
│       ├── components/     # Fluent UI navigation, Mica TitleBar, command palette
│       └── pages/          # Builder, Analyzer, Matcher, Optimize, Privacy, Settings
├── desktop/                # Electron runtime & native bridge
│   ├── src/                # Main process, preload scripts, native dialog handlers
│   └── electron-builder.yml# Windows installer packaging configuration
├── docs/                   # Deep documentation
│   ├── ARCHITECTURE.md     # In-depth architectural specifications
│   ├── DESKTOP.md          # Desktop packaging, signing, and diagnostics
│   ├── WEB.md              # Web edition self-hosting guide
│   └── screenshots/        # Application screenshots and visual assets
├── e2e/                    # Playwright end-to-end smoke testing harnesses
├── scripts/                # Build and asset generation utilities
└── Dockerfile              # Production multi-stage Dockerfile for web edition
```

---

## 🔒 Security & Privacy Commitments

- **No Remote Telemetry:** The application contains zero third-party analytics scripts, tracking pixels, or remote error reporting endpoints.
- **Local Network Isolation:** The Express backend exclusively binds to loopback (`127.0.0.1`), enforces dynamic per-session authorization headers (`X-RF-Token`), and drops non-loopback Host headers.
- **Hardened Electron Sandbox:** The desktop UI runs in a sandboxed Electron renderer with context isolation enabled, strict Content Security Policy (CSP), and navigation guards that prevent outbound external requests.
- **Secure Secret Storage:** API keys in Windows desktop mode are encrypted with Windows Data Protection API (DPAPI) and never transmitted to the frontend renderer.

---

## 📄 License

ResumeForge AI is open-source software licensed under the [MIT License](LICENSE).
