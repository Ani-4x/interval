import { and, eq } from "drizzle-orm";
import { env } from "../config/env";
import { getDb, persistDb, type DB } from "../db/client";
import { backfillState, sources, type SourceRow } from "../db/schema";
import { logger } from "../lib/logger";
import { tryAcquireLease } from "../lib/job-lock";
import { RetryError, sleep as defaultSleep, withRetry } from "../lib/retry";
import { adapterFor, describeError } from "../sources/adapters";
import type { SourceDefinition } from "../sources/catalog";
import { invalidateDataModeCache } from "../services/data-mode";
import { cleanItems } from "./clean";
import { enrichPending } from "./enrich";
import { INGESTION_LEASE, recoverInterruptedRuns, storeItems, syncSources, type StoreStats } from "./pipeline";

export interface BackfillOptions {
  /** How far back to fill, in days (capped at INGEST_MAX_AGE_DAYS). */
  days: number;
  /** Limit to these source slugs (default: every enabled source that supports historical retrieval). */
  only?: string[];
  /** Ignore saved progress and walk again from now. */
  restart?: boolean;
  catalog?: SourceDefinition[];
  sleep?: (ms: number) => Promise<void>;
  now?: Date;
}

export interface BackfillSourceReport {
  slug: string;
  status: "complete" | "skipped" | "error" | "unsupported";
  windows: number;
  fetched: number;
  inserted: number;
  merged: number;
  coveredFrom: string | null;
  message?: string;
}

export interface BackfillReport {
  targetDays: number;
  sources: BackfillSourceReport[];
}

/** Sources whose adapters can retrieve history (RSS/Atom feeds cannot). */
export function backfillCapable(source: Pick<SourceRow, "kind">): boolean {
  return Boolean(adapterFor(source.kind)?.backfill);
}

async function backfillSource(db: DB, source: SourceRow, target: Date, now: Date, opts: BackfillOptions): Promise<BackfillSourceReport> {
  const adapter = adapterFor(source.kind)!;
  const spec = adapter.backfill!;
  const wait = opts.sleep ?? defaultSleep;
  const report: BackfillSourceReport = { slug: source.slug, status: "complete", windows: 0, fetched: 0, inserted: 0, merged: 0, coveredFrom: null };

  const [saved] = await db.select().from(backfillState).where(eq(backfillState.sourceSlug, source.slug)).limit(1);
  let cursor = now;
  if (saved && !opts.restart) {
    if (saved.oldestAt.getTime() <= target.getTime()) {
      return { ...report, status: "skipped", coveredFrom: saved.oldestAt.toISOString(), message: `already covered back to ${saved.oldestAt.toISOString().slice(0, 10)}` };
    }
    // Resume below what is already covered (interrupted run, or a deeper target than before).
    cursor = saved.oldestAt;
  }
  const newest = saved && !opts.restart ? saved.newestAt : now;
  await db
    .insert(backfillState)
    .values({ sourceSlug: source.slug, oldestAt: cursor, newestAt: newest, targetAt: target, status: "running", error: null, items: saved && !opts.restart ? saved.items : 0 })
    .onConflictDoUpdate({
      target: backfillState.sourceSlug,
      set: { oldestAt: cursor, newestAt: newest, targetAt: target, status: "running", error: null, updatedAt: new Date(), ...(opts.restart ? { items: 0 } : {}) },
    });

  while (cursor.getTime() > target.getTime()) {
    const from = new Date(Math.max(target.getTime(), cursor.getTime() - spec.windowMs));
    const window = { from, to: cursor };
    try {
      const { value: raw } = await withRetry(() => spec.fetchWindow(source, window), {
        // Backfill can afford to wait out rate limits longer than a scheduled run.
        maxWaitMs: Math.max(env.INGEST_RETRY_MAX_WAIT_MS, 120_000),
        sleep: wait,
        onRetry: ({ waitMs, error }) => logger.info(`Backfill ${source.slug}: ${error}; retrying in ${Math.ceil(waitMs / 1000)}s`),
      });
      const items = cleanItems(source, raw, env.INGEST_MAX_AGE_DAYS, now);
      const stats: StoreStats = { inserted: 0, updated: 0, newStories: 0, merged: 0 };
      await storeItems(db, source, items, stats);
      report.windows++;
      report.fetched += items.length;
      report.inserted += stats.inserted;
      report.merged += stats.merged;
      cursor = from;
      await db
        .update(backfillState)
        .set({ oldestAt: cursor, items: (saved && !opts.restart ? saved.items : 0) + report.inserted, updatedAt: new Date() })
        .where(eq(backfillState.sourceSlug, source.slug));
      if (report.windows % 10 === 0) await persistDb();
      logger.info(`Backfill ${source.slug}: ${from.toISOString().slice(0, 10)} done (${items.length} items, ${stats.inserted} new)`);
    } catch (err) {
      const message = err instanceof RetryError ? err.message : describeError(err);
      await db
        .update(backfillState)
        .set({ status: "error", error: message.slice(0, 500), updatedAt: new Date() })
        .where(eq(backfillState.sourceSlug, source.slug));
      logger.event("warn", "backfill.error", `Backfill ${source.slug} stopped at ${cursor.toISOString().slice(0, 10)}: ${message}`, { source: source.slug });
      return { ...report, status: "error", coveredFrom: cursor.toISOString(), message: `${message} — re-run to resume from ${cursor.toISOString().slice(0, 10)}` };
    }
    if (cursor.getTime() > target.getTime()) await wait(spec.minIntervalMs());
  }
  await db.update(backfillState).set({ status: "complete", updatedAt: new Date() }).where(eq(backfillState.sourceSlug, source.slug));
  return { ...report, coveredFrom: cursor.toISOString() };
}

/**
 * Bounded, resumable historical backfill for sources whose APIs support it (Hacker News, GitHub search).
 * Walks backwards in windows, storing through the normal clean → dedupe → store path (so it is idempotent),
 * saves progress after every window, pauses between requests and retries rate limits with backoff.
 * Holds the ingestion lease, so it never overlaps a scheduled run.
 */
export async function runBackfill(opts: BackfillOptions): Promise<BackfillReport> {
  const db = await getDb();
  const days = Math.max(1, Math.min(Math.floor(opts.days), env.INGEST_MAX_AGE_DAYS));
  const now = opts.now ?? new Date();
  const target = new Date(now.getTime() - days * 86_400_000);

  // A lease left by a process that died (crash, kill -9) on this host must not block the backfill.
  await recoverInterruptedRuns(db);
  const lease = await tryAcquireLease(db, INGESTION_LEASE, 30 * 60_000);
  if (!lease) throw new Error("An ingestion run is in progress (ingestion lease is held). Try again when it finishes.");
  try {
    await syncSources(db, opts.catalog);
    const enabled = await db
      .select()
      .from(sources)
      .where(and(eq(sources.enabled, true), eq(sources.isDemo, false)));
    const selected = opts.only?.length ? enabled.filter((s) => opts.only!.includes(s.slug)) : enabled;
    const report: BackfillReport = { targetDays: days, sources: [] };
    for (const slug of opts.only ?? []) {
      if (!enabled.some((s) => s.slug === slug)) report.sources.push({ slug, status: "error", windows: 0, fetched: 0, inserted: 0, merged: 0, coveredFrom: null, message: "unknown or disabled source" });
    }
    for (const source of selected) {
      if (!backfillCapable(source)) {
        if (opts.only?.length) {
          report.sources.push({ slug: source.slug, status: "unsupported", windows: 0, fetched: 0, inserted: 0, merged: 0, coveredFrom: null, message: "RSS/Atom feeds only expose recent entries" });
        }
        continue;
      }
      report.sources.push(await backfillSource(db, source, target, now, opts));
    }
    // Bounded by LLM_MAX_STORIES_PER_RUN when AI is configured; remaining stories are summarised by later runs.
    await enrichPending(db);
    invalidateDataModeCache();
    return report;
  } finally {
    await lease.release();
    // After releasing, so the snapshot never contains a held lease.
    await persistDb().catch((err) => logger.warn("Snapshot after backfill failed", err));
  }
}
