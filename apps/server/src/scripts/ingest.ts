import { closeDb, getDb, runMigrations } from "../db/client";
import { recoverInterruptedRuns, runIngestion } from "../ingestion/pipeline";
import { warmBriefings } from "../ingestion/scheduler";
import { logger } from "../lib/logger";
import { pruneOldData } from "../services/retention";

/** One-off ingestion run (useful for cron-on-the-host deployments or local testing). */
async function main() {
  await runMigrations();
  await recoverInterruptedRuns(await getDb());
  const { sourceResults, ...stats } = await runIngestion("cli");
  if (stats.skipped) {
    logger.warn("Another process is ingesting right now; nothing to do.");
    return;
  }
  for (const r of sourceResults.filter((s) => s.status === "error")) logger.warn(`  ${r.slug}: ${r.stage} error after ${r.attempts} attempt(s): ${r.error}`);
  logger.info(`Ingestion finished: ${JSON.stringify(stats)}`);
  await pruneOldData(await getDb());
  await warmBriefings();
}

main()
  .catch((err) => {
    logger.error("Ingestion failed", err);
    process.exitCode = 1;
  })
  .finally(() => closeDb());
