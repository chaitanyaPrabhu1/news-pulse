import Database from "better-sqlite3";
import { config } from "./config.js";

// Single shared read connection. The Python pipeline is the writer; the API mostly reads
// and only touches `runs`/triggering indirectly. WAL mode (set by Python) lets the API
// read concurrently while the pipeline writes.
let db;

export function getDb() {
  if (!db) {
    db = new Database(config.dbPath, { fileMustExist: false });
    db.pragma("journal_mode=WAL");
    ensureSchema(db);
  }
  return db;
}

// Mirror the Python schema so the API works even if it boots before the pipeline has
// ever run (returns empty lists instead of crashing on a missing table).
function ensureSchema(d) {
  d.exec(`
    CREATE TABLE IF NOT EXISTS articles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      url_hash TEXT UNIQUE NOT NULL,
      url TEXT NOT NULL,
      source TEXT NOT NULL,
      title TEXT NOT NULL,
      summary TEXT,
      body TEXT,
      author TEXT,
      published_at TEXT NOT NULL,
      fetched_at TEXT NOT NULL,
      cluster_id INTEGER
    );
    CREATE TABLE IF NOT EXISTS clusters (
      id INTEGER PRIMARY KEY,
      label TEXT NOT NULL,
      keywords TEXT,
      article_count INTEGER NOT NULL,
      start_time TEXT,
      end_time TEXT,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS runs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      started_at TEXT NOT NULL,
      finished_at TEXT,
      new_articles INTEGER DEFAULT 0,
      total_articles INTEGER DEFAULT 0,
      cluster_count INTEGER DEFAULT 0,
      status TEXT DEFAULT 'running'
    );
  `);
}
