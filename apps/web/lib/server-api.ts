import "server-only";
import type { StoriesResponse, StoryResponse } from "@interval/shared";

/** Where the Next.js server reaches the Express API (same value the /api rewrite uses). */
const API_URL = (process.env.API_URL ?? "http://localhost:4000").replace(/\/$/, "");

/** Public origin of the site, used for canonical URLs, social previews and the sitemap. */
export function siteUrl(): URL {
  const raw = process.env.SITE_URL?.trim();
  try {
    if (raw) return new URL(raw);
  } catch {
    /* invalid SITE_URL: fall back below */
  }
  return new URL("http://localhost:3000");
}

/** Search engines may index the site only when it is deployed publicly with SITE_URL set. */
export function indexingAllowed(): boolean {
  return Boolean(process.env.SITE_URL?.trim()) && process.env.ALLOW_INDEXING !== "false";
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type StoryResult = { kind: "ok"; data: StoryResponse } | { kind: "not_found" } | { kind: "unavailable" };

/**
 * Server-side story fetch for metadata and the initial render. Distinguishes a story that does not exist
 * (or is hidden, e.g. demo data in DEMO_DATA=auto) from an API outage, so outages don't turn into 404s.
 */
export async function fetchStory(id: string): Promise<StoryResult> {
  if (!UUID.test(id)) return { kind: "not_found" };
  try {
    const res = await fetch(`${API_URL}/api/stories/${id}`, { next: { revalidate: 60 }, signal: AbortSignal.timeout(8000) });
    if (res.status === 404 || res.status === 400) return { kind: "not_found" };
    if (!res.ok) return { kind: "unavailable" };
    return { kind: "ok", data: (await res.json()) as StoryResponse };
  } catch {
    return { kind: "unavailable" };
  }
}

/** Recent live stories for the sitemap (demo stories are never listed). */
export async function fetchSitemapStories(max = 1000): Promise<StoriesResponse["items"]> {
  const out: StoriesResponse["items"] = [];
  for (let offset = 0; offset < max; offset += 50) {
    const res = await fetch(`${API_URL}/api/stories?range=90d&sort=latest&limit=50&offset=${offset}`, {
      next: { revalidate: 3600 },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) break;
    const page = (await res.json()) as StoriesResponse;
    out.push(...page.items.filter((s) => !s.isDemo));
    if (page.nextOffset === null) break;
  }
  return out;
}
