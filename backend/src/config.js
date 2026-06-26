import "dotenv/config";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..", "..");

// All config comes from env vars (12-factor). Sensible local defaults so the app runs
// out of the box, but nothing secret/host-specific is hardcoded.
export const config = {
  port: parseInt(process.env.PORT || "4000", 10),
  dbPath: process.env.NEWSPULSE_DB
    ? path.resolve(process.env.NEWSPULSE_DB)
    : path.join(repoRoot, "newspulse.db"),
  pythonBin: process.env.PYTHON_BIN || "python3",
  pipelineScript: process.env.PIPELINE_SCRIPT
    ? path.resolve(process.env.PIPELINE_SCRIPT)
    : path.join(repoRoot, "scraper", "pipeline.py"),
  corsOrigin: process.env.CORS_ORIGIN || "*",
};
