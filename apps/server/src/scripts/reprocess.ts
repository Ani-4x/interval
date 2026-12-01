import { sql } from "drizzle-orm";
import { closeDb, getDb, queryRows, runMigrations } from "../db/client";
import { refreshCluster } from "../ingestion/cluster";
import { extractEntities } from "../processing/entities";
import { logger } from "../lib/logger";

/**
 * Re-derives entities and heuristic fields (category, importance, summary) for collected stories.
 * Run after tuning the gazetteer or heuristics. AI-generated summaries are left untouched.
 */
async function main() {
  await runMigrations();
  const db = await getDb();
  const arts = await queryRows<{ id: string; title: string; excerpt: string | null }>(
    db,
    sql`select id, title, excerpt from articles where is_demo = false`,
  );
  for (const a of arts) {
    await db.execute(sql`update articles set entities = ${JSON.stringify(extractEntities(a.title, a.excerpt ?? ""))}::jsonb where id = ${a.id}::uuid`);
  }
  const clusters = await queryRows<{ id: string }>(db, sql`select id from clusters where is_demo = false`);
  for (const c of clusters) await refreshCluster(db, c.id);
  logger.info(`Reprocessed ${arts.length} articles across ${clusters.length} stories`);
}

main()
  .catch((err) => {
    logger.error("Reprocess failed", err);
    process.exitCode = 1;
  })
  .finally(() => closeDb());
