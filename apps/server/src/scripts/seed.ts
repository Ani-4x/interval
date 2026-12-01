import { closeDb, getDb, runMigrations } from "../db/client";
import { seedDemo } from "../demo/seed";
import { logger } from "../lib/logger";

async function main() {
  await runMigrations();
  const count = await seedDemo(await getDb());
  logger.info(`Done — ${count} demo stories seeded. They are flagged is_demo=true and badged "Demo" in the UI.`);
}

main()
  .catch((err) => {
    logger.error("Seeding failed", err);
    process.exitCode = 1;
  })
  .finally(() => closeDb());
