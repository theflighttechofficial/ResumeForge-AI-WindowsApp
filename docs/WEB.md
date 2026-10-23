# Web edition (self-hosted website)

The web edition is the same app served as a website from your own server. It uses **the online AI provider of your choice with your own API key** (OpenAI, Anthropic Claude, Google Gemini, Groq, Mistral, OpenRouter, DeepSeek, xAI, Together, Perplexity, Cohere, Fireworks, Cerebras or an OpenAI-compatible server); Ollama is not used on a server. Resumes, jobs, applications and settings are stored in a SQLite file on that server.

It is a **private, single-user site**: everyone who knows the access code sees the same workspace. Do not share the access code with people whose resumes should stay separate — run one instance per person instead.

## What you need

- A host that can run a Docker container with a persistent disk (Render, Railway, Fly.io, a VPS, a home server).
- HTTPS in front of it. Managed platforms provide it; on a VPS put Caddy or nginx in front.
- An access code of at least 8 characters (use a long random one: `openssl rand -base64 24`).
- An API key from any supported provider. Paste it in the setup wizard or Settings → AI & API keys after signing in; the app detects the provider and verifies the key. (A Gemini key can also be set as the `GEMINI_API_KEY` environment variable.)

## Run with Docker

```bash
docker build -t resumeforge-web .
docker run -d --name resumeforge \
  -p 8080:8080 \
  -e RF_ACCESS_CODE='a-long-random-access-code' \
  -e GEMINI_API_KEY='AIza...'           `# optional: you can enter it in the app instead` \
  -e RF_PUBLIC_HOSTS='resume.example.com' \
  -v resumeforge-data:/data \
  --restart unless-stopped \
  resumeforge-web
```

Open `https://resume.example.com` (or `http://localhost:8080` for a local try), enter the access code, and follow the short setup (API key → test).

## Deploy on Render

`render.yaml` describes a Docker web service with a 1 GB disk mounted at `/data`.

1. Push the project to a GitHub repository.
2. In Render: **New → Blueprint**, select the repository.
3. Enter `RF_ACCESS_CODE` (and optionally `GEMINI_API_KEY`) when asked.
4. After the first deploy, set `RF_PUBLIC_HOSTS` to the service's host name (for example `resumeforge.onrender.com`) and redeploy.

Persistent disks need a paid instance type on Render; without a disk, data is lost on every deploy.

## Run without Docker

```bash
npm ci
npm run build:web                      # builds the UI and the server
RF_ACCESS_CODE='a-long-random-access-code' RF_DATA_DIR=./web-data npm run start:web
```

## Environment variables

| Variable | Required | Default | Meaning |
| --- | --- | --- | --- |
| `RF_ACCESS_CODE` | yes | — | Code that unlocks the site (8+ characters). The server refuses to start without it. |
| `GEMINI_API_KEY` | no | — | Server-wide Gemini key. If set, it is used instead of a Gemini key entered in Settings, and Settings → AI shows the key as "from the server configuration". Keys for other providers are entered in Settings. |
| `RF_PUBLIC_HOSTS` | recommended | (any host) | Comma-separated host names the site answers to. Requests with another `Host` header are refused (DNS-rebinding protection). |
| `PORT` | no | `8080` | Listening port (the server binds `0.0.0.0`). |
| `RF_DATA_DIR` | no | `/data` in Docker | Folder for the database, uploaded files, exports, logs and secrets. Mount it on a persistent disk. |
| `RF_STATIC_DIR` | no | `client/dist` | Built UI folder. |
| `RF_EDITION` | set by the image | `web` | Selects the web edition. |

## Security model

- **Sign-in:** the access code is compared in constant time. A correct code returns a signed session token (HMAC-SHA256, valid 30 days) stored in the browser and sent as `X-RF-Token` on every API call. The signing secret is `data/.session-secret` in the data folder; delete it to sign out every browser.
- **Brute force:** 10 sign-in attempts per 15 minutes per IP address, then HTTP 429.
- **Requests:** host allow-list (`RF_PUBLIC_HOSTS`), same-origin check for browser requests, `trust proxy` for correct client IPs behind a platform proxy, HSTS and the same CSP as the desktop app (`default-src 'self'`).
- **API keys:** encrypted at rest with AES-256-GCM; the key file is `data/.secret-key` (permissions 0600). It is never returned to the browser (only the last four characters are shown) and never logged.
- **What goes to your AI provider:** for each AI action, the resume and job text that the action needs, with email addresses, phone numbers and profile links replaced by placeholders before sending (they are put back into the answer on the server). When a PDF is hard to read and the PDF re-read is on (providers that read PDFs: OpenAI, Claude, Gemini), the PDF file itself is sent. Nothing else leaves the server.
- **Uploads:** the same validation as the desktop app — magic-byte type check, 8 MB limit, parsed as data only, stored under generated names, never executed.
- **Not included:** user accounts (the desktop app's local accounts are not used on the web), per-user data separation and email password reset. Keep the site single-user.

## Backups

Everything lives in the data folder. Back up the whole folder (or at least `data/database.sqlite`, `data/.secret-key` and `data/resumes/`). Without `.secret-key`, saved API keys cannot be decrypted and must be entered again; resumes are not affected.

```bash
docker run --rm -v resumeforge-data:/data -v "$PWD":/backup busybox tar czf /backup/resumeforge-data.tgz /data
```

You can also export individual resumes from the app (PDF, DOCX, JSON).

## Limitations

- Verified here: the server, UI and API run in the web edition (unit tests and a browser end-to-end test with provider stand-ins). Every step of the Dockerfile was run by hand; the image itself was not built in this environment because the Docker Hub base image could not be pulled.
- The providers were tested against local stand-ins that implement their documented request and response formats, not with real keys. Model names change; pick one from the list the app reads from your key (Settings → AI & API keys).
- Free tiers have rate limits. When a request fails, the app shows the reason (invalid key, quota, model not found, outage) and the deterministic features (ATS checks, scoring, matching, exports) keep working.
