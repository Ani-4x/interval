import Parser from "rss-parser";
import type { CategoryId, Engagement } from "@interval/shared";
import { asText, truncate } from "../processing/text";
import { env } from "../config/env";
import type { SourceRow } from "../db/schema";
import type { SourceDefinition, SourceKind } from "./catalog";

export interface RawItem {
  externalId?: string;
  url: string;
  title: string;
  excerpt?: string;
  author?: string;
  publishedAt: Date | null;
  engagement?: Engagement;
  discussionUrl?: string;
  categoryHint?: CategoryId;
  /** Publisher-assigned categories/tags (RSS <category>), used by per-source excludeCategories filters. */
  feedCategories?: string[];
}

export interface FetchResult {
  items: RawItem[];
  notModified?: boolean;
  etag?: string | null;
  lastModified?: string | null;
}

export interface FetchContext {
  since: Date;
}

export interface BackfillWindow {
  from: Date;
  to: Date;
}

export interface SourceAdapter {
  kind: SourceKind;
  fetch(source: SourceRow, ctx: FetchContext): Promise<FetchResult>;
  /**
   * Historical retrieval for one time window, for sources whose API supports it. RSS/Atom feeds only
   * expose their most recent entries, so they have no backfill.
   */
  backfill?: {
    /** Window size the backfill walks in (smaller windows keep each request under API result caps). */
    windowMs: number;
    /** Minimum pause between requests to respect the provider's rate limits. */
    minIntervalMs: () => number;
    fetchWindow(source: SourceRow, window: BackfillWindow): Promise<RawItem[]>;
  };
}

type SourceConfig = NonNullable<SourceDefinition["config"]>;

const TIMEOUT_MS = 20_000;

async function httpGet(url: string, headers: Record<string, string> = {}): Promise<Response> {
  return fetch(url, {
    headers: { "user-agent": env.HTTP_USER_AGENT, accept: "*/*", ...headers },
    signal: AbortSignal.timeout(TIMEOUT_MS),
    redirect: "follow",
  });
}

export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
    /** Server-requested delay before retrying (from Retry-After), if any. */
    readonly retryAfterMs: number | null = null,
  ) {
    super(message);
    this.name = "HttpError";
  }
}

/** Parses a Retry-After header (delta-seconds or HTTP-date) into milliseconds. */
export function parseRetryAfter(value: string | null, now = Date.now()): number | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (/^\d+$/.test(trimmed)) return Number(trimmed) * 1000;
  const at = Date.parse(trimmed);
  return Number.isNaN(at) ? null : Math.max(0, at - now);
}

function httpError(res: Response): HttpError {
  return new HttpError(res.status, `HTTP ${res.status}${res.statusText ? ` ${res.statusText}` : ""}`, parseRetryAfter(res.headers.get("retry-after")));
}

/**
 * Transient failures worth retrying: timeouts, network errors, HTTP 408/425/429 and 5xx.
 * Everything else (404, 401/403, parse errors…) is permanent for this run.
 */
export function isTransientError(err: unknown): boolean {
  if (err instanceof HttpError) return err.status === 408 || err.status === 425 || err.status === 429 || err.status >= 500;
  if (!(err instanceof Error)) return false;
  if (err.name === "TimeoutError" || err.name === "AbortError") return true;
  // undici network failures surface as TypeError("fetch failed") with a system error cause.
  if (err instanceof TypeError && err.message === "fetch failed") return true;
  const code = (err as { cause?: { code?: string } }).cause?.code;
  return Boolean(code && /^(ECONNRESET|ECONNREFUSED|ETIMEDOUT|EAI_AGAIN|EPIPE|UND_ERR_)/.test(code));
}

/** A short, bounded, human-readable description of a fetch/store failure. */
export function describeError(err: unknown): string {
  let message: string;
  if (err instanceof HttpError) message = err.message;
  else if (err instanceof Error) {
    if (err.name === "TimeoutError") message = "Timed out";
    else {
      const cause = (err as { cause?: { code?: string; message?: string } }).cause;
      message = cause?.code ? `${err.message} (${cause.code})` : err.message;
    }
  } else message = String(err);
  return message.replace(/\s+/g, " ").trim().slice(0, 300);
}

// ── RSS / Atom ──────────────────────────────────────────────────────────────
const parser = new Parser({ timeout: TIMEOUT_MS, customFields: { item: [["summary", "atomSummary"], ["content", "atomContent"]] } });

const rssAdapter: SourceAdapter = {
  kind: "rss",
  async fetch(source) {
    const headers: Record<string, string> = { accept: "application/rss+xml, application/atom+xml, application/xml;q=0.9, */*;q=0.8" };
    if (source.etag) headers["if-none-match"] = source.etag;
    if (source.lastModified) headers["if-modified-since"] = source.lastModified;
    const res = await httpGet(source.url, headers);
    if (res.status === 304) return { items: [], notModified: true, etag: source.etag, lastModified: source.lastModified };
    if (!res.ok) throw httpError(res);
    const xml = await res.text();
    const feed = await parser.parseString(xml);
    const cfg = source.config as SourceConfig;
    const items: RawItem[] = feed.items.map((it) => {
      const extra = it as unknown as { atomSummary?: unknown; atomContent?: unknown };
      const rawExcerpt =
        it.contentSnippet || it.summary || (typeof extra.atomSummary === "string" ? extra.atomSummary : "") || it.content || "";
      let title = (it.title ?? "").trim();
      if (cfg.titlePrefix && !title.toLowerCase().includes(cfg.titlePrefix.trim().toLowerCase())) title = `${cfg.titlePrefix}${title}`;
      return {
        externalId: it.guid ?? (it as { id?: string }).id ?? it.link,
        url: it.link ?? "",
        title,
        excerpt: rawExcerpt,
        author: it.creator ?? (it as { author?: string }).author,
        publishedAt: it.isoDate ? new Date(it.isoDate) : it.pubDate ? new Date(it.pubDate) : null,
        feedCategories: (it.categories ?? []).map((c) => asText(c).trim()).filter(Boolean),
      };
    });
    return { items, etag: res.headers.get("etag"), lastModified: res.headers.get("last-modified") };
  },
};

// ── Hacker News (Algolia public API) ────────────────────────────────────────
interface HnHit {
  objectID: string;
  title: string | null;
  url: string | null;
  author: string;
  points: number | null;
  num_comments: number | null;
  created_at_i: number;
  story_text?: string | null;
}

function hnItems(hits: HnHit[]): RawItem[] {
  const items: RawItem[] = [];
  for (const h of hits) {
    if (!h.title) continue;
    const discussionUrl = `https://news.ycombinator.com/item?id=${h.objectID}`;
    items.push({
      externalId: h.objectID,
      url: h.url || discussionUrl,
      title: h.title,
      excerpt: h.story_text ?? undefined,
      author: h.author,
      publishedAt: new Date(h.created_at_i * 1000),
      engagement: { points: h.points ?? 0, comments: h.num_comments ?? 0, hnId: h.objectID },
      discussionUrl,
    });
  }
  return items;
}

async function hnQuery(source: SourceRow, from: Date, to: Date | null, maxPages: number): Promise<RawItem[]> {
  const cfg = source.config as SourceConfig;
  const minPoints = cfg.minPoints ?? 80;
  const filters = [`points>=${minPoints}`, `created_at_i>${Math.floor(from.getTime() / 1000)}`];
  if (to) filters.push(`created_at_i<=${Math.floor(to.getTime() / 1000)}`);
  const items: RawItem[] = [];
  for (let page = 0; page < maxPages; page++) {
    const url = `${source.url}?tags=story&hitsPerPage=100&page=${page}&numericFilters=${encodeURIComponent(filters.join(","))}`;
    const res = await httpGet(url, { accept: "application/json" });
    if (!res.ok) throw httpError(res);
    const json = (await res.json()) as { hits: HnHit[]; nbPages: number };
    items.push(...hnItems(json.hits));
    if (page + 1 >= json.nbPages) break;
  }
  return items;
}

const hackerNewsAdapter: SourceAdapter = {
  kind: "hackernews",
  // Paginate politely (max 3 pages of 100).
  fetch: async (source, ctx) => ({ items: await hnQuery(source, ctx.since, null, 3) }),
  backfill: {
    // One day per request keeps results well under Algolia's 1,000-hit cap at the default minPoints.
    windowMs: 86_400_000,
    minIntervalMs: () => 400,
    fetchWindow: (source, w) => hnQuery(source, w.from, w.to, 10),
  },
};

// ── GitHub repository search (rising new repositories) ──────────────────────
interface GhRepo {
  id: number;
  full_name: string;
  html_url: string;
  description: string | null;
  stargazers_count: number;
  created_at: string;
  language: string | null;
  topics?: string[];
  owner: { login: string };
}

async function githubSearch(source: SourceRow, from: Date, to: Date | null): Promise<RawItem[]> {
  const cfg = source.config as SourceConfig;
  const day = (d: Date) => d.toISOString().slice(0, 10);
  const q = encodeURIComponent(`created:${to ? `${day(from)}..${day(to)}` : `>${day(from)}`} stars:>150`);
  const headers: Record<string, string> = { accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28" };
  if (env.GITHUB_TOKEN) headers.authorization = `Bearer ${env.GITHUB_TOKEN}`;
  const res = await httpGet(`${source.url}?q=${q}&sort=stars&order=desc&per_page=${cfg.maxItems ?? 15}`, headers);
  if (!res.ok) {
    const err = httpError(res);
    // GitHub signals rate limiting with 403 + x-ratelimit-remaining: 0; treat it as a retryable 429.
    if (res.status === 403 && res.headers.get("x-ratelimit-remaining") === "0") {
      const reset = Number(res.headers.get("x-ratelimit-reset"));
      throw new HttpError(429, "GitHub API rate limit exceeded", Number.isFinite(reset) && reset > 0 ? Math.max(0, reset * 1000 - Date.now()) : err.retryAfterMs);
    }
    throw err;
  }
  const json = (await res.json()) as { items: GhRepo[] };
  return json.items
    .filter((r) => r.description)
    .map((r) => ({
      externalId: String(r.id),
      url: r.html_url,
      title: `${r.full_name}: ${truncate(r.description!.replace(/\s+/g, " ").trim(), 110)}`,
      excerpt: [r.description, r.language ? `Language: ${r.language}.` : "", r.topics?.length ? `Topics: ${r.topics.slice(0, 6).join(", ")}.` : ""]
        .filter(Boolean)
        .join(" "),
      author: r.owner.login,
      publishedAt: new Date(r.created_at),
      engagement: { stars: r.stargazers_count },
      categoryHint: "opensource" as const,
    }));
}

const githubSearchAdapter: SourceAdapter = {
  kind: "github-search",
  fetch: async (source) => ({ items: await githubSearch(source, new Date(Date.now() - 7 * 86_400_000), null) }),
  backfill: {
    // Repositories created in each week, ranked by their (current) star count.
    windowMs: 7 * 86_400_000,
    // Search API allows 10 requests/min unauthenticated, 30/min with a token.
    minIntervalMs: () => (env.GITHUB_TOKEN ? 2_500 : 7_000),
    fetchWindow: (source, w) => githubSearch(source, w.from, new Date(w.to.getTime() - 1)),
  },
};

const ADAPTERS: Record<SourceKind, SourceAdapter> = {
  rss: rssAdapter,
  hackernews: hackerNewsAdapter,
  "github-search": githubSearchAdapter,
};

export function adapterFor(kind: string): SourceAdapter | null {
  return (ADAPTERS as Record<string, SourceAdapter>)[kind] ?? null;
}
