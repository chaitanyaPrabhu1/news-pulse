// Thin typed client for the News Pulse backend.

export const API_BASE =
  process.env.NEXT_PUBLIC_API_BASE || "http://localhost:4000";

export interface TimelineCluster {
  id: number;
  label: string;
  keywords: string[];
  start: string; // ISO
  end: string; // ISO
  articleCount: number;
  intensity: number; // 1..10
  sources: string[];
}

export interface TimelineResponse {
  range: { start: string | null; end: string | null };
  sources: string[];
  clusters: TimelineCluster[];
}

export interface Article {
  id: number;
  title: string;
  source: string;
  summary: string | null;
  author: string | null;
  url: string;
  publishedAt: string;
}

export interface ClusterDetail {
  id: number;
  label: string;
  keywords: string[];
  articleCount: number;
  timeRange: { start: string; end: string };
  articles: Article[];
}

export interface JobStatus {
  jobId: string;
  status: "running" | "completed" | "error";
  startedAt: string;
  finishedAt: string | null;
  result: string | null;
  error: string | null;
  logTail: string[];
}

async function getJSON<T>(path: string): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, { cache: "no-store" });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || `Request failed: ${res.status}`);
  }
  return res.json();
}

export function fetchTimeline(sources?: string[]): Promise<TimelineResponse> {
  const q =
    sources && sources.length
      ? `?sources=${encodeURIComponent(sources.join(","))}`
      : "";
  return getJSON<TimelineResponse>(`/timeline${q}`);
}

export function fetchCluster(id: number): Promise<ClusterDetail> {
  return getJSON<ClusterDetail>(`/clusters/${id}`);
}

export async function triggerIngest(): Promise<{ jobId: string }> {
  const res = await fetch(`${API_BASE}/ingest/trigger`, { method: "POST" });
  if (!res.ok) throw new Error(`Failed to trigger ingest: ${res.status}`);
  return res.json();
}

export function fetchJobStatus(jobId: string): Promise<JobStatus> {
  return getJSON<JobStatus>(`/ingest/status/${jobId}`);
}
