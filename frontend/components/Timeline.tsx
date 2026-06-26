"use client";

import { useMemo } from "react";
import type { TimelineCluster } from "../lib/api";

interface Props {
  clusters: TimelineCluster[];
  rangeStart: string | null;
  rangeEnd: string | null;
  onSelect: (id: number) => void;
}

// A custom horizontal timeline. Each cluster is a bar spanning from its earliest to its
// latest article, positioned along a shared time axis — so you can literally see "this
// topic was active during this window." Bar height + boldness scale with the cluster's
// intensity metric (visual cluster sizing). Single-article clusters with a zero-width
// window render as a dot so they stay visible.
export default function Timeline({
  clusters,
  rangeStart,
  rangeEnd,
  onSelect,
}: Props) {
  const { start, end } = useMemo(() => {
    const s = rangeStart ? new Date(rangeStart).getTime() : Date.now();
    const e = rangeEnd ? new Date(rangeEnd).getTime() : Date.now();
    // Pad the range by 2% each side so edge bars aren't flush against the border.
    const span = Math.max(e - s, 1);
    return { start: s - span * 0.02, end: e + span * 0.02 };
  }, [rangeStart, rangeEnd]);

  const total = end - start || 1;
  const pct = (t: string) => ((new Date(t).getTime() - start) / total) * 100;

  const ticks = useMemo(() => buildTicks(start, end), [start, end]);

  // Sort by start time so the timeline reads left-to-right, earliest first.
  const sorted = useMemo(
    () =>
      [...clusters].sort(
        (a, b) => new Date(a.start).getTime() - new Date(b.start).getTime()
      ),
    [clusters]
  );

  if (!clusters.length) {
    return (
      <div className="empty">
        No clusters match the current filter. Try enabling more sources or
        refreshing data.
      </div>
    );
  }

  return (
    <div className="timeline-wrap">
      <div className="timeline">
        <div className="axis">
          {ticks.map((tk) => (
            <span
              key={tk.t}
              className="tick"
              style={{ left: `${((tk.t - start) / total) * 100}%` }}
            >
              {tk.label}
            </span>
          ))}
        </div>

        {ticks.map((tk) => (
          <div
            key={`g-${tk.t}`}
            className="gridline"
            style={{ left: `${((tk.t - start) / total) * 100}%` }}
          />
        ))}

        {sorted.map((c) => {
          const left = pct(c.start);
          const right = pct(c.end);
          const width = Math.max(right - left, 0);
          const isPoint = width < 0.8;
          // Map intensity (1..10) to a bar height for visual sizing.
          const height = 16 + Math.min(c.intensity, 10) * 2.2;

          return (
            <div className="row" key={c.id}>
              <div
                className={`bar${isPoint ? " point" : ""}`}
                style={{
                  left: `${left}%`,
                  width: isPoint ? undefined : `${width}%`,
                  height: `${height}px`,
                  opacity: 0.55 + Math.min(c.intensity, 10) * 0.045,
                }}
                title={`${c.label} — ${c.articleCount} article(s)\n${fmt(
                  c.start
                )} → ${fmt(c.end)}`}
                onClick={() => onSelect(c.id)}
              >
                {!isPoint && (
                  <>
                    <span className="bar-label">{c.label}</span>
                    <span className="count">{c.articleCount}</span>
                  </>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function fmt(iso: string): string {
  return new Date(iso).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

// Build ~6 evenly spaced, human-readable axis ticks across the range.
function buildTicks(start: number, end: number) {
  const COUNT = 6;
  const span = end - start;
  const ticks: { t: number; label: string }[] = [];
  const multiDay = span > 1000 * 60 * 60 * 36;
  for (let i = 0; i <= COUNT; i++) {
    const t = start + (span * i) / COUNT;
    const d = new Date(t);
    ticks.push({
      t,
      label: multiDay
        ? d.toLocaleDateString(undefined, { month: "short", day: "numeric" })
        : d.toLocaleTimeString(undefined, {
            hour: "2-digit",
            minute: "2-digit",
          }),
    });
  }
  return ticks;
}
