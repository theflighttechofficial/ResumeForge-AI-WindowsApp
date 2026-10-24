# ResumeForge AI

<p align="center">
  <img src="client/public/favicon.svg" alt="ResumeForge AI Logo" width="80" height="80" />
</p>

<h3 align="center">Offline-First ATS Resume Engineer for Windows 11 & Web</h3>

<p align="center">
  <strong>Local AI by default, zero cloud telemetry, deterministic ATS scoring, truthfulness verification, and full multi-account privacy.</strong>
</p>

<p align="center">
  <a href="#key-highlights"><img src="https://img.shields.io/badge/Privacy-100%25%20Offline%20First-success?style=flat-square" alt="Privacy First" /></a>
  <a href="#hardware-and-model-selection"><img src="https://img.shields.io/badge/Local%20AI-Ollama%20%7C%20Qwen-blue?style=flat-square" alt="Local AI" /></a>
  <a href="#online-mode-bring-your-own-api-key"><img src="https://img.shields.io/badge/Online%20AI-12%2B%20Providers-purple?style=flat-square" alt="Online AI" /></a>
  <a href="#system-architecture"><img src="https://img.shields.io/badge/Electron-Windows%2011%20Mica-0078D4?style=flat-square" alt="Windows 11" /></a>
  <a href="#testing--verification"><img src="https://img.shields.io/badge/Tests-168%20Passing-brightgreen?style=flat-square" alt="Tests" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-informational?style=flat-square" alt="License" /></a>
</p>

---

## 🌟 Overview

**ResumeForge AI** is a professional desktop and self-hosted engineering suite designed to build, audit, parse, and optimize resumes against specific job descriptions. Unlike black-box generative AI tools that hallucinate metrics or leak confidential employment histories to public clouds, ResumeForge AI is engineered around two non-negotiable principles:

1. **Deterministic, Audit-Grade Scoring:** Scores (ATS Readiness, Job Match, Quality) are computed transparently by a deterministic parsing engine (`shared/src/engine`). Scores *never* come from non-deterministic LLM hallucinations.
2. **Absolute Data Sovereignty & TruthGuard:** Everything runs locally on your PC by default using [Ollama](https://ollama.com). Every AI suggestion is cross-checked by our **TruthGuard** subsystem to guarantee no unverified metrics, fake technologies, or fabricated accomplishments are injected into your resume.

ResumeForge AI is crafted as a native-feeling Windows 11 application with Mica translucent backdrops, Windows Snap Assist support, Windows Hello-style local account security, and keyboard-first command palettes (Ctrl+K). It also compiles cleanly to an enterprise-grade, single-tenant Web Edition.

---

## 📸 Visual Tour

### Modern Desktop Experience & Local Security
| Windows 11 Native Desktop Experience | Multi-User Local Sign-In (Scrypt + Recovery Code) |
| :---: | :---: |
| ![Desktop Home](docs/screenshots/desktop-home.png) | ![Sign In Lock Screen](docs/screenshots/lock-screen.png) |
| *Fluent Design interface featuring Mica translucent styling, custom caption buttons, and real-time navigation.* | *Windows-style local accounts. Each account is isolated with zero shared memory, encrypted keys, and dedicated SQLite databases.* |

### ATS Diagnostics & Measurable Recommendations
| Deterministic ATS Readiness Analyzer | Fastest Path to Higher Score (Fix Plan) |
| :---: | :---: |
| ![ATS Analyzer](docs/screenshots/ats-analyzer.png) | ![ATS Fix Plan](docs/screenshots/ats-fix-plan.png) |
| *8-category transparent scoring breakdown (Parsing, Keywords, Relevance, Skills, Structure, Quality, Formatting, Completeness).* | *Fixes ranked strictly by simulated score gain (+0.3 overall, +4 match). Evaluated on virtual copies before you apply.* |

### Local AI Intelligence & Verified Optimization
| Local Semantic Evidence (Ollama Qwen) | TruthGuard AI Review & Line Edits |
| :---: | :---: |
| ![Semantic Evidence](docs/screenshots/job-matcher-evidence.png) | ![AI Review](docs/screenshots/ai-review.png) |
| *Local AI maps required JD qualifications to exact resume citations without sending a single byte across the internet.* | *Interactive proposal diffing: every suggestion is classified by provenance (Verified, User-provided, Needs verification).* |

### Deep Workflow & Enterprise Features
| Interactive Resume Builder & Previews | Command Palette (Ctrl + K) |
| :---: | :---: |
| ![Resume Builder](docs/screenshots/builder.png) | ![Command Palette](docs/screenshots/command-palette.png) |
| *Multi-format real-time preview supporting standard ATS-safe exports (PDF and clean DOCX).* | *Instant keyboard-driven navigation across resumes, jobs, analyses, settings, and quick actions.* |

| Multi-Provider API Key Auto-Detection | Comprehensive Privacy Center |
| :---: | :---: |
| ![API Keys Setup](docs/screenshots/api-keys.png) | ![Privacy Center](docs/screenshots/privacy-center.png) |
| *Paste keys from OpenAI, Claude, Gemini, Groq, DeepSeek, and more. Keys are encrypted via Windows DPAPI.* | *Inspect exact file paths, examine offline guarantees, purge caches, or trigger a complete cryptographic deletion.* |

| Sleek Dark Mode (Offline Verified) | Self-Hosted Web Edition |
| :---: | :---: |
| ![Dashboard Dark](docs/screenshots/dashboard-dark.png) | ![Web Sign-In](docs/screenshots/web-sign-in.png) |
| *Full high-contrast dark theme with offline-first status monitoring and battery-conscious execution.* | *Docker-ready single-user self-hosted deployment secured with brute-force-protected access codes.* |

---

## ⚡ Deployment Editions

| Feature | Desktop · Local AI *(Default)* | Desktop · Online Mode | Web Edition (Self-Hosted) |
| :--- | :--- | :--- | :--- |
| **Target Runtime** | Windows 10/11 x64 Installer | Windows 10/11 x64 Installer | Docker / Render / Linux Server |
| **AI Engine** | Ollama on `127.0.0.1` (Qwen3 4B / Qwen2.5 1.5B) | 12+ Cloud Providers (BYO API Key) | Cloud Providers (BYO API Key) |
| **Internet Dependency** | 100% Offline (Setup only) | Only during active AI generation | Yes (Web server hosting) |
| **Authentication** | Local Scrypt accounts + 24-char recovery code | Local Scrypt accounts + recovery code | Secret access code (`RF_ACCESS_CODE`) |
| **Data Storage** | Local SQLite (Wasm) in `%APPDATA%` | Local SQLite (Wasm) in `%APPDATA%` | Persistent SQLite volume (`/data`) |
| **PII Protection** | 100% On-Device (No data leaves) | Automatic PII Tokenization/Redaction | Automatic PII Tokenization/Redaction |
| **Key Protection** | Windows DPAPI / AES-256-GCM | Windows DPAPI / AES-256-GCM | Encrypted Server-side Storage |

---

## 🚀 Key Features

### 1. Deterministic ATS Scoring & Simulated Fix Plans
- **Audit-Grade 100-Point Score:**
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

### 2. Multi-Account Local Security & Privacy Center
- **Isolated Local Accounts:** Multiple family members or job seekers can safely share one workstation. Each profile maintains isolated SQLite databases, uploaded resumes, generated exports, and settings.
- **Scrypt Password Hashing:** Uses `N=32768, r=8, p=1` with unique salts.
- **Auto-Lock & Timers:** Lock immediately with `Ctrl + L` or configure automatic lockouts (5 to 60 minutes).
- **24-Character Recovery Codes:** High-entropy reset codes generated upon account creation for offline recovery without centralized backdoors.
- **Zero Telemetry & Full Data Erasure:** 1-click total account wipe or full factory reset via the built-in Privacy Center.

### 3. TruthGuard: Hallucination-Free AI Optimization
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
- **Automatic Provider Detection:** Paste any API key — ResumeForge AI instantly identifies the provider via cryptographic format matching:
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
- **Client-Side PII Redaction:** Before prompt generation, personal contact info (names, phone numbers, emails, URLs) is scrubbed into cryptographic tokens (`[EMAIL_1]`, `[PHONE_1]`) and re-injected locally after response generation.
- **Seamless Local Fallback:** If cloud quotas expire or networks fail, the engine gracefully falls back to your local Ollama instance.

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
2. **Launch & Account Setup:**
   Run the installer and launch the application. Create your primary local account with a secure password.
   > [!IMPORTANT]
   > Record your **24-character Recovery Code** in a secure location. This is your only method for recovering an account if you forget your password.
3. **Onboarding Setup Wizard:**
   - **System Audit:** Automatically verifies your CPU, RAM, and GPU capacity.
   - **Ollama Integration:** Follow the built-in wizard to launch or install [Ollama](https://ollama.com).
   - **Model Fetching:** Single-click installation of `qwen3:4b` and `qwen2.5:1.5b`.
   - **Readiness Verification:** Sends a local test prompt to verify offline execution.

---

## 🌐 Self-Hosted Web Edition

Deploy ResumeForge AI as a secure, private web application on your homelab or cloud server:

### Run via Docker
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

# 2. Execute 168+ unit and integration tests (Vitest)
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
