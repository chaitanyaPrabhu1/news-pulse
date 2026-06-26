# Video Walkthrough Script (2–3 min)

Record with Loom/OBS, share an unlisted link. Suggested flow, mapped to the rubric.

## 1. Live demo of the timeline (30–45s)

- Open the deployed frontend. "This is News Pulse — it pulls live articles from BBC, NPR,
  The Guardian and Al Jazeera, groups them into topic clusters, and plots each cluster on
  this timeline."
- Point at a bar: "Each bar is one topic, spanning from its earliest to its latest
  article — so you can see when a story was active. Taller, bolder bars are more intense."
- Click a multi-source cluster (e.g. a story covered by several outlets). "Clicking opens
  the articles — headline, source, time, and a link to the original."
- Toggle a source chip off/on. "I can filter by outlet." Click **Refresh data**: "this
  triggers the Python pipeline on the backend, polls until it's done, and updates."

## 2. How topic grouping works (45–60s)

- Show `scraper/cluster.py`. "I used keyword/word-overlap grouping — no ML, fully
  explainable."
- Walk it: tokenize title + summary → drop stop words and corpus-generic words (a
  document-frequency filter) → two articles link if they share ≥2 distinctive words **and**
  their Jaccard overlap ≥0.2 → connected components are the clusters → label from the top
  shared words.
- "The Jaccard guard is the key bit — without it a couple of long bridge articles chained
  everything into one giant cluster."

## 3. One hard problem + how I solved it (30–45s)

- "My first run collapsed 77 unrelated stories into one cluster." Show the over-merge.
- "Two causes: full-article boilerplate ('Continue reading') shared across pages, and
  single-link chaining. I fixed it by clustering on title+summary only, adding a
  document-frequency filter for generic words, and requiring a Jaccard overlap — not just
  a raw shared-word count. After that the same data produced clean clusters, including
  correctly merging the Bolton story across BBC, NPR and Al Jazeera."

## 4. One thing I'd improve with more time (15–20s)

- "It's lexical, not semantic — different wording for the same event can split. I'd add a
  TF-IDF or sentence-embedding similarity pass to catch synonym/entity matches, and make
  clustering incremental instead of recomputing the whole corpus each run."
