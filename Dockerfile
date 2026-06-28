# Combined image: Node API + Python pipeline in one container.
#
# Why combined: the simplest correct deploy for a SQLite-backed system is to keep the
# writer (Python pipeline) and reader (Node API) on the same host sharing one DB file on
# a persistent disk. The API triggers the pipeline as a subprocess (POST /ingest/trigger),
# exactly as the assessment suggests ("triggered on-demand via the Node API"). For a
# multi-host setup you'd swap SQLite for hosted Postgres — see README "Scaling notes".

FROM node:20-bookworm-slim

# Python 3 for the scraper/clustering pipeline.
RUN apt-get update \
    && apt-get install -y --no-install-recommends python3 python3-pip python3-venv \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Python deps (isolated venv so we never fight the system Python).
COPY scraper/requirements.txt ./scraper/requirements.txt
RUN python3 -m venv /opt/venv \
    && /opt/venv/bin/pip install --no-cache-dir -r scraper/requirements.txt
ENV PATH="/opt/venv/bin:$PATH"

# Node deps.
COPY backend/package.json backend/package-lock.json* ./backend/
RUN cd backend && npm install --omit=dev

# App source.
COPY scraper ./scraper
COPY backend ./backend

# Shared SQLite DB. If a persistent disk is mounted at /data (paid plans) the data
# survives restarts; on free tiers /data is ephemeral and the boot-time ingest below
# simply regenerates it. We create the dir so it works either way.
RUN mkdir -p /data
ENV NEWSPULSE_DB=/data/newspulse.db
ENV PYTHON_BIN=/opt/venv/bin/python3
ENV PIPELINE_SCRIPT=/app/scraper/pipeline.py
ENV PORT=4000
EXPOSE 4000

# Start the API immediately for a fast cold start. The server itself kicks off a
# one-off background ingest if the DB is empty (see backend/src/server.js), so data
# populates within ~20s without blocking startup or failing health checks.
CMD ["node", "backend/src/server.js"]
