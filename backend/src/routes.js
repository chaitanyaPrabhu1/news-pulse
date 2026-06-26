import { Router } from "express";
import { getDb } from "./db.js";
import { triggerIngest, getJob, publicJob } from "./jobs.js";

export const router = Router();

// ---- helpers ---------------------------------------------------------------

function clusterTimeRange(row) {
  return { start: row.start_time, end: row.end_time };
}

// A size/intensity metric for the timeline. We combine raw article count with how
// "bursty" the cluster is (articles per hour of its active window) so a 5-article
// story that broke in one hour reads as more intense than 5 articles over two days.
function intensity(articleCount, startTime, endTime) {
  const start = new Date(startTime).getTime();
  const end = new Date(endTime).getTime();
  const hours = Math.max((end - start) / 3_600_000, 0.5); // floor at 30 min
  const perHour = articleCount / hours;
  // Normalize to a 1..10 scale that the frontend can map to marker size.
  return Math.round(Math.min(10, Math.max(1, articleCount + perHour)));
}

// ---- GET /clusters ---------------------------------------------------------
// List of topic clusters: label, article count, time range.
router.get("/clusters", (req, res, next) => {
  try {
    const db = getDb();
    const rows = db
      .prepare(
        `SELECT id, label, keywords, article_count, start_time, end_time
         FROM clusters
         ORDER BY article_count DESC, end_time DESC`
      )
      .all();

    res.json(
      rows.map((r) => ({
        id: r.id,
        label: r.label,
        keywords: (r.keywords || "").split(",").filter(Boolean),
        articleCount: r.article_count,
        timeRange: clusterTimeRange(r),
      }))
    );
  } catch (err) {
    next(err);
  }
});

// ---- GET /clusters/:id -----------------------------------------------------
// Full cluster detail with all articles, sorted chronologically.
router.get("/clusters/:id", (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: "Invalid cluster id" });
    }

    const db = getDb();
    const cluster = db
      .prepare(
        `SELECT id, label, keywords, article_count, start_time, end_time, created_at
         FROM clusters WHERE id = ?`
      )
      .get(id);

    if (!cluster) {
      return res.status(404).json({ error: `Cluster ${id} not found` });
    }

    const articles = db
      .prepare(
        `SELECT id, url, source, title, summary, author, published_at
         FROM articles WHERE cluster_id = ?
         ORDER BY published_at ASC`
      )
      .all(id);

    res.json({
      id: cluster.id,
      label: cluster.label,
      keywords: (cluster.keywords || "").split(",").filter(Boolean),
      articleCount: cluster.article_count,
      timeRange: clusterTimeRange(cluster),
      articles: articles.map((a) => ({
        id: a.id,
        title: a.title,
        source: a.source,
        summary: a.summary,
        author: a.author,
        url: a.url,
        publishedAt: a.published_at,
      })),
    });
  } catch (err) {
    next(err);
  }
});

// ---- GET /timeline ---------------------------------------------------------
// Clusters shaped for a charting library: start/end timestamps, count, intensity.
// Optional ?sources=BBC News,NPR filters clusters to those containing the given sources.
router.get("/timeline", (req, res, next) => {
  try {
    const db = getDb();
    const sourceFilter = (req.query.sources || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);

    const rows = db
      .prepare(
        `SELECT id, label, keywords, article_count, start_time, end_time
         FROM clusters ORDER BY start_time ASC`
      )
      .all();

    // Distinct source list powers the frontend's source-filter toggles.
    const sources = db
      .prepare(`SELECT DISTINCT source FROM articles ORDER BY source`)
      .all()
      .map((r) => r.source);

    let items = rows.map((r) => {
      // Which sources are represented in this cluster (for filtering + chips).
      const clusterSources = db
        .prepare(
          `SELECT DISTINCT source FROM articles WHERE cluster_id = ? ORDER BY source`
        )
        .all(r.id)
        .map((s) => s.source);

      return {
        id: r.id,
        label: r.label,
        keywords: (r.keywords || "").split(",").filter(Boolean),
        start: r.start_time,
        end: r.end_time,
        articleCount: r.article_count,
        intensity: intensity(r.article_count, r.start_time, r.end_time),
        sources: clusterSources,
      };
    });

    if (sourceFilter.length) {
      items = items.filter((it) =>
        it.sources.some((s) => sourceFilter.includes(s))
      );
    }

    const overallStart = items.length
      ? items.reduce((m, it) => (it.start < m ? it.start : m), items[0].start)
      : null;
    const overallEnd = items.length
      ? items.reduce((m, it) => (it.end > m ? it.end : m), items[0].end)
      : null;

    res.json({
      range: { start: overallStart, end: overallEnd },
      sources,
      clusters: items,
    });
  } catch (err) {
    next(err);
  }
});

// ---- POST /ingest/trigger --------------------------------------------------
// Kicks off the Python pipeline as a subprocess; returns a job id to poll.
router.post("/ingest/trigger", (req, res, next) => {
  try {
    const { jobId, reused } = triggerIngest();
    res.status(202).json({
      jobId,
      reused,
      status: "running",
      message: reused
        ? "An ingest job is already running; returning its id."
        : "Ingest job started.",
    });
  } catch (err) {
    next(err);
  }
});

// ---- GET /ingest/status/:jobId ---------------------------------------------
router.get("/ingest/status/:jobId", (req, res, next) => {
  try {
    const job = getJob(req.params.jobId);
    if (!job) {
      return res.status(404).json({ error: "Unknown job id" });
    }
    res.json(publicJob(job));
  } catch (err) {
    next(err);
  }
});

// ---- GET /health -----------------------------------------------------------
router.get("/health", (req, res) => {
  const db = getDb();
  const counts = {
    articles: db.prepare("SELECT COUNT(*) AS c FROM articles").get().c,
    clusters: db.prepare("SELECT COUNT(*) AS c FROM clusters").get().c,
  };
  const lastRun = db
    .prepare("SELECT * FROM runs ORDER BY id DESC LIMIT 1")
    .get();
  res.json({ status: "ok", ...counts, lastRun: lastRun || null });
});
