import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { config } from "./config.js";

// In-memory job registry. Good enough for a single-instance free-tier deploy; for
// horizontal scaling this would move to the DB or a queue (noted in README).
const jobs = new Map();

// Prevent overlapping pipeline runs (they'd fight over the same SQLite writer).
let activeJobId = null;

export function getJob(id) {
  return jobs.get(id) || null;
}

export function triggerIngest() {
  if (activeJobId && jobs.get(activeJobId)?.status === "running") {
    // Idempotent-ish: return the already-running job instead of starting a second one.
    return { jobId: activeJobId, reused: true };
  }

  const jobId = randomUUID();
  const job = {
    id: jobId,
    status: "running",
    startedAt: new Date().toISOString(),
    finishedAt: null,
    result: null,
    error: null,
    log: [],
  };
  jobs.set(jobId, job);
  activeJobId = jobId;

  const child = spawn(config.pythonBin, [config.pipelineScript], {
    cwd: config.pipelineScript.replace(/\/[^/]+$/, ""),
    env: { ...process.env, NEWSPULSE_DB: config.dbPath },
  });

  child.stdout.on("data", (d) => job.log.push(d.toString()));
  child.stderr.on("data", (d) => job.log.push(d.toString()));

  child.on("error", (err) => {
    job.status = "error";
    job.error = `Failed to start pipeline: ${err.message}`;
    job.finishedAt = new Date().toISOString();
    if (activeJobId === jobId) activeJobId = null;
  });

  child.on("close", (code) => {
    job.finishedAt = new Date().toISOString();
    if (code === 0) {
      job.status = "completed";
      // Surface the final DONE line if present.
      const tail = job.log.join("").trim().split("\n").slice(-1)[0] || "";
      job.result = tail;
    } else {
      job.status = "error";
      job.error = `Pipeline exited with code ${code}`;
    }
    if (activeJobId === jobId) activeJobId = null;
  });

  return { jobId, reused: false };
}

// Trim the log we expose so a status poll stays small.
export function publicJob(job) {
  if (!job) return null;
  return {
    jobId: job.id,
    status: job.status,
    startedAt: job.startedAt,
    finishedAt: job.finishedAt,
    result: job.result,
    error: job.error,
    logTail: job.log.join("").trim().split("\n").slice(-8),
  };
}
