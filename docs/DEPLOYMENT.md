# JobPilot AI — Deployment & Production Architecture Guide

## Architecture Overview

JobPilot AI consists of four independent runtime components:

1. **Frontend (`client/`)**: React 18 + Vite + Tailwind CSS SPA — deploy on **Vercel**.
2. **Backend REST API (`server/`)**: Node.js + Express.js + SSE notifications — deploy on **Render**, **Railway**, **Fly.io**, or a VPS.
3. **Database**: **MongoDB Atlas** (Free M0 tier works for development and demonstration).
4. **Background Automation Worker (`worker/index.js`)**: Separate continuously running Node.js worker process consuming the MongoDB-backed `AgentTask` persistent queue.

---

## Hosting Limitations & Uninterrupted Autonomous Operation

> **IMPORTANT:** Free-tier web services (such as **Render Free Web Service** or **Vercel Serverless Functions**) sleep after inactivity or enforce short request timeouts. A sleeping web dyno or serverless function **cannot** run uninterrupted 24/7 autonomous job monitoring and background applications.

| Component | Recommended Free / Dev Option | Always-On Production Requirement |
|---|---|---|
| Frontend | Vercel Hobby (Free) | Vercel Hobby / Pro |
| Backend API | Render Web Service | Render Starter ($7/mo) or VPS |
| Background Worker | Local `npm --workspace=worker start` | **Render Background Worker**, Railway Worker, Fly.io Machine, or systemd/PM2 on VPS |
| Database | MongoDB Atlas M0 (Free) | MongoDB Atlas M0 / M10+ |

---

## Step-by-Step Deployment

### 1. MongoDB Atlas
1. Create a free M0 cluster on MongoDB Atlas.
2. Create a database user and allow network access from your API and Worker hosts.
3. Copy the connection string into `MONGODB_URI`.

### 2. Backend API (`server/`) on Render
- **Root Directory**: `.`
- **Build Command**: `npm install`
- **Start Command**: `npm run start:server`
- **Health Check Path**: `/api/health`
- **Required Environment Variables**:
  - `NODE_ENV=production`
  - `MONGODB_URI=<atlas-uri>`
  - `JWT_SECRET=<random-64-char-secret>`
  - `TOKEN_ENCRYPTION_KEY=<64-hex-chars>`
  - `CLIENT_URL=https://your-vercel-app.vercel.app`
  - `API_BASE_URL=https://your-render-api.onrender.com`
  - `AI_PROVIDER=demo` (or `openai` + `AI_API_KEY`)
  - Optional: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`
  - Optional: `EMAIL_NOTIFICATION_CONFIG`

### 3. Background Worker (`worker/`) on Render / VPS
- **Type**: Background Worker (not Web Service)
- **Root Directory**: `.`
- **Build Command**: `npm install`
- **Start Command**: `npm run start:worker`
- **Environment Variables**: Same `MONGODB_URI`, `TOKEN_ENCRYPTION_KEY`, `AI_PROVIDER`, `AI_API_KEY`, `GOOGLE_*`, `APPLICATION_WORKER_ENABLED=true`, `WORKER_POLL_INTERVAL_MS=3000`.

### 4. Frontend (`client/`) on Vercel
- **Root Directory**: `client`
- **Build Command**: `npm run build`
- **Output Directory**: `dist`
- **Environment Variable**:
  - `VITE_API_URL=https://your-render-api.onrender.com`

---

## Graceful Shutdown & Recovery

- `worker/index.js` handles `SIGINT` and `SIGTERM`, stops claiming new tasks, waits up to 10s for in-flight tasks, and disconnects MongoDB cleanly.
- If a worker process crashes mid-task, `claimNextTask()` automatically recovers stale locks whose `timeoutAt` has expired and reschedules them with exponential backoff.
