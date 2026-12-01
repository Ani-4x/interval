import { closeDb, getDb, runMigrations } from "../db/client";
import { clearDemo } from "../demo/seed";
import { logger } from "../lib/logger";

async function main() {
  await runMigrations();
  await clearDemo(await getDb());
  logger.info("All demonstration data removed.");
}

main()
  .catch((err) => {
    logger.error("Clearing demo data failed", err);
    process.exitCode = 1;
  })
  .finally(() => closeDb());
