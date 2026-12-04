import {
  toQueryString,
  type AlertsResponse,
  type ApiErrorBody,
  type AuthResponse,
  type LoginLinkResponse,
  type MeResponse,
  type MySourcesResponse,
  type NewsletterFrequency,
  type SavedStoriesResponse,
  type UserAlert,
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

async function get<T>(path: string, signal?: AbortSignal): Promise<T> {
  return request<T>("GET", path, undefined, signal);
}

async function request<T>(method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      signal,
      credentials: "same-origin",
      headers: {
        accept: "application/json",
        ...(method !== "GET" ? { "x-interval-client": "1" } : {}),
        ...(body !== undefined ? { "content-type": "application/json" } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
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

export interface StoryListParams extends RangeQuery {
  category?: CategoryId;
  topic?: string;
  q?: string;
  /** Restrict to stories covered by these sources ("My sources"). */
  sources?: string[];
  sort?: StorySort;
  limit?: number;
  offset?: number;
}

function storyQuery(p: StoryListParams): string {
  const params = new URLSearchParams(toQueryString(p));
  if (p.category) params.set("category", p.category);
  if (p.topic) params.set("topic", p.topic);
  if (p.q) params.set("q", p.q);
  if (p.sources) params.set("sources", p.sources.join(","));
  if (p.sort) params.set("sort", p.sort);
  if (p.limit) params.set("limit", String(p.limit));
  if (p.offset) params.set("offset", String(p.offset));
  return params.toString();
}

export const api = {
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

/** Optional accounts: password or emailed-link sign-in, and personalization. */
export const accountApi = {
  me: (s?: AbortSignal) => get<MeResponse>(`/me`, s),
  signup: (b: { email: string; password: string; name?: string }) => request<AuthResponse>("POST", "/auth/signup", b),
  login: (b: { email: string; password: string }) => request<AuthResponse>("POST", "/auth/login", b),
  requestLink: (b: { email: string; name?: string; next?: string }) => request<LoginLinkResponse>("POST", "/auth/request", b),
  verify: (token: string) => request<AuthResponse>("POST", "/auth/verify", { token }),
  logout: () => request<MeResponse>("POST", "/auth/logout"),
  setPassword: (password: string) => request<MeResponse>("PUT", "/me/password", { password }),
  resendVerification: () => request<LoginLinkResponse>("POST", "/me/verify-email"),
  updateMe: (b: { name?: string | null; newsletter?: NewsletterFrequency }) => request<MeResponse>("PATCH", "/me", b),
  deleteMe: () => request<{ ok: true }>("DELETE", "/me"),
  saved: (s?: AbortSignal) => get<SavedStoriesResponse>(`/me/saved`, s),
  save: (id: string) => request<{ ok: true }>("PUT", `/me/saved/${encodeURIComponent(id)}`),
  unsave: (id: string) => request<{ ok: true }>("DELETE", `/me/saved/${encodeURIComponent(id)}`),
  sources: (s?: AbortSignal) => get<MySourcesResponse>(`/me/sources`, s),
  setSources: (slugs: string[]) => request<MySourcesResponse>("PUT", "/me/sources", { slugs }),
  alerts: (s?: AbortSignal) => get<AlertsResponse>(`/me/alerts`, s),
  createAlert: (b: { query: string; category?: CategoryId | null }) => request<{ alert: UserAlert }>("POST", "/me/alerts", b),
  updateAlert: (id: string, b: { enabled: boolean }) => request<{ alert: UserAlert }>("PATCH", `/me/alerts/${encodeURIComponent(id)}`, b),
  deleteAlert: (id: string) => request<{ ok: true }>("DELETE", `/me/alerts/${encodeURIComponent(id)}`),
  unsubscribe: (token: string) => request<{ ok: true }>("POST", "/unsubscribe", { token }),
};
