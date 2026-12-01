import { sql } from "drizzle-orm";
import { env } from "./config/env";
import { closeDb, getDb, persistDb, queryRows, runMigrations } from "./db/client";
import { logger } from "./lib/logger";
import { createApp } from "./app";
import { startScheduler, stopScheduler } from "./ingestion/scheduler";
import { currentRun, recoverInterruptedRuns, syncSources } from "./ingestion/pipeline";
import { getLLM } from "./ai/llm";
import { clearDemo, demoStoryCount, seedDemo } from "./demo/seed";
import { hasLiveData } from "./services/data-mode";

async function main() {
  await runMigrations();
  const db = await getDb();
  await syncSources(db);
  await recoverInterruptedRuns(db);
  getLLM(); // log AI configuration once at startup

  if (env.DEMO_DATA === "never") {
    // Demo data disabled: purge any demo sources/stories left over from an earlier seed.
    const [row] = await queryRows<{ n: number }>(db, sql`select count(*)::int as n from sources where is_demo = true`);
    if ((row?.n ?? 0) > 0 || (await demoStoryCount(db)) > 0) {
      await clearDemo(db);
      logger.info("Removed demonstration sources and stories (DEMO_DATA=never)");
    }
  } else if (env.SEED_DEMO_ON_EMPTY && !(await hasLiveData(true)) && (await demoStoryCount(db)) === 0) {
    await seedDemo(db);
  }
  await persistDb();
  // Embedded PGlite keeps state in memory; snapshot periodically (cached briefings, source status).
  const snapshotTimer = setInterval(() => void persistDb().catch((err) => logger.warn("Periodic snapshot failed", err)), 5 * 60_000);
  snapshotTimer.unref();

  const app = createApp();
  const server = app.listen(env.PORT, env.HOST, () => logger.info(`Interval API listening on http://${env.HOST === "0.0.0.0" ? "localhost" : env.HOST}:${env.PORT}`));

  await startScheduler();

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info(`${signal} received, shutting down`);
    stopScheduler();
    server.close();
    // Let an active ingestion run finish (bounded), so its results and source status are recorded.
    const run = currentRun();
    if (run) {
      logger.info(`Waiting up to ${Math.round(env.SHUTDOWN_TIMEOUT_MS / 1000)}s for the active ingestion run to finish…`);
      const finished = await Promise.race([
        run.then(() => true).catch(() => true),
        new Promise<boolean>((resolve) => setTimeout(() => resolve(false), env.SHUTDOWN_TIMEOUT_MS).unref()),
      ]);
      // An unfinished run is marked "failed (interrupted)" on the next startup; stored items are kept.
      if (!finished) logger.warn("Ingestion run still active at shutdown timeout; stopping anyway");
    }
    clearInterval(snapshotTimer);
    await closeDb().catch((err) => logger.error("Error while closing the database", err)); // persists PGlite
    process.exit(0);
  };
  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
}

main().catch((err) => {
  logger.error("Fatal startup error", err);
  if (err instanceof Error && err.stack) console.error(err.stack);
  process.exit(1);
});
