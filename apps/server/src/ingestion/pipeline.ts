import { and, eq, notInArray, sql } from "drizzle-orm";
import { env } from "../config/env";
import { getEmbeddingProvider } from "../ai/embeddings";
import { getDb, persistDb, queryRows, type DB } from "../db/client";
import { articles, clusters, ingestionRuns, sources, type SourceRow } from "../db/schema";
import { logger } from "../lib/logger";
import { releaseDeadLocalLeases, tryAcquireLease, type JobLease } from "../lib/job-lock";
import { RetryError, withRetry } from "../lib/retry";
import { extractEntities } from "../processing/entities";
import { titleHash } from "../processing/text";
import { adapterFor, describeError, type FetchResult } from "../sources/adapters";
import { SOURCE_CATALOG, type SourceDefinition } from "../sources/catalog";
import { invalidateDataModeCache } from "../services/data-mode";
import { cleanItems, type CleanItem } from "./clean";
import { findMatchingCluster, refreshCluster } from "./cluster";
import { enrichPending } from "./enrich";

/** Name of the database lease that keeps ingestion and backfill single-flight across processes. */
export const INGESTION_LEASE = "ingestion";

export type SourceRunStatus = "ok" | "not_modified" | "error";

/** Outcome of one source in one run (stored in `ingestion_runs.stats.sources`). */
export interface SourceOutcome {
  slug: string;
  status: SourceRunStatus;
  /** Where an error happened: fetching/parsing the feed, or writing items to the database. */
  stage?: "fetch" | "store";
  fetched: number;
  inserted: number;
  updated: number;
  attempts: number;
  durationMs: number;
  error?: string;
}

export interface RunStats {
  sources: number;
  sourcesFailed: number;
  fetched: number;
  inserted: number;
  updated: number;
  newStories: number;
  merged: number;
  enriched: number;
  llmCalls: number;
  durationMs: number;
  /** Set when another process held the ingestion lease, so this run did nothing. */
  skipped?: boolean;
  sourceResults: SourceOutcome[];
}

export interface StoreStats {
  inserted: number;
  updated: number;
  newStories: number;
  merged: number;
}

export interface IngestionOptions {
  /** Source catalog to sync and fetch (tests use local fixtures; defaults to the real catalog). */
  catalog?: SourceDefinition[];
}

function emptyStats(): RunStats {
  return { sources: 0, sourcesFailed: 0, fetched: 0, inserted: 0, updated: 0, newStories: 0, merged: 0, enriched: 0, llmCalls: 0, durationMs: 0, sourceResults: [] };
}

/** Upserts the code-defined source catalog into the database. */
export async function syncSources(db: DB, catalog: SourceDefinition[] = SOURCE_CATALOG): Promise<void> {
  const current = new Map((await db.select({ slug: sources.slug, config: sources.config, url: sources.url }).from(sources)).map((r) => [r.slug, r]));
  for (const def of catalog) {
    const values = {
      slug: def.slug,
      name: def.name,
      kind: def.kind,
      url: def.url,
      homepage: def.homepage,
      defaultCategory: def.defaultCategory ?? null,
      weight: def.weight,
      config: def.config ?? {},
      enabled: !env.DISABLED_SOURCES.has(def.slug),
      isDemo: false,
    };
    // A changed URL or filter config must see the whole feed again (not a 304), so filters apply retroactively.
    const prev = current.get(def.slug);
    const changed = prev && (prev.url !== def.url || JSON.stringify(prev.config ?? {}) !== JSON.stringify(def.config ?? {}));
    const set = changed ? { ...values, etag: null, lastModified: null } : values;
    await db.insert(sources).values(values).onConflictDoUpdate({ target: sources.slug, set });
  }
  // Sources removed from the catalog stay in the DB (their articles remain attributed) but are disabled.
  await db
    .update(sources)
    .set({ enabled: false })
    .where(and(eq(sources.isDemo, false), notInArray(sources.slug, catalog.length ? catalog.map((s) => s.slug) : [""])));
}

async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i]!);
    }
  });
  await Promise.all(workers);
  return results;
}

type FetchOutcome =
  | { ok: true; result: FetchResult; items: CleanItem[]; rejected: string[]; attempts: number; durationMs: number }
  | { ok: false; error: string; attempts: number; durationMs: number };

/** Fetches and cleans one source, retrying transient failures. Never touches source status. */
async function fetchSource(source: SourceRow): Promise<FetchOutcome> {
  const started = Date.now();
  const adapter = adapterFor(source.kind);
  if (!adapter) return { ok: false, error: `No adapter for source kind '${source.kind}'`, attempts: 0, durationMs: 0 };
  const since = new Date(Date.now() - Math.min(env.INGEST_MAX_AGE_DAYS, env.INGEST_LOOKBACK_DAYS) * 86_400_000);
  try {
    const { value: result, attempts } = await withRetry(() => adapter.fetch(source, { since }), {
      onRetry: ({ attempt, waitMs, error }) => logger.info(`Source ${source.slug}: attempt ${attempt} failed (${error}); retrying in ${waitMs}ms`),
    });
    const rejected: string[] = [];
    const items = result.notModified ? [] : cleanItems(source, result.items, env.INGEST_MAX_AGE_DAYS, new Date(), rejected);
    return { ok: true, result, items, rejected, attempts, durationMs: Date.now() - started };
  } catch (err) {
    const attempts = err instanceof RetryError ? err.attempts : 1;
    const error = err instanceof RetryError ? err.message : describeError(err);
    return { ok: false, error, attempts, durationMs: Date.now() - started };
  }
}

/** Records the final per-source result (after storage), including failure streaks. */
async function recordSourceResult(db: DB, source: SourceRow, outcome: SourceOutcome, fetch?: FetchResult): Promise<void> {
  const now = new Date();
  if (outcome.status === "error") {
    const prefix = outcome.stage === "store" ? "Storage failed" : "Fetch failed";
    const [row] = await db
      .update(sources)
      .set({
        lastFetchedAt: now,
        lastStatus: "error",
        lastError: `${prefix}: ${outcome.error ?? "unknown error"}`.slice(0, 500),
        lastAttempts: outcome.attempts,
        lastDurationMs: outcome.durationMs,
        consecutiveFailures: sql`${sources.consecutiveFailures} + 1`,
        // ETag/Last-Modified are deliberately left unchanged so unstored items are fetched again next run.
      })
      .where(eq(sources.id, source.id))
      .returning({ consecutiveFailures: sources.consecutiveFailures });
    const streak = row?.consecutiveFailures ?? 1;
    logger.event(
      streak >= env.SOURCE_FAILURE_ALERT_THRESHOLD ? "warn" : "info",
      streak >= env.SOURCE_FAILURE_ALERT_THRESHOLD ? "source.failing" : "source.error",
      `Source ${source.slug} ${outcome.stage === "store" ? "storage" : "fetch"} failed: ${outcome.error}`,
      { source: source.slug, stage: outcome.stage, attempts: outcome.attempts, consecutiveFailures: streak },
    );
    return;
  }
  await db
    .update(sources)
    .set({
      lastFetchedAt: now,
      lastSuccessAt: now,
      lastStatus: outcome.status,
      lastError: null,
      lastItemCount: outcome.fetched,
      lastAttempts: outcome.attempts,
      lastDurationMs: outcome.durationMs,
      consecutiveFailures: 0,
      etag: fetch?.etag ?? null,
      lastModified: fetch?.lastModified ?? null,
    })
    .where(eq(sources.id, source.id));
}

const sameJson = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

interface ExistingArticle {
  id: string;
  canonicalUrl: string;
  clusterId: string | null;
  url: string;
  title: string;
  excerpt: string | null;
  author: string | null;
  publishedAt: Date | string;
  engagement: unknown;
  discussionUrl: string | null;
}

/**
 * Stores cleaned items from one source.
 *
 * New items are clustered (URL → title hash → embedding similarity) and inserted. Items already stored
 * for this source (same canonical URL) are refreshed in place. The fields that are safe to refresh are the
 * ones a feed legitimately corrects: headline, excerpt, link URL, author, discussion link, engagement, and
 * the publication time when the feed gives an explicit one. Cluster membership is never changed (story
 * links stay stable). Every affected cluster's aggregates are recomputed; a changed headline or excerpt
 * changes the cluster's summary fingerprint, which queues it for re-summarisation.
 */
export async function storeItems(db: DB, source: SourceRow, items: CleanItem[], stats: StoreStats): Promise<void> {
  if (items.length === 0) return;
  const existing = await queryRows<ExistingArticle>(
    db,
    sql`select id, canonical_url as "canonicalUrl", cluster_id as "clusterId", url, title, excerpt, author,
               published_at as "publishedAt", engagement, discussion_url as "discussionUrl"
        from articles
        where source_id = ${source.id} and canonical_url in (${sql.join(items.map((i) => sql`${i.canonicalUrl}`), sql`, `)})`,
  );
  const existingByUrl = new Map(existing.map((e) => [e.canonicalUrl, e]));
  const touched = new Set<string>();

  // ── Refresh already-known items ──
  const textChanged: { article: ExistingArticle; item: CleanItem }[] = [];
  for (const item of items) {
    const ex = existingByUrl.get(item.canonicalUrl);
    if (!ex) continue;
    const patch: Partial<typeof articles.$inferInsert> = {};
    if (item.title && item.title !== ex.title) {
      patch.title = item.title;
      patch.titleHash = titleHash(item.title);
    }
    // A feed that stops sending an excerpt doesn't erase the one we have.
    if (item.excerpt && item.excerpt !== ex.excerpt) patch.excerpt = item.excerpt;
    if (item.url && item.url !== ex.url) patch.url = item.url;
    if (item.author && item.author !== ex.author) patch.author = item.author;
    if (item.discussionUrl && item.discussionUrl !== ex.discussionUrl) patch.discussionUrl = item.discussionUrl;
    if (item.engagement && !sameJson(item.engagement, ex.engagement)) patch.engagement = item.engagement;
    if (!item.publishedAtEstimated && Math.abs(item.publishedAt.getTime() - new Date(ex.publishedAt).getTime()) > 60_000) {
      patch.publishedAt = item.publishedAt;
    }
    if (Object.keys(patch).length === 0) continue;
    if (patch.title || patch.excerpt) {
      patch.entities = extractEntities(patch.title ?? ex.title, patch.excerpt ?? ex.excerpt ?? "");
      textChanged.push({ article: ex, item });
    }
    await db.update(articles).set(patch).where(eq(articles.id, ex.id));
    if (ex.clusterId) touched.add(ex.clusterId);
    stats.updated++;
  }
  if (textChanged.length > 0) {
    // Corrected text gets a fresh embedding so related-story matching follows the new wording.
    try {
      const vectors = await getEmbeddingProvider().embed(textChanged.map(({ item }) => `${item.title}. ${item.excerpt ?? ""}`.slice(0, 2000)));
      for (const [i, { article }] of textChanged.entries()) {
        if (vectors[i]) await db.update(articles).set({ embedding: vectors[i] }).where(eq(articles.id, article.id));
      }
    } catch (err) {
      logger.warn(`Re-embedding corrected items from ${source.slug} failed; keeping previous embeddings`, err);
    }
  }

  // ── Insert new items ──
  const fresh = items.filter((i) => !existingByUrl.has(i.canonicalUrl));
  if (fresh.length > 0) {
    let embeddings: (number[] | null)[] = fresh.map(() => null);
    try {
      embeddings = await getEmbeddingProvider().embed(fresh.map((i) => `${i.title}. ${i.excerpt ?? ""}`.slice(0, 2000)));
    } catch (err) {
      logger.warn(`Embedding failed for ${source.slug}; clustering by URL/title only`, err);
    }

    for (const [idx, item] of fresh.entries()) {
      const entities = extractEntities(item.title, item.excerpt ?? "");
      const embedding = embeddings[idx] ?? null;
      const hash = titleHash(item.title);
      let clusterId = await findMatchingCluster(db, {
        canonicalUrl: item.canonicalUrl,
        titleHash: hash,
        publishedAt: item.publishedAt,
        embedding,
        entities,
        isDemo: false,
      });
      let created = false;
      if (!clusterId) {
        const [row] = await db
          .insert(clusters)
          .values({
            title: item.title,
            category: item.categoryHint ?? source.defaultCategory ?? "software",
            primaryUrl: item.url,
            primarySourceName: source.name,
            firstPublishedAt: item.publishedAt,
            lastPublishedAt: item.publishedAt,
          })
          .returning({ id: clusters.id });
        clusterId = row!.id;
        created = true;
      }
      const inserted = await db
        .insert(articles)
        .values({
          sourceId: source.id,
          clusterId,
          externalId: item.externalId ?? null,
          url: item.url,
          canonicalUrl: item.canonicalUrl,
          title: item.title,
          titleHash: hash,
          excerpt: item.excerpt,
          author: item.author ?? null,
          publishedAt: item.publishedAt,
          engagement: item.engagement ?? null,
          discussionUrl: item.discussionUrl ?? null,
          entities,
          embedding,
        })
        .onConflictDoNothing()
        .returning({ id: articles.id });
      if (inserted.length > 0) {
        stats.inserted++;
        if (created) stats.newStories++;
        else stats.merged++;
      }
      // Refresh immediately so the next item can match against this cluster's updated centroid.
      // (A cluster created for a conflicting duplicate has no members and is deleted here.)
      await refreshCluster(db, clusterId);
      touched.delete(clusterId);
    }
  }
  for (const id of touched) await refreshCluster(db, id);
}

/**
 * Deletes this source's stored articles that its filters now reject (e.g. a newly added excludeCategories
 * rule), then refreshes the affected stories; stories left without articles are removed.
 */
export async function removeFilteredArticles(db: DB, source: SourceRow, canonicalUrls: string[]): Promise<number> {
  if (canonicalUrls.length === 0) return 0;
  const removed = await queryRows<{ clusterId: string | null }>(
    db,
    sql`delete from articles where source_id = ${source.id} and canonical_url in (${sql.join(canonicalUrls.map((u) => sql`${u}`), sql`, `)})
        returning cluster_id as "clusterId"`,
  );
  for (const id of new Set(removed.map((r) => r.clusterId).filter((c): c is string => Boolean(c)))) await refreshCluster(db, id);
  if (removed.length) logger.info(`Source ${source.slug}: removed ${removed.length} stored item(s) now excluded by its filters`);
  return removed.length;
}

/** Fetches, stores and records one source; storage errors are reported against the source. */
async function storeSource(db: DB, source: SourceRow, fetched: FetchOutcome, stats: RunStats): Promise<SourceOutcome> {
  const base = { slug: source.slug, attempts: fetched.attempts, inserted: 0, updated: 0 };
  if (!fetched.ok) {
    const outcome: SourceOutcome = { ...base, status: "error", stage: "fetch", fetched: 0, durationMs: fetched.durationMs, error: fetched.error };
    await recordSourceResult(db, source, outcome);
    return outcome;
  }
  const started = Date.now();
  const local: StoreStats = { inserted: 0, updated: 0, newStories: 0, merged: 0 };
  let outcome: SourceOutcome;
  try {
    await storeItems(db, source, fetched.items, local);
    await removeFilteredArticles(db, source, fetched.rejected);
    outcome = {
      ...base,
      status: fetched.result.notModified ? "not_modified" : "ok",
      fetched: fetched.items.length,
      inserted: local.inserted,
      updated: local.updated,
      durationMs: fetched.durationMs + (Date.now() - started),
    };
  } catch (err) {
    outcome = {
      ...base,
      status: "error",
      stage: "store",
      fetched: fetched.items.length,
      inserted: local.inserted,
      updated: local.updated,
      durationMs: fetched.durationMs + (Date.now() - started),
      error: describeError(err),
    };
  }
  stats.inserted += local.inserted;
  stats.updated += local.updated;
  stats.newStories += local.newStories;
  stats.merged += local.merged;
  await recordSourceResult(db, source, outcome, fetched.result);
  return outcome;
}

let running: Promise<RunStats> | null = null;

export function isIngesting(): boolean {
  return running !== null;
}

/** The in-flight run in this process, if any (used by graceful shutdown). */
export function currentRun(): Promise<RunStats> | null {
  return running;
}

/**
 * One full ingestion run. Concurrent calls in this process share the in-flight run; across processes a
 * database lease ensures only one runs (others return `skipped`).
 */
export function runIngestion(trigger: "cron" | "startup" | "manual" | "cli", opts: IngestionOptions = {}): Promise<RunStats> {
  if (running) return running;
  running = doRun(trigger, opts).finally(() => {
    running = null;
  });
  return running;
}

/** Marks runs left in `running` by a crashed or killed process as failed. */
export async function recoverInterruptedRuns(db: DB): Promise<number> {
  const released = await releaseDeadLocalLeases(db);
  if (released.length) logger.warn(`Released lease(s) held by a stopped process: ${released.join(", ")}`);
  const rows = await queryRows<{ id: number }>(
    db,
    sql`update ingestion_runs set status = 'failed', finished_at = now(), error = 'Interrupted (process stopped before the run finished)'
        where status = 'running' and not exists (select 1 from job_locks where name = ${INGESTION_LEASE} and expires_at > now())
        returning id`,
  );
  if (rows.length) logger.warn(`Marked ${rows.length} interrupted ingestion run(s) as failed`);
  return rows.length;
}

async function doRun(trigger: string, opts: IngestionOptions): Promise<RunStats> {
  const db = await getDb();
  const stats = emptyStats();
  const lease: JobLease | null = await tryAcquireLease(db, INGESTION_LEASE);
  if (!lease) {
    logger.event("info", "ingestion.skipped", "Ingestion skipped: another process holds the ingestion lease", { trigger });
    return { ...stats, skipped: true };
  }
  const started = Date.now();
  const [run] = await db.insert(ingestionRuns).values({ trigger }).returning({ id: ingestionRuns.id });
  logger.info(`Ingestion run #${run!.id} started (${trigger})`);

  try {
    await syncSources(db, opts.catalog);
    const enabled = await db
      .select()
      .from(sources)
      .where(and(eq(sources.enabled, true), eq(sources.isDemo, false)));
    stats.sources = enabled.length;

    // Fetch in parallel (bounded), store sequentially so clustering sees consistent state.
    const fetched = await mapLimit(enabled, env.INGEST_CONCURRENCY, (s) => fetchSource(s));
    for (const [i, source] of enabled.entries()) {
      const outcome = await storeSource(db, source, fetched[i]!, stats);
      stats.sourceResults.push(outcome);
      stats.fetched += outcome.fetched;
      if (outcome.status === "error") stats.sourcesFailed++;
    }

    const enrich = await enrichPending(db);
    stats.enriched = enrich.enriched;
    stats.llmCalls = enrich.llmCalls;
    stats.durationMs = Date.now() - started;

    const status = stats.sourcesFailed === 0 ? "success" : stats.sourcesFailed < stats.sources ? "partial" : "failed";
    await db
      .update(ingestionRuns)
      .set({ status, finishedAt: new Date(), stats: { ...stats } })
      .where(eq(ingestionRuns.id, run!.id));
    invalidateDataModeCache();
    const { sourceResults: _omit, ...summary } = stats;
    logger.event(
      status === "success" ? "info" : "warn",
      "ingestion.completed",
      `Ingestion run #${run!.id} ${status}: ${stats.fetched} fetched, ${stats.inserted} new articles, ${stats.updated} updated, ${stats.newStories} new stories, ${stats.merged} merged, ${stats.enriched} AI-enriched, ${stats.sourcesFailed}/${stats.sources} sources failed (${(stats.durationMs / 1000).toFixed(1)}s)`,
      { runId: run!.id, status, ...summary, failedSources: stats.sourceResults.filter((r) => r.status === "error").map((r) => r.slug) },
    );
    if (stats.durationMs > env.INGEST_INTERVAL_MINUTES * 60_000 * 0.5) {
      logger.event("warn", "ingestion.slow", `Ingestion run #${run!.id} took ${(stats.durationMs / 60_000).toFixed(1)} min`, {
        runId: run!.id,
        durationMs: stats.durationMs,
      });
    }
    return stats;
  } catch (err) {
    stats.durationMs = Date.now() - started;
    await db
      .update(ingestionRuns)
      .set({ status: "failed", finishedAt: new Date(), stats: { ...stats }, error: describeError(err) })
      .where(eq(ingestionRuns.id, run!.id));
    logger.event("error", "ingestion.failed", `Ingestion run #${run!.id} failed`, { runId: run!.id }, err);
    throw err;
  } finally {
    await lease.release();
    // Snapshot after releasing the lease, so a PGlite snapshot never contains a held lease.
    await persistDb().catch((err) => logger.warn("Snapshot after ingestion failed", err));
  }
}
