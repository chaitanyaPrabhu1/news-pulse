"use client";

import { useEffect, useState } from "react";
import { fetchCluster, type ClusterDetail } from "../lib/api";
import { sourceColor } from "../lib/colors";

interface Props {
  clusterId: number;
  onClose: () => void;
}

// Slide-in drawer showing a cluster's articles (headline, source, time, link),
// sorted chronologically. Opened by clicking a bar on the timeline.
export default function ClusterDetailDrawer({ clusterId, onClose }: Props) {
  const [data, setData] = useState<ClusterDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    setData(null);
    setError(null);
    fetchCluster(clusterId)
      .then((d) => alive && setData(d))
      .catch((e) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, [clusterId]);

  // Close on Escape.
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [onClose]);

  return (
    <div className="overlay" onClick={onClose}>
      <div className="drawer" onClick={(e) => e.stopPropagation()}>
        <button className="closeX" onClick={onClose} aria-label="Close">
          ×
        </button>

        {error && <p className="statusline err">Failed to load: {error}</p>}
        {!data && !error && (
          <p className="statusline">
            <span className="spinner" />
            Loading cluster…
          </p>
        )}

        {data && (
          <>
            <h2>{data.label}</h2>
            <div style={{ margin: "6px 0 12px" }}>
              {data.keywords.map((k) => (
                <span className="kw" key={k}>
                  {k}
                </span>
              ))}
            </div>
            <div style={{ marginBottom: 18, color: "var(--text-dim)", fontSize: 13 }}>
              {data.articleCount} article{data.articleCount !== 1 ? "s" : ""} ·{" "}
              {fmtRange(data.timeRange.start, data.timeRange.end)}
            </div>

            {data.articles.map((a) => (
              <div className="article" key={a.id}>
                <a href={a.url} target="_blank" rel="noopener noreferrer">
                  <strong>{a.title}</strong>
                </a>
                {a.summary && (
                  <div style={{ fontSize: 13, color: "var(--text-dim)", marginTop: 4 }}>
                    {a.summary}
                  </div>
                )}
                <div className="meta">
                  <span
                    className="src-badge"
                    style={{ background: sourceColor(a.source) }}
                  >
                    {a.source}
                  </span>
                  <span>{fmtDate(a.publishedAt)}</span>
                  {a.author && <span>· {a.author}</span>}
                </div>
              </div>
            ))}
          </>
        )}
      </div>
    </div>
  );
}

function fmtDate(iso: string): string {
  return new Date(iso).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function fmtRange(a: string, b: string): string {
  if (a === b) return fmtDate(a);
  return `${fmtDate(a)} → ${fmtDate(b)}`;
}
