"use client";

import { sourceColor } from "../lib/colors";

interface Props {
  allSources: string[];
  active: Set<string>;
  onToggle: (source: string) => void;
}

// Toggle chips for filtering the timeline by news source.
export default function SourceFilter({ allSources, active, onToggle }: Props) {
  return (
    <div className="source-filter">
      <span style={{ fontSize: 13, color: "var(--text-dim)", marginRight: 4 }}>
        Sources:
      </span>
      {allSources.map((s) => {
        const isActive = active.has(s);
        return (
          <button
            key={s}
            className={`chip ${isActive ? "active" : "inactive"}`}
            onClick={() => onToggle(s)}
            aria-pressed={isActive}
          >
            <span className="dot" style={{ background: sourceColor(s) }} />
            {s}
          </button>
        );
      })}
    </div>
  );
}
