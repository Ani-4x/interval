import cron, { type ScheduledTask } from "node-cron";
import { desc, inArray } from "drizzle-orm";
import { env } from "../config/env";
import { getDb } from "../db/client";
import { ingestionRuns } from "../db/schema";
import { logger } from "../lib/logger";
import { getBriefing } from "../services/briefing";
import { invalidateCoverageCache } from "../services/coverage";
import { maybePrune } from "../services/retention";
import { resolveRange } from "@interval/shared";
import { runIngestion } from "./pipeline";
import { processAlerts, sendDueNewsletters } from "../services/personalization";
import { pruneSessions } from "../services/accounts";

let task: ScheduledTask | null = null;
let newsletterTask: ScheduledTask | null = null;

export function nextRunAt(): Date | null {
  if (!task) return null;
  try {
    return task.getNextRun();
  } catch {
    return null;
  }
}

/** Regenerates the most-viewed briefings so they reflect the run's data (no-op when inputs are unchanged). */
export async function warmBriefings(): Promise<void> {
  for (const key of ["24h", "7d"] as const) {
    const r = resolveRange({ range: key });
    await getBriefing(key, r).catch((err) => logger.warn(`Briefing warm-up (${key}) failed`, err));
  }
}

/**
 * One ingestion run plus everything that follows it: retention pruning, briefing warm-up and alert emails.
 * Used by the in-process schedule, the startup run and the admin trigger (external schedulers).
 */
export async function runAndWarm(trigger: "cron" | "startup" | "manual") {
  try {
    const stats = await runIngestion(trigger);
    if (stats.skipped) return;
    await maybePrune(await getDb()).catch((err) => logger.warn("Retention pruning failed", err));
    invalidateCoverageCache();
    await warmBriefings();
    if (env.ALERTS_ENABLED) await processAlerts().catch((err) => logger.warn("Alert processing failed", err));
  } catch (err) {
    logger.error("Scheduled ingestion failed", err);
  }
}

/**
 * Sends due newsletters and prunes expired sessions. Safe to call often and from several processes: only
 * newsletters that are due go out, and a database lease prevents double sending. Returns the number sent.
 */
export async function runNewsletterJobs(): Promise<number> {
  const sent = env.NEWSLETTER_ENABLED ? await sendDueNewsletters().catch((err) => (logger.warn("Newsletter run failed", err), 0)) : 0;
  await pruneSessions().catch((err) => logger.warn("Session pruning failed", err));
  return sent;
}

function startNewsletterSchedule() {
  if (!env.NEWSLETTER_ENABLED) return;
  if (!cron.validate(env.NEWSLETTER_CRON)) throw new Error(`Invalid NEWSLETTER_CRON expression: ${env.NEWSLETTER_CRON}`);
  newsletterTask = cron.schedule(
    env.NEWSLETTER_CRON,
    () => void runNewsletterJobs(),
    { name: "newsletter", noOverlap: true },
  );
}

export async function startScheduler(): Promise<void> {
  startNewsletterSchedule();
  if (!env.INGEST_ENABLED) {
    logger.info("Background ingestion disabled (INGEST_ENABLED=false)");
    return;
  }
  if (!cron.validate(env.INGEST_CRON)) throw new Error(`Invalid INGEST_CRON expression: ${env.INGEST_CRON}`);
  task = cron.schedule(env.INGEST_CRON, () => void runAndWarm("cron"), { name: "ingest", noOverlap: true });
  logger.info(`Ingestion scheduled: '${env.INGEST_CRON}'`);

  if (env.INGEST_ON_START) {
    const db = await getDb();
    const [last] = await db
      .select()
      .from(ingestionRuns)
      .where(inArray(ingestionRuns.status, ["success", "partial"]))
      .orderBy(desc(ingestionRuns.startedAt))
      .limit(1);
    const stale = !last || Date.now() - last.startedAt.getTime() > env.INGEST_INTERVAL_MINUTES * 60_000;
    if (stale) void runAndWarm("startup");
  }
}

export function stopScheduler(): void {
  task?.stop();
  task = null;
  newsletterTask?.stop();
  newsletterTask = null;
}
