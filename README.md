# News Pulse — Topic-Clustered News Timeline

Pulls live articles from several news RSS feeds, groups related articles into **topic
clusters**, and shows those clusters on an interactive **timeline**. Built for the
Xponentium India full-stack internship assessment.

> **🔴 Live demo:** https://news-pulse-rosy-seven.vercel.app &nbsp;·&nbsp;
> **API:** https://newspulse-api-laxa.onrender.com/timeline
> _(free tier — the API may take a few seconds to wake on first request)_

```
RSS feeds ──► Python pipeline ──► SQLite ──► Node API ──► Next.js timeline
            (scrape · extract ·            (REST)        (visualize · explore)
             dedup · cluster)
```

| Layer        | Tech                          | Folder      |
| ------------ | ----------------------------- | ----------- |
| Ingestion    | Python (feedparser, requests, BeautifulSoup) | [`/scraper`](./scraper) |
| API          | Node.js (Express, better-sqlite3)            | [`/backend`](./backend) |
| Frontend     | Next.js / React (App Router, TypeScript)     | [`/frontend`](./frontend) |
| Database     | SQLite (single file, shared)                 | `newspulse.db` |

---

## Architecture overview

- **One SQLite file** (`newspulse.db`) is the source of truth. The Python pipeline is the
  **writer**; the Node API is the **reader** (plus it triggers the pipeline). SQLite keeps
  the whole stack zero-config and re-runnable; WAL mode lets the API read while the
  pipeline writes. (See *Scaling notes* for the Postgres swap.)
- The pipeline normalizes messy RSS into one schema, fetches full article bodies, dedups
  on a URL hash, stores articles, then **re-clusters the whole corpus**.
- The API serves clusters / timeline data and exposes `POST /ingest/trigger`, which runs
  the pipeline as a **subprocess** and tracks the job so the frontend can poll it.
- The frontend renders a custom Gantt-style timeline where each cluster is a bar spanning
  its earliest→latest article, with click-through detail, source filtering, and refresh.

---

## Part 1 — Python pipeline (`/scraper`)

### News sources used

Four reputable public RSS feeds (configured in [`scraper/feeds.py`](./scraper/feeds.py)):

- **BBC News** — `http://feeds.bbci.co.uk/news/rss.xml`
- **NPR** — `https://feeds.npr.org/1001/rss.xml`
- **The Guardian (World)** — `https://www.theguardian.com/world/rss`
- **Al Jazeera** — `https://www.aljazeera.com/xml/rss/all.xml`

### What it handles

- **Feed inconsistencies** — different feeds use different field names and date formats.
  `ingest.py` normalizes every entry into one schema: it tries feedparser's pre-parsed
  date struct, then several raw date fields via `dateutil`, then falls back to "now" so an
  article missing `pubDate` still lands on the timeline. `<description>` vs
  `<content:encoded>` is reconciled into a single `summary`, and HTML is stripped.
- **Full article text** — for each *new* article it fetches the live page and extracts the
  main body with BeautifulSoup heuristics (`extract.py`). Any fetch/parse failure degrades
  gracefully to an empty body — one bad page never crashes the run.
- **No duplicates** — articles are deduped on a SHA-256 `url_hash` with a UNIQUE
  constraint, and existing URLs are skipped *before* the expensive body fetch.
- **Re-runnable** — safe to run on a schedule; each run only fetches genuinely new URLs,
  then re-clusters everything so evolving stories regroup correctly.

### Topic grouping — approach, parameters, limitation

**Approach: Option A — keyword / word-overlap grouping** (`scraper/cluster.py`).
Chosen over TF-IDF because it is fully **explainable** (every grouping reduces to "these
stories share these distinctive words"), needs no ML dependency, and — per the brief — a
simple approach implemented well beats a fragile complex one.

How it works:

1. Tokenize each article's **title + summary** into lowercase significant words, dropping
   stop words and short tokens. (Full body is stored for display but **excluded** from
   clustering — site boilerplate like "Continue reading" otherwise bridges unrelated
   stories.)
2. Two articles are linked if they share **≥ 2 distinctive words** *and* their **Jaccard
   overlap ≥ 0.2** (shared ÷ combined vocabulary).
3. Connected components of that graph are the clusters (so an evolving story A–B–C groups
   transitively).
4. Each cluster is labeled by its most frequent shared keywords; singletons use their own
   headline.

**How the parameters were picked.** Tuned on ~120 live articles by inspecting the
resulting clusters:

- A naive "share N words → same topic" with single-link connected components **collapsed
  77 unrelated stories into one blob** — a couple of long "bridge" articles chained
  everything together.
- Two guards fixed it: (a) a **document-frequency filter** ignoring words that appear in
  >15% of articles (generic terms like "people", "government"), and (b) the **Jaccard
  guard**, which kills bridges because a bridge article's large combined vocabulary drives
  its Jaccard low. With both, the same corpus produced clean clusters — e.g. the Bolton
  guilty-plea story correctly grouped BBC + NPR + Al Jazeera coverage together.
- Raising the shared-word count to 3–4 started *splitting* genuinely related cross-outlet
  coverage, so the Jaccard guard does the heavy lifting instead of a high absolute count.

**Known limitation.** It is lexical, not semantic — it matches *words*, not *meaning*. Two
outlets covering the same event with different vocabulary ("quake" vs "tremor", "PM" vs
"prime minister") can land in separate clusters, and it has no understanding of synonyms
or entities. A TF-IDF + cosine pass, or sentence-embeddings, would catch those — noted as
future work, not needed to demonstrate coherent clustering here.

### Run it

```bash
cd scraper
pip install -r requirements.txt
python pipeline.py            # scrape + extract + dedup + cluster
```

Writes to `../newspulse.db`. Override the path with `NEWSPULSE_DB=/path/to.db`.

---

## Part 2 — Node API (`/backend`)

Express + better-sqlite3. All config via env vars (see `backend/.env.example`) — no
hardcoded paths or secrets.

| Method & path               | Purpose |
| --------------------------- | ------- |
| `GET /clusters`             | All clusters: label, keywords, article count, time range. |
| `GET /clusters/:id`         | One cluster + its articles, sorted chronologically. `400` on bad id, `404` if missing. |
| `GET /timeline`             | Charting-ready shape: per cluster `start`/`end`/`articleCount`/`intensity`/`sources`, plus the overall range and the source list. Optional `?sources=BBC News,NPR` filter. |
| `POST /ingest/trigger`      | Runs the Python pipeline as a subprocess; returns a `jobId` (`202`). Re-uses an in-flight job instead of starting a second writer. |
| `GET /ingest/status/:jobId` | Job status (`running`/`completed`/`error`) + a log tail. `404` on unknown id. |
| `GET /health`              | Counts + last run, for uptime checks. |

**Timeline shape** is deliberately chart-friendly: not a raw list but explicit
`start`/`end` ISO timestamps per cluster (what a Gantt/timeline needs), an `articleCount`,
and an **`intensity`** metric (1–10) combining raw count with articles-per-hour, so a
burst of coverage reads as more intense than the same count spread over days.

### Run it

```bash
cd backend
npm install
cp .env.example .env
npm start                     # http://localhost:4000
```

---

## Part 3 — Next.js frontend (`/frontend`)

A **custom horizontal timeline** (no chart lib — built with positioned bars on a shared
time axis, so it never breaks on a dependency version): each cluster is a bar spanning its
earliest→latest article. It communicates "this topic was active during this window," not a
sorted list.

- **Cluster detail** — click any bar to open a drawer with the cluster's articles
  (headline, source badge, published time, link to the original).
- **Filter by source** — toggle chips to include/exclude outlets; the timeline and counts
  update live.
- **Refresh data** — calls `POST /ingest/trigger`, polls `GET /ingest/status/:jobId`, and
  reloads the timeline when the job completes.

**Stretch goals implemented:** **auto-refresh** (optional 30s polling of `/timeline`) and
**visual cluster sizing** (taller/bolder bars for higher-intensity clusters).

### Run it

```bash
cd frontend
npm install
cp .env.local.example .env.local      # NEXT_PUBLIC_API_BASE=http://localhost:4000
npm run dev                            # http://localhost:3000
```

---

## Part 4 — Deployment

**Step-by-step instructions: [`DEPLOYMENT.md`](./DEPLOYMENT.md).**

**What runs where, and why:**

| Component       | Platform | Notes |
| --------------- | -------- | ----- |
| Frontend        | **Vercel** | First-class Next.js host; set `NEXT_PUBLIC_API_BASE` to the backend URL. |
| Backend + pipeline | **Render** (Docker, from root `Dockerfile`) | One container runs the Node API *and* has Python available, so the API can spawn the pipeline (the brief's "triggered on-demand via the Node API" option). |
| Python pipeline | **On-demand via the Node API** | `POST /ingest/trigger` runs it as a subprocess; the API also self-seeds an empty DB in the background on boot. Optional schedulers: a Render cron poking the endpoint, or the GitHub Actions cron in `.github/workflows/ingest.yml`. |
| Database        | **SQLite** (in the container) | Co-locating writer + reader keeps it simple and free. Ephemeral on free tier — repopulated by the background self-seed and "Refresh data"; mount a disk (paid) to persist. |

Env vars are set in the hosting dashboards (never committed). `render.yaml` is a one-click
blueprint; the root `Dockerfile` builds the combined Node+Python image.

> **Note on the live URLs:** the codebase is deployment-ready (Dockerfile + render.yaml +
> Vercel config) but the hosted URLs must be created under the reviewer's own
> Vercel/Render accounts — fill them in here once deployed:
>
> - **Live frontend:** https://news-pulse-rosy-seven.vercel.app
> - **Live API:** https://newspulse-api-laxa.onrender.com (try `/health`, `/clusters`, `/timeline`)
>
> Both are on free tiers — the API sleeps after ~15 min idle and takes a few seconds to
> wake on the first request (allowed by the brief). Open the API `/health` URL first to
> wake it before demoing the frontend.

### Scaling notes (SQLite → Postgres)

SQLite is great here but assumes writer and reader share a disk. To split them across
hosts (or run many API instances), point `NEWSPULSE_DB` at a hosted Postgres and swap the
two small data layers (`scraper/db.py`, `backend/src/db.js`) — the schema is unchanged and
the rest of the system doesn't care.

---

## Part 5 — Video walkthrough

**🎥 Watch the walkthrough:** https://drive.google.com/file/d/1JqWL0fC2us2RgKvtiGENhgNjRrRQHpXG/view?usp=sharing

Script + talking points in [`VIDEO.md`](./VIDEO.md).

---

## Assumptions made

- "At least three feeds" → used **four** for richer cross-source clustering.
- Clustering runs over the **full corpus** each pipeline run (not just new articles) so
  evolving stories regroup; fine at this scale, would become incremental at large scale.
- Job state for ingest is **in-memory** in the API — correct for a single free-tier
  instance; a multi-instance deploy would move it to the DB/a queue.
- SQLite chosen as the shared DB (explicitly allowed) for zero-config local + free deploy.

## Quick start (all three, locally)

```bash
# 1. Scrape + cluster
cd scraper && pip install -r requirements.txt && python pipeline.py && cd ..
# 2. API  (terminal 2)
cd backend && npm install && cp .env.example .env && npm start
# 3. Frontend (terminal 3)
cd frontend && npm install && cp .env.local.example .env.local && npm run dev
# open http://localhost:3000
```
