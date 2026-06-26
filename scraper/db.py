"""SQLite persistence layer shared by the Python pipeline and (read) the Node API.

We use a single SQLite file so the whole stack is zero-config and re-runnable. The DB
path is configurable via the NEWSPULSE_DB env var so the same code runs locally and in
a deployed container that mounts a different volume.

Schema
------
articles  one row per unique article (deduped by url_hash)
clusters  one row per topic cluster from the most recent grouping run
runs      one row per pipeline execution (audit / "last updated" surface)

`article.cluster_id` is rewritten on every clustering pass, so clusters always reflect
the latest grouping while articles accumulate across runs.
"""

import os
import sqlite3
import hashlib
from datetime import datetime, timezone

DB_PATH = os.environ.get(
    "NEWSPULSE_DB",
    os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "newspulse.db"),
)


def url_hash(url: str) -> str:
    return hashlib.sha256(url.strip().encode("utf-8")).hexdigest()


def connect(db_path: str = None) -> sqlite3.Connection:
    path = db_path or DB_PATH
    conn = sqlite3.connect(path, timeout=30)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL;")
    conn.execute("PRAGMA foreign_keys=ON;")
    return conn


def init_db(conn: sqlite3.Connection) -> None:
    conn.executescript(
        """
        CREATE TABLE IF NOT EXISTS articles (
            id            INTEGER PRIMARY KEY AUTOINCREMENT,
            url_hash      TEXT UNIQUE NOT NULL,
            url           TEXT NOT NULL,
            source        TEXT NOT NULL,
            title         TEXT NOT NULL,
            summary       TEXT,
            body          TEXT,
            author        TEXT,
            published_at  TEXT NOT NULL,          -- ISO 8601 UTC
            fetched_at    TEXT NOT NULL,          -- ISO 8601 UTC
            cluster_id    INTEGER
        );

        CREATE TABLE IF NOT EXISTS clusters (
            id            INTEGER PRIMARY KEY,
            label         TEXT NOT NULL,
            keywords      TEXT,                   -- comma-separated top terms
            article_count INTEGER NOT NULL,
            start_time    TEXT,                   -- earliest article (ISO 8601 UTC)
            end_time      TEXT,                   -- latest article (ISO 8601 UTC)
            created_at    TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS runs (
            id            INTEGER PRIMARY KEY AUTOINCREMENT,
            started_at    TEXT NOT NULL,
            finished_at   TEXT,
            new_articles  INTEGER DEFAULT 0,
            total_articles INTEGER DEFAULT 0,
            cluster_count INTEGER DEFAULT 0,
            status        TEXT DEFAULT 'running'
        );

        CREATE INDEX IF NOT EXISTS idx_articles_cluster ON articles(cluster_id);
        CREATE INDEX IF NOT EXISTS idx_articles_published ON articles(published_at);
        CREATE INDEX IF NOT EXISTS idx_articles_source ON articles(source);
        """
    )
    conn.commit()


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def article_exists(conn: sqlite3.Connection, uh: str) -> bool:
    cur = conn.execute("SELECT 1 FROM articles WHERE url_hash = ? LIMIT 1", (uh,))
    return cur.fetchone() is not None


def insert_article(conn: sqlite3.Connection, art: dict) -> bool:
    """Insert one article. Returns True if newly inserted, False if it already existed.

    Dedup is enforced by the UNIQUE url_hash constraint, so concurrent/re-runs never
    store the same article twice.
    """
    try:
        conn.execute(
            """
            INSERT INTO articles
                (url_hash, url, source, title, summary, body, author, published_at, fetched_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                art["url_hash"],
                art["url"],
                art["source"],
                art["title"],
                art.get("summary"),
                art.get("body"),
                art.get("author"),
                art["published_at"],
                art["fetched_at"],
            ),
        )
        return True
    except sqlite3.IntegrityError:
        return False


def start_run(conn: sqlite3.Connection) -> int:
    cur = conn.execute(
        "INSERT INTO runs (started_at, status) VALUES (?, 'running')", (now_iso(),)
    )
    conn.commit()
    return cur.lastrowid


def finish_run(conn, run_id, new_articles, total_articles, cluster_count, status="ok"):
    conn.execute(
        """
        UPDATE runs SET finished_at = ?, new_articles = ?, total_articles = ?,
               cluster_count = ?, status = ? WHERE id = ?
        """,
        (now_iso(), new_articles, total_articles, cluster_count, status, run_id),
    )
    conn.commit()
