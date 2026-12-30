# JobPilot AI — Autonomous Job Discovery & Application Platform

JobPilot AI is a full-stack autonomous job discovery, AI matching, resume tailoring, application preparation, and browser/ATS submission platform built with React, Vite, Express, MongoDB, and Playwright.

---

## Core Capabilities

- **LinkedIn & Naukri Auto-Apply System (Playwright + AES-256-GCM Sessions)**:
  - Connect your own LinkedIn or Naukri session via interactive Playwright browser login (`POST /api/integrations/platforms/:platform/connect-browser`) or user-supplied `storageState` / cookies JSON (`POST /api/integrations/platforms/:platform/import-session`).
  - Raw passwords are never requested or stored; session state is encrypted at rest with AES-256-GCM (`TOKEN_ENCRYPTION_KEY`) and never returned by API endpoints.
  - Background Playwright worker (`worker/services/playwrightJobAutomator.js`) searches jobs using your configured roles, locations, salary, and keywords, scores eligibility, tailors ATS resumes & cover letters, enforces human-like delays + daily/hourly rate limits, supports **Review Before Submit**, records **`Skipped`** reasons transparently, and submits verified applications.
  - **Strict No-CAPTCHA-Bypass Policy**: JobPilot AI never solves, clicks through, waits out, or bypasses CAPTCHAs (`reCAPTCHA`, `hCaptcha`, `Cloudflare Turnstile`, LinkedIn `/checkpoint/challenge`). On detection, it immediately pauses the agent, marks the session `CAPTCHA Paused`, and emits a `CAPTCHA_DETECTED` alert so you can handle it manually.
- **Autonomous AI Apply Agent & Persistent Worker**:
  - Separate background worker (`worker/index.js`) processes `PROCESS_JOB`, `SYNC_SOURCE`, `SEARCH_AND_APPLY_PLATFORM`, and `SUBMIT_BROWSER_APPLICATION` tasks from MongoDB with atomic locking, exponential backoff, and idempotency keys.
  - Real-time cross-process SSE bridge streams worker notifications and agent status updates to the browser using short-lived 60-second SSE tickets (`POST /api/notifications/stream-token`).
- **Transparent AI Matching & Zero-Fabrication Resume Engine**:
  - 100-point explainable rubric (Mandatory Skills 35%, Preferred Skills 15%, Education 15%, Experience 15%, Role 10%, Location/Work Mode 5%, Other 5%).
  - Supports deterministic zero-key local AI (`AI_PROVIDER=demo`) or optional OpenAI / Gemini (`AI_PROVIDER=openai|gemini`, `AI_API_KEY`, `AI_MODEL`).
- **Global Emergency Stop & Demo Sandbox**:
  - Instant `STOP AGENT` control disables autonomous mode, cancels queued tasks, and blocks both agent and manual automated submissions.
  - Demo Center is strictly isolated to Guest Demo accounts (`isDemo: true`) so real candidate accounts cannot accidentally overwrite their data.

---

## Terms-of-Service & Safety Notice

> **Important:** Automating job searches or application submissions on **LinkedIn** and **Naukri** may breach their Terms of Service and can lead to security challenges, rate limiting, or account restriction. JobPilot AI requires explicit user acknowledgement (`tosAutomationAccepted`) before connecting platform sessions or running browser automation. Never share credentials; use only your own session and configure conservative daily/hourly limits (`AUTOMATION_MAX_PER_HOUR`, `maxApplicationsPerDay`).

---

## Project Structure

```
jobpilot-ai/
├── client/          # React 18 + Vite + Tailwind CSS + Recharts
├── server/          # Express.js REST API, SSE bridge, Mongoose models, security & AI services
├── worker/          # Standalone persistent background worker, scheduler & Playwright automator
├── tests/           # Vitest unit tests, Supertest integration tests, Playwright E2E tests
├── scripts/         # CLI seed.js and reset-demo.js
├── docs/            # Deployment & architecture guides
├── .env.example
└── package.json
```

---

## Setup & Configuration

1. **Install dependencies**:
   ```bash
   npm install
   ```
2. **Configure `.env`**:
   Copy `.env.example` to `.env` and set your MongoDB URI (`MONGODB_URI=mongodb://127.0.0.1:27017/jobpilot_ai`).
   - **Production Secrets**: When `NODE_ENV=production`, `JWT_SECRET` and `TOKEN_ENCRYPTION_KEY` (64 hex chars / min 32 chars) **must** be strong non-placeholder values or the server throws on startup.
   - **AI Provider (Optional)**: Leave `AI_PROVIDER=demo` and `AI_API_KEY=` empty for zero-key deterministic AI, or set `AI_PROVIDER=openai` / `gemini`, `AI_API_KEY=...`, and `AI_MODEL=...`.
   - **Playwright Automation**:
     - `PLAYWRIGHT_HEADLESS=true` (set `false` to watch automated runs)
     - `AUTOMATION_MIN_DELAY_MS=1200`, `AUTOMATION_MAX_DELAY_MS=3500`
     - `AUTOMATION_MAX_PER_HOUR=10`
     - `AUTOMATION_REVIEW_BEFORE_SUBMIT=false` (or toggle **Review Before Submit** in UI)
3. **Ensure Playwright browser is available**:
   ```bash
   npx playwright install chromium
   ```
4. **Seed demo data (optional, also auto-seeded on Demo Login)**:
   ```bash
   npm run seed
   ```
5. **Start API Server, Background Worker, and React Frontend**:
   ```bash
   npm run dev
   ```
   - Frontend: `http://localhost:5173`
   - Backend API: `http://localhost:5001`

### Connecting LinkedIn & Naukri Sessions
1. Sign in (or register & complete Onboarding with your roles, locations, keywords, salary, and daily limit).
2. Open **Integrations** (`/integrations`) or **Job Sources** (`/job-sources`).
3. Read and check the **Terms-of-Service Risk Notice**.
4. Click **Browser Login** (sign in yourself inside the launched Chromium window) or **Import Session JSON** (paste/upload Playwright `storageState` or cookies JSON).
5. Trigger **Search & Auto-Apply (LinkedIn / Naukri)** from the **Dashboard** or **Autonomous Agent** page, or enable **Autonomous Mode** for scheduled worker runs.

---

## Summary of Step 2 Fixes & Step 3 Additions

### Step 2 — Security & Reliability Fixes
- **Demo Routes Guard**: Blocked non-demo accounts (`403`) from `/api/demo/reset`, `/load-sample`, `/simulate-job`, and `/run-full-workflow`, with a switch-to-demo banner on `DemoCenterPage`.
- **Production Secret Enforcement**: Added startup validation in `server/config/env.js` throwing if `JWT_SECRET` or `TOKEN_ENCRYPTION_KEY` is missing or uses dev placeholders in `production`.
- **SSRF & URL Sanitization**: Added `server/utils/urlValidator.js` blocking private/link-local/metadata IPs (`169.254.169.254`, RFC1918, `0.0.0.0`, loopback in prod) across job import, RSS/API adapters, and ATS submission, plus `safeExternalHref()` on all frontend external links.
- **Cross-Process SSE Bridge**: Added MongoDB polling bridge in `notificationService.js` (active only while SSE clients are connected) so `worker/index.js` events stream live to connected browsers.
- **JWT Revocation & Short-Lived SSE Tickets**: Added `jti` + `RevokedToken` TTL revocation on `/api/auth/logout` and 60s `purpose: 'sse_stream'` tickets via `POST /api/notifications/stream-token`.
- **Account Deletion & Upload Hardening**: Physical resume files are unlinked on `DELETE /api/auth/account`; `.pdf` (`%PDF-`), `.docx` (`PK\x03\x04`), and `.txt` uploads are verified by magic bytes before parsing.
- **Gmail OAuth Token Refresh**: Automatically refreshes expired `access_token`s using `refresh_token` and persists re-encrypted tokens.
- **Emergency Stop, Daily Quota & Zod Validation**: Enforced Emergency Stop and `dailyApplicationsCount` on manual submissions; added Zod validation and bidirectional preference syncing between `PUT /api/profile` and `PUT /api/agent/settings`; added `trust proxy` in production; added frontend error banners, `fileInputRef` reset, and PieChart empty state.

### Step 3 — LinkedIn & Naukri Auto-Apply System
- Added `PlatformSession` model + AES-256-GCM session management (`/api/integrations/platforms/*`) and UI cards on `IntegrationsPage` & `JobSourcesPage`.
- Added `keywords`, `maxApplicationsPerHour`, `reviewBeforeSubmit`, `tosAutomationAccepted`, and `captchaPaused` controls across models, APIs, Onboarding, Profile, Agent Settings, Agent, and Dashboard.
- Built `worker/services/playwrightJobAutomator.js` with `SEARCH_AND_APPLY_PLATFORM` and `SUBMIT_BROWSER_APPLICATION` worker tasks, human-like delays, hourly/daily rate limits, CAPTCHA detection & pause-only handling, `Skipped` status tracking, and `Review Before Submit` + **Approve & Submit** (`POST /api/applications/:id/approve-submit`).

---

## Running Tests

```bash
# Unit & Supertest integration tests
npm test

# Production frontend build check
npm run build:client

# Playwright browser E2E tests
npm run test:e2e

# Reset demo baseline data
npm run reset-demo
```

---

## Connecting a Live Backend to GitHub Pages (Optional)

GitHub Pages (`https://vishnu6301382491-dev.github.io/Job-Pilot-AI/`) serves static files only, so sign-in and auto-apply are automatically paused there until a live Express + MongoDB backend is configured:

1. Deploy `server/` using the included [render.yaml](render.yaml) Blueprint (or Railway / Fly.io) with MongoDB Atlas (`MONGODB_URI`), `CLIENT_URL=https://vishnu6301382491-dev.github.io` (comma-separated origins supported; trailing slashes are normalized automatically), and `API_BASE_URL=https://<your-api-domain>`.
2. In your GitHub repo **Settings → Secrets and variables → Actions → Variables**, add `VITE_API_URL=https://<your-api-domain>` (**without** a trailing `/api` — though trailing `/api` or `/` is also normalized safely by `normalizeApiOrigin()`).
3. Re-run the **Deploy Frontend to GitHub Pages** workflow. Live sign-in, registration, and guest demo login will activate automatically. See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) for full details and local-to-Atlas data migration.
