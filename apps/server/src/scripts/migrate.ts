import { closeDb, runMigrations } from "../db/client";
import { logger } from "../lib/logger";

runMigrations()
  .then(() => closeDb())
  .catch(async (err) => {
    logger.error("Migration failed", err);
    await closeDb().catch(() => {});
    process.exit(1);
  });
