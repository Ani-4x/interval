import { sql } from "drizzle-orm";
import type { CoverageInfo, CoverageMeta } from "@interval/shared";
import { getDb, queryRows } from "../db/client";
import type { TimeWindow } from "./story-query";

let cache: { value: CoverageInfo; at: number } | null = null;
const CACHE_MS = 60_000;

export function invalidateCoverageCache() {
  cache = null;
}

/**
 * What history the database actually holds.
 *
 * `collectingSince` is when Interval first stored a live article. From then on, scheduled runs capture
 * every source continuously (as long as the service keeps running). Before it, only two things exist:
 * entries feeds still listed on the first run, and windows filled by `pnpm backfill` for sources with
 * historical APIs (Hacker News, GitHub). RSS/Atom feeds cannot be backfilled.
 */
export async function getCoverage(force = false): Promise<CoverageInfo> {
  if (!force && cache && Date.now() - cache.at < CACHE_MS) return cache.value;
  const db = await getDb();
  const [first] = await queryRows<{ since: Date | string | null }>(db, sql`select min(ingested_at) as since from articles where is_demo = false`);
  const backfills = await queryRows<{ slug: string; name: string | null; oldestAt: Date | string; newestAt: Date | string; status: string }>(
    db,
    sql`select b.source_slug as slug, s.name, b.oldest_at as "oldestAt", b.newest_at as "newestAt", b.status
        from backfill_state b left join sources s on s.slug = b.source_slug order by b.source_slug`,
  );
  const value: CoverageInfo = {
    collectingSince: first?.since ? new Date(first.since).toISOString() : null,
    backfilled: backfills.map((b) => ({
      source: b.slug,
      name: b.name ?? b.slug,
      from: new Date(b.oldestAt).toISOString(),
      to: new Date(b.newestAt).toISOString(),
      status: b.status as CoverageInfo["backfilled"][number]["status"],
    })),
  };
  cache = { value, at: Date.now() };
  return value;
}

/** Coverage note for a requested window: partial when it starts before continuous collection began. */
export async function coverageFor(window: TimeWindow): Promise<CoverageMeta> {
  const c = await getCoverage();
  const since = c.collectingSince ? new Date(c.collectingSince) : null;
  const partial = !since || window.start.getTime() < since.getTime();
  const backfilledSources = partial
    ? c.backfilled.filter((b) => new Date(b.from).getTime() <= window.start.getTime() + 86_400_000).map((b) => b.name)
    : [];
  return { completeFrom: c.collectingSince, partial, backfilledSources };
}
