"""RSS ingestion: parse feeds, normalize heterogeneous entries into one schema.

Feeds disagree on field names, date formats, and which fields are even present. This
module hides all of that behind `fetch_feed()` which yields uniform dicts.
"""

import time
import calendar
import feedparser
from datetime import datetime, timezone
from dateutil import parser as dateparser

from db import url_hash, now_iso
from extract import extract_body


def _normalize_date(entry) -> str:
    """Return an ISO 8601 UTC timestamp for an entry, with several fallbacks.

    Order of preference:
      1. feedparser's pre-parsed published/updated struct_time (handles most formats)
      2. raw string fields parsed leniently by dateutil
      3. current time (so an article missing pubDate still lands on the timeline)
    """
    for key in ("published_parsed", "updated_parsed"):
        st = entry.get(key)
        if st:
            return datetime.fromtimestamp(calendar.timegm(st), tz=timezone.utc).isoformat()

    for key in ("published", "updated", "pubDate", "date"):
        raw = entry.get(key)
        if raw:
            try:
                dt = dateparser.parse(raw)
                if dt.tzinfo is None:
                    dt = dt.replace(tzinfo=timezone.utc)
                return dt.astimezone(timezone.utc).isoformat()
            except Exception:
                continue

    return now_iso()


def _normalize_summary(entry) -> str:
    """Pick the best short text field across the <description>/<content:encoded> split."""
    if entry.get("summary"):
        return _strip_html(entry["summary"])
    content = entry.get("content")
    if content and isinstance(content, list) and content:
        return _strip_html(content[0].get("value", ""))
    return ""


def _strip_html(text: str) -> str:
    from bs4 import BeautifulSoup
    return BeautifulSoup(text or "", "lxml").get_text(" ", strip=True)


def fetch_feed(source: str, url: str):
    """Yield normalized article dicts for one feed. Tolerant of malformed feeds."""
    parsed = feedparser.parse(url)
    for entry in parsed.entries:
        link = entry.get("link")
        title = entry.get("title")
        if not link or not title:
            continue  # an entry with no link or title is unusable
        yield {
            "url": link,
            "url_hash": url_hash(link),
            "source": source,
            "title": _strip_html(title),
            "summary": _normalize_summary(entry),
            "author": entry.get("author"),
            "published_at": _normalize_date(entry),
            "fetched_at": now_iso(),
            "body": None,  # filled in lazily only for new articles
        }
