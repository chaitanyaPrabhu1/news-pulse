"""End-to-end pipeline: scrape new articles -> extract bodies -> store -> re-cluster.

Run directly:        python pipeline.py
Run from the API:    invoked as a subprocess by the Node backend (POST /ingest/trigger)

Re-runnable by design:
  * Articles are deduped on url_hash, so repeated runs only fetch + body-extract genuinely
    new URLs (existing ones are skipped before the expensive HTTP fetch).
  * Clustering always runs over the full corpus so an evolving story re-groups correctly
    as new articles arrive.
"""

import sys
import time
import traceback

from db import connect, init_db, insert_article, article_exists, start_run, finish_run, now_iso
from feeds import FEEDS
from ingest import fetch_feed
from extract import extract_body
from cluster import cluster_articles


def log(msg: str):
    print(f"[{now_iso()}] {msg}", flush=True)


def scrape(conn) -> int:
    """Fetch all feeds, insert new articles (with body extraction). Returns new count."""
    new_count = 0
    for feed in FEEDS:
        log(f"Fetching feed: {feed['source']}")
        try:
            entries = list(fetch_feed(feed["source"], feed["url"]))
        except Exception as e:
            log(f"  ! feed failed ({feed['source']}): {e}")
            continue

        log(f"  {len(entries)} entries in feed")
        for art in entries:
            if article_exists(conn, art["url_hash"]):
                continue  # dedup before the costly fetch
            # Only now do we fetch the full page body (graceful on failure).
            art["body"] = extract_body(art["url"])
            if insert_article(conn, art):
                new_count += 1
        conn.commit()
    return new_count


def recluster(conn) -> int:
    """Re-cluster the entire corpus and rewrite cluster tables. Returns cluster count."""
    rows = conn.execute(
        "SELECT id, title, summary, body, published_at FROM articles"
    ).fetchall()
    articles = [dict(r) for r in rows]
    if not articles:
        return 0

    clusters = cluster_articles(articles)

    # Map article id -> published_at for time-range computation.
    pub_by_id = {a["id"]: a["published_at"] for a in articles}

    conn.execute("DELETE FROM clusters")
    conn.execute("UPDATE articles SET cluster_id = NULL")

    for cid, c in clusters.items():
        times = sorted(pub_by_id[aid] for aid in c["article_ids"])
        conn.execute(
            """
            INSERT INTO clusters
                (id, label, keywords, article_count, start_time, end_time, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (
                cid,
                c["label"],
                ",".join(c["keywords"]),
                len(c["article_ids"]),
                times[0],
                times[-1],
                now_iso(),
            ),
        )
        for aid in c["article_ids"]:
            conn.execute("UPDATE articles SET cluster_id = ? WHERE id = ?", (cid, aid))

    conn.commit()
    return len(clusters)


def run() -> dict:
    conn = connect()
    init_db(conn)
    run_id = start_run(conn)
    log(f"Pipeline run #{run_id} starting")
    try:
        new_articles = scrape(conn)
        log(f"Inserted {new_articles} new articles")
        cluster_count = recluster(conn)
        total = conn.execute("SELECT COUNT(*) AS c FROM articles").fetchone()["c"]
        log(f"Clustered {total} articles into {cluster_count} clusters")
        finish_run(conn, run_id, new_articles, total, cluster_count, "ok")
        return {
            "run_id": run_id,
            "new_articles": new_articles,
            "total_articles": total,
            "clusters": cluster_count,
        }
    except Exception as e:
        log(f"Pipeline failed: {e}")
        traceback.print_exc()
        try:
            finish_run(conn, run_id, 0, 0, 0, "error")
        except Exception:
            pass
        raise
    finally:
        conn.close()


if __name__ == "__main__":
    result = run()
    log(f"DONE: {result}")
    # Non-zero exit on total failure lets the Node job-runner mark the job failed.
    sys.exit(0)
