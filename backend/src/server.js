import express from "express";
import cors from "cors";
import { config } from "./config.js";
import { router } from "./routes.js";
import { getDb } from "./db.js";
import { triggerIngest } from "./jobs.js";

const app = express();

app.use(express.json());
app.use(
  cors({
    origin: config.corsOrigin === "*" ? true : config.corsOrigin.split(","),
  })
);

// Open the DB on boot so a bad path fails fast and loudly.
getDb();

app.get("/", (req, res) => {
  res.json({
    service: "News Pulse API",
    endpoints: [
      "GET /clusters",
      "GET /clusters/:id",
      "GET /timeline",
      "POST /ingest/trigger",
      "GET /ingest/status/:jobId",
      "GET /health",
    ],
  });
});

app.use(router);

// 404 for anything unmatched.
app.use((req, res) => {
  res.status(404).json({ error: `Not found: ${req.method} ${req.path}` });
});

// Central error handler -> 500 with a safe message (never leaks stack to clients).
app.use((err, req, res, next) => {
  console.error("[error]", err);
  res.status(500).json({ error: "Internal server error" });
});

app.listen(config.port, () => {
  console.log(`News Pulse API listening on :${config.port}`);
  console.log(`  DB: ${config.dbPath}`);
  console.log(`  pipeline: ${config.pythonBin} ${config.pipelineScript}`);
  maybeSeed();
});

// On a fresh boot with an empty DB (e.g. a free-tier cold start where SQLite is
// ephemeral), kick off a one-off ingest in the background so the timeline self-populates
// within ~20s. Non-blocking: the API is already serving. Skipped if data already exists
// or if SEED_ON_EMPTY=false. Failures are non-fatal — the UI's "Refresh data" still works.
function maybeSeed() {
  if (process.env.SEED_ON_EMPTY === "false") return;
  try {
    const count = getDb().prepare("SELECT COUNT(*) AS c FROM articles").get().c;
    if (count === 0) {
      console.log("DB empty — starting background ingest to seed data…");
      triggerIngest();
    }
  } catch (err) {
    console.error("[seed] skipped:", err.message);
  }
}
