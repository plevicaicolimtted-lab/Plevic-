# PLEVIC AI VIDEO

A mobile-first, self-owned AI video-generation studio for **Wan 2.2** text-to-video and image-to-video workflows. Designed to run cleanly in Android Chrome and desktop browsers without requiring an app install.

> **Honesty & Ownership Principle:** PLEVIC AI VIDEO never simulates video generation or claims unlimited free GPU usage. Every generation request routes through your own backend server to a real, pluggable Wan 2.2 API provider. When no provider credentials are configured, the backend returns an honest `503 PROVIDER_NOT_CONFIGURED` error explaining which environment variables are missing.

## Features

- **Text-to-Video & Image-to-Video Studio** — Adjustable resolution (`480p`, `720p`, `1080p`), duration (`5s`, `8s`, `10s`), aspect ratio (`16:9`, `9:16`, `1:1`, `4:3`, `3:4`), negative prompt, seed, and guidance scale.
- **Pluggable Wan 2.2 Provider Layer** — Switch providers anytime using server environment variables:
  - `fal` — fal.ai (`fal-ai/wan/v2.2-a14b/text-to-video` & `image-to-video`)
  - `dashscope` — Alibaba Cloud Model Studio (DashScope Wan 2.2)
  - `replicate` — Replicate HTTP predictions API
  - `runpod` — RunPod Serverless GPU endpoint
  - `custom` — Any self-hosted REST GPU worker (FastAPI / ComfyUI wrapper)
- **Cloud Storage Integration** — Optional S3-compatible storage (Cloudflare R2, AWS S3, Backblaze B2, MinIO, GCS interop) automatically archives generated MP4 clips for durable playback.
- **Video Library & Generation History** — Searchable grid, aspect ratio filters, inline playback, Android Chrome MP4 download proxy, status polling, and clear error reporting.
- **API Settings & Documentation** — Live provider readiness, missing env-var checklist, copyable `.env` template, custom worker JSON contract, and deployable backend URL override.

## Quick Start (Local Development)

1. Install dependencies:
   ```bash
   npm install
   ```
2. Copy the environment template:
   ```bash
   cp .env.example .env
   ```
3. Add credentials for your chosen Wan 2.2 provider in `.env` (for example `WAN_PROVIDER="fal"` and `FAL_KEY="..."`).
4. Start the full-stack server (Express API + Vite frontend on port 3000):
   ```bash
   npm run dev
   ```

## Security Architecture

- All secret API keys (`FAL_KEY`, `DASHSCOPE_API_KEY`, `REPLICATE_API_TOKEN`, `RUNPOD_API_KEY`, `WAN_CUSTOM_API_KEY`, `STORAGE_SECRET_ACCESS_KEY`, `PLEVIC_ACCESS_TOKEN`) are read exclusively on the backend server via `process.env`.
- Browser code never receives or stores provider API keys.
- Outbound URLs are validated to block private, loopback, and metadata hostnames.
- MP4 downloads stream through `/api/videos/:id/download` using stored job IDs only (never arbitrary user-supplied URLs).
- Optional `PLEVIC_ACCESS_TOKEN` locks all `/api/*` endpoints (except `/api/health`) behind Bearer token authentication. The frontend holds the token strictly in memory.
- CORS uses an explicit `CORS_ORIGINS` allowlist.

## Deploy Frontend to GitHub Pages

1. Push this repository to GitHub (branch `main`).
2. In **Settings → Pages**, set **Source** to **GitHub Actions**.
3. In **Settings → Secrets and variables → Actions → Variables**, add:
   - `VITE_API_BASE_URL` = your deployed backend HTTPS URL (e.g. `https://plevic-api.onrender.com`).
4. Push to `main` (or trigger `.github/workflows/deploy-pages.yml`). Static assets publish automatically.

## Deploy Backend Separately (Render / Railway / Fly.io / Cloud Run)

1. Deploy this repository using the included `Dockerfile` or build command `npm install && npm run build` and start command `npm start`.
2. Set your server environment variables:
   - `NODE_ENV=production`
   - `WAN_PROVIDER=fal` (or `dashscope`, `replicate`, `runpod`, `custom`)
   - Provider API key(s)
   - `CORS_ORIGINS=https://your-username.github.io`
   - Optional: `PLEVIC_ACCESS_TOKEN` to protect your backend
   - Optional: `STORAGE_BUCKET`, `STORAGE_REGION`, `STORAGE_ENDPOINT`, `STORAGE_ACCESS_KEY_ID`, `STORAGE_SECRET_ACCESS_KEY`, `STORAGE_PUBLIC_BASE_URL` for permanent cloud video storage.
3. Mount a persistent disk at `DATA_DIR` (default `./data`) if you want `jobs.json` history to persist across container restarts, or swap `server/store.ts` with PostgreSQL / Redis / Firestore.

## Switching GPU / API Providers Later

Update `WAN_PROVIDER` and the corresponding server environment variables — zero frontend changes required. To plug in your own GPU worker, implement the two-endpoint contract shown in the in-app **API & Docs** view:

- `POST /generate` → returns `{ "id": "...", "status": "queued" }`
- `GET /jobs/:id` → returns `{ "status": "processing" | "completed" | "failed", "progress": 0..100, "video_url": "https://..." }`
