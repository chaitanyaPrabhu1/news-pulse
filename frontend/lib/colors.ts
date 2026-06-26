// Stable, deterministic color per source name so a source looks the same everywhere
// (filter chips, article badges) without hardcoding the source list.
const PALETTE = [
  "#4f8cff",
  "#7c5cff",
  "#34d399",
  "#fbbf24",
  "#f87171",
  "#22d3ee",
  "#f472b6",
  "#a3e635",
];

export function sourceColor(source: string): string {
  let hash = 0;
  for (let i = 0; i < source.length; i++) {
    hash = (hash * 31 + source.charCodeAt(i)) >>> 0;
  }
  return PALETTE[hash % PALETTE.length];
}
