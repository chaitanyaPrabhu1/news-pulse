"""Topic clustering — Option A: keyword / word-overlap grouping.

Why this approach (see README for the full writeup):
  * No NLP model or scikit-learn dependency — pure Python, runs anywhere, and is fully
    explainable: every grouping decision reduces to "these two stories share >= N
    significant words."
  * A simple approach implemented well beats a fragile complex one (per the brief).

How it works:
  1. Tokenize title + summary (+ a slice of body) into lowercase significant words,
     dropping stop words and very short tokens.
  2. Build a graph where two articles are connected if they share at least
     SHARED_WORDS_THRESHOLD significant words.
  3. Connected components of that graph are the clusters (transitive grouping — A~B and
     B~C puts A, B, C together, which is what you want for an evolving story).
  4. Label each cluster by its most frequent shared keywords.

Two guards stop unrelated stories from being merged (we tuned both on live feeds):

  1. Document-frequency filter (MAX_DOC_FREQ_RATIO) — words appearing in >15% of all
     articles are "generic" and ignored when measuring overlap. This is a lightweight
     IDF idea: without it, common-but-not-stop words ("people", "country", "government")
     bridge unrelated stories.

  2. Jaccard guard (JACCARD_THRESHOLD) — beyond an absolute shared-word count we also
     require shared / combined-vocabulary >= 0.2. Plain single-link connected components
     chains everything together: one long "bridge" article that happens to share a couple
     of words with two different stories silently merges them, and on ~120 live articles
     that collapsed 77 unrelated stories into one blob. Jaccard kills those bridges,
     because a bridge article's large combined vocabulary drives its Jaccard low.

Threshold choice: SHARED_WORDS_THRESHOLD=2 distinctive words AND JACCARD_THRESHOLD=0.2.
Real same-story headlines (often near-duplicate wire copy across outlets) clear both
comfortably; unrelated stories clear neither. Raising the shared count to 3-4 started
splitting genuinely-related cross-outlet coverage, so the Jaccard guard does the heavy
lifting instead.
"""

import re
from collections import Counter, defaultdict

SHARED_WORDS_THRESHOLD = 2
JACCARD_THRESHOLD = 0.2
MIN_TOKEN_LEN = 3
MAX_DOC_FREQ_RATIO = 0.15

# Compact English stop-word list (articles, prepositions, auxiliaries) plus a few
# news-wire filler words that otherwise dominate overlap ("say", "new", "report").
STOP_WORDS = set(
    """
    a an the and or but if then else when while of to in on at by for with from into
    over under again further is are was were be been being have has had do does did
    will would shall should can could may might must this that these those it its it's
    he she they them his her their we you i me my our your as so than too very just
    not no nor only own same s t don now about after before above below up down out off
    new says say said report reports told tells according amid against amid more most
    some such other which who whom what how why where there here all any each few how
    why latest live update updates news world uk us u.s america american first
    monday tuesday wednesday thursday friday saturday sunday january february march
    april may june july august september october november december week year years
    day days time times continue reading read watch video photo photograph image
    getty reuters bbc npr guardian aljazeera could would also one two three best
    """.split()
)

_TOKEN_RE = re.compile(r"[a-zA-Z][a-zA-Z'\-]+")


def tokenize(text: str) -> set:
    words = _TOKEN_RE.findall((text or "").lower())
    return {
        w.strip("-'")
        for w in words
        if len(w) >= MIN_TOKEN_LEN and w not in STOP_WORDS
    }


def article_tokens(article: dict) -> set:
    """Significant-word set for an article.

    We deliberately cluster on title + summary only. The fetched full body is stored for
    display, but feeding it into clustering pulls in site boilerplate ("Continue
    reading", bylines, cookie notices) that is shared across unrelated stories and
    collapses everything into one giant cluster. Headline + summary is the clean,
    high-signal text that distinguishes one story from another.
    """
    text = " ".join(
        filter(None, [article.get("title", ""), article.get("summary", "")])
    )
    return tokenize(text)


class _UnionFind:
    def __init__(self, n):
        self.parent = list(range(n))

    def find(self, x):
        while self.parent[x] != x:
            self.parent[x] = self.parent[self.parent[x]]
            x = self.parent[x]
        return x

    def union(self, a, b):
        ra, rb = self.find(a), self.find(b)
        if ra != rb:
            self.parent[ra] = rb


def cluster_articles(articles: list) -> dict:
    """Group articles by shared-keyword overlap.

    Returns {cluster_id: {"article_ids": [...], "label": str, "keywords": [...]}}.
    `articles` is a list of dicts each having at least id, title, summary, body.
    """
    n = len(articles)
    raw_tokens = [article_tokens(a) for a in articles]

    # Document frequency per term across the corpus.
    doc_freq = Counter()
    for toks in raw_tokens:
        doc_freq.update(toks)

    # Drop generic high-frequency terms from each article's "distinctive" token set used
    # for matching. We keep the raw set for labeling so labels stay readable.
    max_df = max(2, int(MAX_DOC_FREQ_RATIO * n))
    token_sets = [
        {t for t in toks if doc_freq[t] <= max_df} for toks in raw_tokens
    ]

    # Inverted index term -> [article indices] over the distinctive tokens, so we only
    # compare articles that share at least one distinctive term (avoids O(n^2) pairs).
    term_index = defaultdict(list)
    for i, toks in enumerate(token_sets):
        for tok in toks:
            term_index[tok].append(i)

    uf = _UnionFind(n)
    checked = set()
    for indices in term_index.values():
        for a in range(len(indices)):
            for b in range(a + 1, len(indices)):
                i, j = indices[a], indices[b]
                key = (i, j) if i < j else (j, i)
                if key in checked:
                    continue
                checked.add(key)
                inter = len(token_sets[i] & token_sets[j])
                if inter < SHARED_WORDS_THRESHOLD:
                    continue
                union = len(token_sets[i] | token_sets[j])
                jaccard = inter / union if union else 0.0
                if jaccard >= JACCARD_THRESHOLD:
                    uf.union(i, j)

    groups = defaultdict(list)
    for i in range(n):
        groups[uf.find(i)].append(i)

    clusters = {}
    next_id = 1
    for member_indices in groups.values():
        # Build label from the most common significant words across the cluster.
        word_freq = Counter()
        for idx in member_indices:
            word_freq.update(token_sets[idx])
        top = [w for w, _ in word_freq.most_common(3)]
        label = build_label(articles, member_indices, top)
        clusters[next_id] = {
            "article_ids": [articles[i]["id"] for i in member_indices],
            "label": label,
            "keywords": top,
        }
        next_id += 1

    return clusters


def build_label(articles, member_indices, top_words):
    """Human-readable cluster label.

    Singletons get the article's own (truncated) headline, which reads better than one
    stray keyword. Multi-article clusters get a Title-Cased join of their top shared
    terms.
    """
    if len(member_indices) == 1:
        title = articles[member_indices[0]]["title"]
        return title[:80] + ("…" if len(title) > 80 else "")
    if not top_words:
        return "Misc"
    return " · ".join(w.capitalize() for w in top_words)
