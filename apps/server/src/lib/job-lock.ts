import os from "node:os";
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { queryRows, type DB } from "../db/client";
import { logger } from "./logger";

const HOLDER = `${os.hostname()}:${process.pid}:${randomUUID().slice(0, 8)}`;

export interface JobLease {
  name: string;
  release(): Promise<void>;
}

/**
 * Acquires a named lease stored in the database. Only one holder can own an unexpired lease, so
 * ingestion and backfill stay single-flight even when several API processes share one database.
 * The lease is renewed while held; if the holder dies, it expires after `ttlMs` and can be taken over.
 */
export async function tryAcquireLease(db: DB, name: string, ttlMs = 10 * 60_000): Promise<JobLease | null> {
  const ttl = `${Math.ceil(ttlMs / 1000)} seconds`;
  const rows = await queryRows<{ holder: string }>(
    db,
    sql`insert into job_locks (name, holder, acquired_at, expires_at)
        values (${name}, ${HOLDER}, now(), now() + ${ttl}::interval)
        on conflict (name) do update set holder = excluded.holder, acquired_at = now(), expires_at = excluded.expires_at
          where job_locks.expires_at < now() or job_locks.holder = excluded.holder
        returning holder`,
  );
  if (rows[0]?.holder !== HOLDER) return null;

  const renew = setInterval(
    () =>
      void db
        .execute(sql`update job_locks set expires_at = now() + ${ttl}::interval where name = ${name} and holder = ${HOLDER}`)
        .catch((err) => logger.warn(`Could not renew lease '${name}'`, err)),
    Math.max(1000, Math.floor(ttlMs / 3)),
  );
  renew.unref();

  return {
    name,
    async release() {
      clearInterval(renew);
      await db.execute(sql`delete from job_locks where name = ${name} and holder = ${HOLDER}`).catch((err) => logger.warn(`Could not release lease '${name}'`, err));
    },
  };
}

export async function leaseHolder(db: DB, name: string): Promise<{ holder: string; expiresAt: Date } | null> {
  const [row] = await queryRows<{ holder: string; expiresAt: Date | string }>(
    db,
    sql`select holder, expires_at as "expiresAt" from job_locks where name = ${name} and expires_at > now()`,
  );
  return row ? { holder: row.holder, expiresAt: new Date(row.expiresAt) } : null;
}

function pidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === "EPERM";
  }
}

/**
 * Releases leases held by processes on this host that no longer exist (crash, kill -9), so a restart
 * doesn't wait for the lease to expire. Leases held by other hosts are left to expire on their own.
 */
export async function releaseDeadLocalLeases(db: DB): Promise<string[]> {
  const rows = await queryRows<{ name: string; holder: string }>(db, sql`select name, holder from job_locks where expires_at > now()`);
  const released: string[] = [];
  for (const row of rows) {
    const [host, pidText] = row.holder.split(":");
    const pid = Number(pidText);
    if (host === os.hostname() && Number.isInteger(pid) && pid !== process.pid && !pidAlive(pid)) {
      await db.execute(sql`delete from job_locks where name = ${row.name} and holder = ${row.holder}`);
      released.push(row.name);
    }
  }
  return released;
}
