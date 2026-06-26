"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  fetchTimeline,
  triggerIngest,
  fetchJobStatus,
  type TimelineResponse,
} from "../lib/api";
import Timeline from "../components/Timeline";
import SourceFilter from "../components/SourceFilter";
import ClusterDetailDrawer from "../components/ClusterDetail";

export default function Home() {
  const [data, setData] = useState<TimelineResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [activeSources, setActiveSources] = useState<Set<string> | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [status, setStatus] = useState<{ msg: string; kind: string }>({
    msg: "",
    kind: "",
  });
  const [autoRefresh, setAutoRefresh] = useState(false);

  // --- load timeline -------------------------------------------------------
  const load = useCallback(async () => {
    try {
      const t = await fetchTimeline();
      setData(t);
      setError(null);
      // Initialize the source filter to "all on" the first time we see the sources.
      setActiveSources((prev) => prev ?? new Set(t.sources));
    } catch (e: any) {
      setError(e.message);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // --- auto-refresh (stretch goal): poll /timeline every 30s ---------------
  useEffect(() => {
    if (!autoRefresh) return;
    const id = setInterval(load, 30_000);
    return () => clearInterval(id);
  }, [autoRefresh, load]);

  // --- refresh button: trigger ingest, poll status, reload -----------------
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const onRefresh = async () => {
    if (refreshing) return;
    setRefreshing(true);
    setStatus({ msg: "Starting ingest…", kind: "" });
    try {
      const { jobId } = await triggerIngest();
      pollRef.current = setInterval(async () => {
        try {
          const s = await fetchJobStatus(jobId);
          if (s.status === "running") {
            setStatus({ msg: "Pipeline running — scraping & clustering…", kind: "" });
          } else if (s.status === "completed") {
            clearPoll();
            setStatus({ msg: "Done. Timeline updated.", kind: "good" });
            await load();
            setRefreshing(false);
          } else {
            clearPoll();
            setStatus({ msg: `Ingest failed: ${s.error || "unknown"}`, kind: "err" });
            setRefreshing(false);
          }
        } catch (e: any) {
          clearPoll();
          setStatus({ msg: `Status error: ${e.message}`, kind: "err" });
          setRefreshing(false);
        }
      }, 2500);
    } catch (e: any) {
      setStatus({ msg: `Could not start ingest: ${e.message}`, kind: "err" });
      setRefreshing(false);
    }
  };
  const clearPoll = () => {
    if (pollRef.current) clearInterval(pollRef.current);
    pollRef.current = null;
  };
  useEffect(() => () => clearPoll(), []);

  const toggleSource = (s: string) => {
    setActiveSources((prev) => {
      const next = new Set(prev ?? []);
      next.has(s) ? next.delete(s) : next.add(s);
      return next;
    });
  };

  // Client-side source filtering: keep clusters that include >=1 active source.
  const visibleClusters =
    data && activeSources
      ? data.clusters.filter((c) => c.sources.some((s) => activeSources.has(s)))
      : data?.clusters ?? [];

  const totalArticles =
    data?.clusters.reduce((n, c) => n + c.articleCount, 0) ?? 0;

  return (
    <main className="container">
      <div className="header">
        <div>
          <h1 className="title">News Pulse</h1>
          <p className="subtitle">
            Live articles from multiple RSS feeds, grouped into topic clusters and
            plotted on a timeline.
          </p>
        </div>
        <div className="toolbar">
          <label
            className="chip"
            style={{ cursor: "pointer" }}
            title="Poll the timeline every 30s"
          >
            <input
              type="checkbox"
              checked={autoRefresh}
              onChange={(e) => setAutoRefresh(e.target.checked)}
              style={{ accentColor: "var(--accent)" }}
            />
            Auto-refresh
          </label>
          <button className="btn" onClick={onRefresh} disabled={refreshing}>
            {refreshing ? <span className="spinner" /> : "↻ "}
            Refresh data
          </button>
        </div>
      </div>

      <div className={`statusline ${status.kind}`} style={{ margin: "6px 0 14px" }}>
        {status.msg}
      </div>

      {error && (
        <div className="panel" style={{ borderColor: "var(--danger)", marginBottom: 16 }}>
          <strong style={{ color: "var(--danger)" }}>Couldn’t reach the API.</strong>
          <div style={{ fontSize: 13, color: "var(--text-dim)", marginTop: 6 }}>
            {error}. Is the backend running at{" "}
            <code>{process.env.NEXT_PUBLIC_API_BASE || "http://localhost:4000"}</code>?
          </div>
        </div>
      )}

      {data && (
        <>
          <div className="panel" style={{ marginBottom: 16, display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", justifyContent: "space-between" }}>
            <div>
              <span className="stat">
                <span className="v">{visibleClusters.length}</span>
                <span className="l">clusters</span>
              </span>
              <span className="stat">
                <span className="v">{totalArticles}</span>
                <span className="l">articles</span>
              </span>
              <span className="stat">
                <span className="v">{data.sources.length}</span>
                <span className="l">sources</span>
              </span>
            </div>
            <SourceFilter
              allSources={data.sources}
              active={activeSources ?? new Set()}
              onToggle={toggleSource}
            />
          </div>

          <div className="panel">
            <Timeline
              clusters={visibleClusters}
              rangeStart={data.range.start}
              rangeEnd={data.range.end}
              onSelect={setSelected}
            />
            <div className="legend">
              <span>● Bar = a topic active from its earliest → latest article</span>
              <span>● Taller/bolder = more intense (more articles, tighter window)</span>
              <span>● Click a bar for the articles</span>
            </div>
          </div>
        </>
      )}

      {selected !== null && (
        <ClusterDetailDrawer
          clusterId={selected}
          onClose={() => setSelected(null)}
        />
      )}
    </main>
  );
}
