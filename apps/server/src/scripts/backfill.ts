import { closeDb, runMigrations } from "../db/client";
import { runBackfill } from "../ingestion/backfill";
import { logger } from "../lib/logger";

const USAGE = `Usage: pnpm backfill [--days N] [--source slug[,slug]] [--restart]

Fills history for sources whose APIs support it (Hacker News, GitHub search).
RSS/Atom feeds only expose recent entries and cannot be backfilled.
  --days N      How far back to fill (default 30, max INGEST_MAX_AGE_DAYS)
  --source      Only these source slugs
  --restart     Ignore saved progress and walk again from now`;

function parseArgs(argv: string[]) {
  const out: { days: number; only?: string[]; restart: boolean } = { days: 30, restart: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === "--help" || a === "-h") {
      console.log(USAGE);
      process.exit(0);
    } else if (a === "--days") out.days = Number(argv[++i]);
    else if (a.startsWith("--days=")) out.days = Number(a.slice(7));
    else if (a === "--source") out.only = (argv[++i] ?? "").split(",").filter(Boolean);
    else if (a.startsWith("--source=")) out.only = a.slice(9).split(",").filter(Boolean);
    else if (a === "--restart") out.restart = true;
    else if (a !== "--") throw new Error(`Unknown argument: ${a}\n\n${USAGE}`);
  }
  if (!Number.isFinite(out.days) || out.days < 1) throw new Error(`--days must be a positive number\n\n${USAGE}`);
  return out;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  await runMigrations();
  const report = await runBackfill(args);
  for (const s of report.sources) {
    logger.info(
      `${s.slug}: ${s.status}${s.windows ? ` — ${s.windows} windows, ${s.fetched} items, ${s.inserted} new, ${s.merged} merged` : ""}${s.coveredFrom ? `, covered from ${s.coveredFrom.slice(0, 10)}` : ""}${s.message ? ` (${s.message})` : ""}`,
    );
  }
  if (report.sources.some((s) => s.status === "error")) process.exitCode = 1;
}

main()
  .catch((err) => {
    logger.error("Backfill failed", err);
    process.exitCode = 1;
  })
  .finally(() => closeDb());
