import fs from "node:fs";
import path from "node:path";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { sql, type SQL } from "drizzle-orm";
import { env, SERVER_ROOT } from "../config/env";
import { logger } from "../lib/logger";
import * as schema from "./schema";

export type DB = PgDatabase<PgQueryResultHKT, typeof schema>;

export const MIGRATIONS_DIR = path.resolve(SERVER_ROOT, "drizzle");

interface Connection {
  db: DB;
  driver: "postgres" | "pglite";
  close: () => Promise<void>;
  migrate: () => Promise<void>;
  /** Flushes in-memory state to durable storage (PGlite only; no-op for PostgreSQL). */
  persist?: () => Promise<void>;
}

let connection: Connection | null = null;
let connecting: Promise<Connection> | null = null;

async function connectPostgres(url: string): Promise<Connection> {
  const { Pool } = await import("pg");
  const { drizzle } = await import("drizzle-orm/node-postgres");
  const { migrate } = await import("drizzle-orm/node-postgres/migrator");
  const pool = new Pool({ connectionString: url, max: 10 });
  pool.on("error", (err) => logger.error("Postgres pool error", err));
  const db = drizzle(pool, { schema });
  return {
    db: db as unknown as DB,
    driver: "postgres",
    close: () => pool.end(),
    migrate: () => migrate(db, { migrationsFolder: MIGRATIONS_DIR }),
  };
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === "EPERM";
  }
}

/**
 * The embedded database lives in one process's memory; a second process would silently overwrite
 * the snapshot with stale state. A PID lock file makes that impossible (stale locks are taken over).
 */
function acquireLock(lockFile: string): () => void {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      fs.writeFileSync(lockFile, String(process.pid), { flag: "wx" });
      const release = () => {
        try {
          if (fs.readFileSync(lockFile, "utf8") === String(process.pid)) fs.unlinkSync(lockFile);
        } catch {
          /* already gone */
        }
      };
      process.once("exit", release);
      return release;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
      const pid = Number(fs.readFileSync(lockFile, "utf8"));
      if (Number.isFinite(pid) && pid > 0 && pid !== process.pid && isAlive(pid)) {
        throw new Error(
          `The embedded database is in use by another Interval process (pid ${pid}). Stop it first ` +
            `(e.g. stop 'pnpm dev' before running db:* or ingest scripts), or set DATABASE_URL to use PostgreSQL.`,
        );
      }
      fs.unlinkSync(lockFile); // stale lock from a crashed process
    }
  }
  throw new Error(`Could not acquire database lock ${lockFile}`);
}

async function connectPglite(): Promise<Connection> {
  const { PGlite } = await import("@electric-sql/pglite");
  const { vector } = await import("@electric-sql/pglite-pgvector");
  const { drizzle } = await import("drizzle-orm/pglite");
  const { migrate } = await import("drizzle-orm/pglite/migrator");
  if (env.PGLITE_SNAPSHOT === "memory") {
    // Throwaway database (tests, smoke checks): nothing is read from or written to disk.
    const client = new PGlite({ extensions: { vector } });
    await client.waitReady;
    const db = drizzle(client, { schema });
    return {
      db: db as unknown as DB,
      driver: "pglite",
      persist: async () => {},
      close: () => client.close(),
      migrate: () => migrate(db, { migrationsFolder: MIGRATIONS_DIR }),
    };
  }
  // PGlite runs in memory and persists to an atomically-replaced snapshot file. An on-disk data dir
  // is corrupted by hard process kills (e.g. watch-mode restarts on Windows); a snapshot never is.
  const file = path.resolve(SERVER_ROOT, env.PGLITE_SNAPSHOT);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const releaseLock = acquireLock(`${file}.lock`);
  let loadDataDir: Blob | undefined;
  if (fs.existsSync(file)) {
    loadDataDir = new Blob([fs.readFileSync(file)]);
  }
  let client = new PGlite({ extensions: { vector }, ...(loadDataDir ? { loadDataDir } : {}) });
  try {
    await client.waitReady;
  } catch (err) {
    // An unreadable snapshot should never brick local dev: set it aside and start fresh.
    const aside = `${file}.corrupt-${Date.now()}`;
    fs.renameSync(file, aside);
    logger.warn(`PGlite snapshot could not be loaded; moved to ${path.basename(aside)} and starting with an empty database`, err);
    client = new PGlite({ extensions: { vector } });
    await client.waitReady;
  }
  const db = drizzle(client, { schema });

  let saving: Promise<void> | null = null;
  const persist = async (): Promise<void> => {
    // A write may have committed after an in-flight snapshot was taken.
    if (saving) {
      await saving.catch(() => {});
      return persist();
    }
    saving = (async () => {
      const blob = await client.dumpDataDir("gzip");
      const tmp = `${file}.tmp`;
      fs.writeFileSync(tmp, Buffer.from(await blob.arrayBuffer()));
      fs.renameSync(tmp, file);
    })().finally(() => {
      saving = null;
    });
    return saving;
  };
  return {
    db: db as unknown as DB,
    driver: "pglite",
    persist,
    close: async () => {
      await persist().catch((err) => logger.error("Failed to persist PGlite snapshot", err));
      await client.close();
      releaseLock();
    },
    migrate: () => migrate(db, { migrationsFolder: MIGRATIONS_DIR }),
  };
}

export async function getConnection(): Promise<Connection> {
  if (connection) return connection;
  if (!connecting) {
    connecting = (async () => {
      const c = env.DATABASE_URL ? await connectPostgres(env.DATABASE_URL) : await connectPglite();
      logger.info(
        c.driver === "postgres"
          ? "Connected to PostgreSQL"
          : `Using embedded PGlite (snapshot: ${env.PGLITE_SNAPSHOT}). Set DATABASE_URL to use PostgreSQL.`,
      );
      connection = c;
      return c;
    })();
  }
  return connecting;
}

export async function getDb(): Promise<DB> {
  return (await getConnection()).db;
}

export function databaseDriver(): Connection["driver"] | null {
  return connection?.driver ?? null;
}

/** Number of migrations shipped with this build (from drizzle's journal). */
export function expectedMigrationCount(): number {
  const journal = JSON.parse(fs.readFileSync(path.join(MIGRATIONS_DIR, "meta", "_journal.json"), "utf8")) as { entries: unknown[] };
  return journal.entries.length;
}

/**
 * Readiness: the database answers and every shipped migration has been applied.
 * Returns a reason string when not ready.
 */
export async function checkDatabaseReady(): Promise<{ ok: true; applied: number } | { ok: false; reason: string }> {
  try {
    const db = await getDb();
    const rows = await queryRows<{ n: number }>(db, sql`select count(*)::int as n from drizzle.__drizzle_migrations`).catch(() => null);
    if (!rows) return { ok: false, reason: "migrations have not been applied" };
    const applied = rows[0]?.n ?? 0;
    const expected = expectedMigrationCount();
    if (applied < expected) return { ok: false, reason: `${applied}/${expected} migrations applied` };
    return { ok: true, applied };
  } catch (err) {
    return { ok: false, reason: `database unavailable: ${(err as Error).message}` };
  }
}

export async function runMigrations(): Promise<void> {
  const c = await getConnection();
  await c.migrate();
  logger.info("Database migrations applied");
}

/** Persists the embedded database snapshot (no-op when using PostgreSQL). */
export async function persistDb(): Promise<void> {
  await connection?.persist?.();
}

export async function closeDb(): Promise<void> {
  if (connection) await connection.close();
  connection = null;
  connecting = null;
}

/** Executes raw SQL and returns typed rows (works for both node-postgres and PGlite). */
export async function queryRows<T>(db: DB, query: SQL): Promise<T[]> {
  const result = (await db.execute(query)) as unknown as { rows: T[] };
  return result.rows;
}
