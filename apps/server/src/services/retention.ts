import { sql } from "drizzle-orm";
import { env } from "../config/env";
import { queryRows, type DB } from "../db/client";
import { logger } from "../lib/logger";
import { pruneBriefings } from "./briefing";
import { invalidateCoverageCache } from "./coverage";

export interface PruneReport {
  clusters: number;
  articles: number;
  runs: number;
  briefings: number;
}

/** Ingestion runs always kept regardless of age (the status page shows recent history). */
const MIN_RUNS_KEPT = 50;
let lastPrune = 0;

/**
 * Retention policy (storage stays bounded without breaking the UI):
 *  - stories whose *latest* article is older than RETENTION_DAYS (default 180, never below 91, so every
 *    90-day view stays complete) are deleted with their articles; their story links then return 404;
 *  - ingestion runs older than RUN_HISTORY_DAYS (keeping at least the latest 50);
 *  - cached briefings older than 7 days (superseded ones are already replaced as new data arrives).
 * Demo rows are left alone (they are managed by DEMO_DATA).
 */
export async function pruneOldData(db: DB, now = new Date()): Promise<PruneReport> {
  const report: PruneReport = { clusters: 0, articles: 0, runs: 0, briefings: 0 };
  if (env.RETENTION_DAYS > 0) {
    const cutoff = new Date(now.getTime() - env.RETENTION_DAYS * 86_400_000).toISOString();
    const deletedArticles = await queryRows<{ id: string }>(
      db,
      sql`delete from articles a using clusters c
          where a.cluster_id = c.id and c.is_demo = false and c.last_published_at < ${cutoff}::timestamptz
          returning a.id`,
    );
    const orphans = await queryRows<{ id: string }>(
      db,
      sql`delete from articles where cluster_id is null and is_demo = false and published_at < ${cutoff}::timestamptz returning id`,
    );
    const deletedClusters = await queryRows<{ id: string }>(
      db,
      sql`delete from clusters where is_demo = false and last_published_at < ${cutoff}::timestamptz returning id`,
    );
    report.articles = deletedArticles.length + orphans.length;
    report.clusters = deletedClusters.length;
  }
  const runs = await queryRows<{ id: number }>(
    db,
    sql`delete from ingestion_runs
        where started_at < ${new Date(now.getTime() - env.RUN_HISTORY_DAYS * 86_400_000).toISOString()}::timestamptz
          and status <> 'running'
          and id not in (select id from ingestion_runs order by started_at desc limit ${MIN_RUNS_KEPT})
        returning id`,
  );
  report.runs = runs.length;
  report.briefings = await pruneBriefings(7);
  if (report.clusters || report.articles) invalidateCoverageCache();
  if (report.clusters || report.articles || report.runs || report.briefings) {
    logger.event("info", "retention.pruned", `Retention: removed ${report.clusters} stories, ${report.articles} articles, ${report.runs} runs, ${report.briefings} briefings`, { ...report });
  }
  return report;
}

/** Runs pruning at most every 6 hours (called after scheduled ingestion). */
export async function maybePrune(db: DB): Promise<PruneReport | null> {
  if (Date.now() - lastPrune < 6 * 3_600_000) return null;
  lastPrune = Date.now();
  return pruneOldData(db);
}
