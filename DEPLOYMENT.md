# Part 4 — Deployment guide

This deploys the full system live for review. Plan: **backend + Python pipeline on
Render** (one Docker service), **frontend on Vercel**. Both have free tiers. ~15 minutes.

```
Vercel (Next.js frontend)  ──HTTPS──►  Render (Node API + Python pipeline + SQLite)
```

---

## Step 0 — Push the repo to GitHub

The repo is already committed locally. Create an empty GitHub repo (no README), then:

```bash
cd /home/ishmael/pseudo_desktop/internship
git remote add origin https://github.com/<your-username>/news-pulse.git
git push -u origin main
```

> If you have the GitHub CLI: `gh repo create news-pulse --public --source=. --push`

---

## Step 1 — Backend + pipeline on Render

The backend and the Python pipeline run in **one Docker container** (the API spawns the
pipeline as a subprocess for `POST /ingest/trigger`). The root `Dockerfile` and
`render.yaml` are already wired up.

1. Go to <https://render.com> → sign in with GitHub.
2. **New + → Blueprint** → select your `news-pulse` repo → **Apply**.
   - Render reads `render.yaml`, builds the `Dockerfile`, and creates the
     `newspulse-api` web service on the free plan.
3. Wait for the build/deploy to finish (first build ~3–5 min). The container runs an
   **ingest at boot**, so the API comes up with data already loaded.
4. Copy the service URL, e.g. `https://newspulse-api.onrender.com`. Test it:
   - `https://newspulse-api.onrender.com/health` → JSON with article/cluster counts
   - `https://newspulse-api.onrender.com/timeline` → cluster data

> **Free-tier behavior:** the service sleeps after ~15 min idle and cold-starts on the
> next request (a few seconds — the assessment explicitly allows this). No persistent
> disk on free tier, so data regenerates on cold start and on "Refresh data" — fine for
> review. For permanent storage, upgrade and uncomment the `disk:` block in `render.yaml`.

---

## Step 2 — Frontend on Vercel

1. Go to <https://vercel.com> → sign in with GitHub → **Add New… → Project** → import
   your `news-pulse` repo.
2. **Important:** set **Root Directory** to `frontend` (click *Edit* next to it). Vercel
   auto-detects Next.js from there.
3. Under **Environment Variables**, add:
   - `NEXT_PUBLIC_API_BASE` = your Render URL from Step 1 (e.g.
     `https://newspulse-api.onrender.com`) — no trailing slash.
4. **Deploy**. You'll get a URL like `https://news-pulse.vercel.app`.

---

## Step 3 — Lock down CORS (recommended)

Back on Render → `newspulse-api` → **Environment** → set `CORS_ORIGIN` to your exact
Vercel URL (e.g. `https://news-pulse.vercel.app`) instead of `*`, then save (it
redeploys). The API only accepts requests from your frontend after this.

---

## Step 4 — Keeping the news fresh (optional)

Data refreshes three ways:
- **Boot-time ingest** — every deploy/cold-start runs the pipeline once.
- **"Refresh data" button** in the UI — triggers ingest on demand.
- **Scheduled** — either keep the GitHub Actions cron in
  `.github/workflows/ingest.yml` (needs a shared/hosted DB to be useful), or add a Render
  **Cron Job** that runs `curl -X POST https://newspulse-api.onrender.com/ingest/trigger`
  on a schedule.

---

## Step 5 — Finish the submission

1. Put the two live URLs into `README.md` (the `<add after deploy>` placeholders), commit,
   push.
2. Confirm the checklist:
   - [x] GitHub repo with `/scraper`, `/backend`, `/frontend`
   - [ ] Live frontend URL (Vercel)
   - [ ] Live backend URL (Render — `/health` and `/timeline` are browsable)
   - [x] README (setup, architecture, clustering approach + limits, sources)
   - [ ] 2–3 min video (`VIDEO.md` has the script)

---

## Troubleshooting

| Symptom | Fix |
| ------- | --- |
| Frontend loads but shows "Couldn't reach the API" | `NEXT_PUBLIC_API_BASE` wrong/missing in Vercel, or CORS too strict. Re-check Steps 2–3. Note: changing it requires a redeploy. |
| First request is slow | Free-tier cold start — expected, allowed by the brief. |
| Render build fails on `better-sqlite3` | It ships prebuilt binaries; ensure the Docker build used `node:20-bookworm-slim` (glibc) as in the `Dockerfile`. |
| Timeline empty after deploy | Hit `POST /ingest/trigger` once (or the UI Refresh button) and wait ~20s. |
