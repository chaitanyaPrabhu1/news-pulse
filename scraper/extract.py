"""Full-article body extraction.

RSS gives us a headline + short summary. For richer clustering we also fetch the live
article page and pull the main body text. We deliberately avoid newspaper3k/trafilatura
(heavy, flaky on new Python builds) and use requests + BeautifulSoup with a small set of
heuristics. Any page that fails to fetch or parse degrades gracefully to an empty body —
clustering still works off the headline + summary.
"""

import re
import requests
from bs4 import BeautifulSoup

HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 "
        "(KHTML, like Gecko) Chrome/124.0 Safari/537.36 NewsPulse/1.0"
    )
}

# Tags whose text is never article body.
_STRIP_TAGS = ["script", "style", "nav", "header", "footer", "aside", "form", "figure"]


def _clean(text: str) -> str:
    return re.sub(r"\s+", " ", text or "").strip()


def extract_body(url: str, timeout: int = 12) -> str:
    """Return main body text for `url`, or "" on any failure (never raises)."""
    try:
        resp = requests.get(url, headers=HEADERS, timeout=timeout)
        resp.raise_for_status()
    except Exception:
        return ""

    try:
        soup = BeautifulSoup(resp.text, "lxml")
    except Exception:
        return ""

    for tag in soup(_STRIP_TAGS):
        tag.decompose()

    # Prefer a semantic <article> container; fall back to the densest <div>/<main>.
    container = soup.find("article") or soup.find("main") or soup.body
    if container is None:
        return ""

    paragraphs = [
        _clean(p.get_text())
        for p in container.find_all("p")
        if len(_clean(p.get_text())) > 40  # drop captions / boilerplate one-liners
    ]
    body = " ".join(paragraphs)

    # Cap stored body so the DB stays small and clustering stays fast.
    return body[:8000]
