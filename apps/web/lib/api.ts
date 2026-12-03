import {
  toQueryString,
  type ApiErrorBody,
  type BriefingResponse,
  type CategoryId,
  type OverviewResponse,
  type RangeQuery,
  type SearchResponse,
  type StatusResponse,
  type StoriesResponse,
  type StoryResponse,
  type StorySort,
  type TimelineResponse,
  type TrendingResponse,
} from "@interval/shared";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

async function get<T>(path: string, signal?: AbortSignal, options?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, options ?? { signal, headers: { accept: "application/json" } });
  } catch (err) {
    if ((err as Error).name === "AbortError") throw err;
    throw new ApiError(0, "network", "Can't reach the Interval API. Is the server running?");
  }
  if (!res.ok) {
    let body: ApiErrorBody | null = null;
    try {
      body = (await res.json()) as ApiErrorBody;
    } catch {
      /* non-JSON error (e.g. proxy failure) */
    }
    const message =
      body?.error.message ?? (res.status >= 500 ? "The Interval API is unavailable right now." : `Request failed (${res.status})`);
    throw new ApiError(res.status, body?.error.code ?? "http_error", message);
  }
  return (await res.json()) as T;
}

interface AuthResponse {
  user: { id: string; email: string } | null;
}

function changeSession(action: "login" | "signup" | "logout", credentials?: { email: string; password: string }) {
  return get<AuthResponse>(`/auth/${action}`, undefined, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Interval-Auth": "1" },
    body: JSON.stringify(credentials ?? {}),
  });
}

export interface StoryListParams extends RangeQuery {
  category?: CategoryId;
  topic?: string;
  q?: string;
  sort?: StorySort;
  limit?: number;
  offset?: number;
}

function storyQuery(p: StoryListParams): string {
  const params = new URLSearchParams(toQueryString(p));
  if (p.category) params.set("category", p.category);
  if (p.topic) params.set("topic", p.topic);
  if (p.q) params.set("q", p.q);
  if (p.sort) params.set("sort", p.sort);
  if (p.limit) params.set("limit", String(p.limit));
  if (p.offset) params.set("offset", String(p.offset));
  return params.toString();
}

export const api = {
  session: (signal?: AbortSignal) => get<AuthResponse>("/auth/session", signal),
  changeSession,
  overview: (r: RangeQuery, s?: AbortSignal) => get<OverviewResponse>(`/overview?${toQueryString(r)}`, s),
  briefing: (r: RangeQuery, s?: AbortSignal) => get<BriefingResponse>(`/briefing?${toQueryString(r)}`, s),
  trending: (r: RangeQuery, s?: AbortSignal) => get<TrendingResponse>(`/trending?${toQueryString(r)}`, s),
  timeline: (r: RangeQuery, s?: AbortSignal) => get<TimelineResponse>(`/timeline?${toQueryString(r)}`, s),
  stories: (p: StoryListParams, s?: AbortSignal) => get<StoriesResponse>(`/stories?${storyQuery(p)}`, s),
  story: (id: string, s?: AbortSignal) => get<StoryResponse>(`/stories/${encodeURIComponent(id)}`, s),
  search: (q: string, r: RangeQuery, s?: AbortSignal) =>
    get<SearchResponse>(`/search?q=${encodeURIComponent(q)}&${toQueryString(r)}`, s),
  status: (s?: AbortSignal) => get<StatusResponse>(`/status`, s),
};
