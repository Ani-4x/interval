import { afterAll, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { checkDatabaseReady, closeDb, expectedMigrationCount, getDb, queryRows, runMigrations } from "../src/db/client";

afterAll(() => closeDb());

describe("migrations on a clean database", () => {
  // Only meaningful on a fresh database (an external TEST_DATABASE_URL may already be migrated).
  it.skipIf(Boolean(process.env.TEST_DATABASE_URL))("reports not-ready before migrating", async () => {
    const ready = await checkDatabaseReady();
    expect(ready.ok).toBe(false);
  });

  it("applies every migration, creating tables, pgvector and indexes", async () => {
    await runMigrations();
    const db = await getDb();
    const tables = await queryRows<{ t: string }>(db, sql`select table_name as t from information_schema.tables where table_schema = 'public' order by 1`);
    expect(tables.map((r) => r.t)).toEqual([
      "accounts", "alerts", "articles", "backfill_state", "briefings", "clusters", "ingestion_runs", "job_locks",
      "login_tokens", "saved_stories", "sessions", "sources", "user_sources",
    ]);
    const [ext] = await queryRows<{ n: number }>(db, sql`select count(*)::int as n from pg_extension where extname = 'vector'`);
    expect(ext!.n).toBe(1);
    const indexes = await queryRows<{ i: string }>(db, sql`select indexname as i from pg_indexes where schemaname = 'public'`);
    const names = indexes.map((r) => r.i);
    for (const i of ["clusters_embedding_idx", "clusters_search_idx", "clusters_entity_keys_idx", "articles_source_url_uq", "briefings_scope_idx"]) {
      expect(names).toContain(i);
    }
    const [applied] = await queryRows<{ n: number }>(db, sql`select count(*)::int as n from drizzle.__drizzle_migrations`);
    expect(applied!.n).toBe(expectedMigrationCount());
    expect(await checkDatabaseReady()).toEqual({ ok: true, applied: expectedMigrationCount() });
  });

  it("is idempotent", async () => {
    await runMigrations();
    const db = await getDb();
    const [applied] = await queryRows<{ n: number }>(db, sql`select count(*)::int as n from drizzle.__drizzle_migrations`);
    expect(applied!.n).toBe(expectedMigrationCount());
  });
});
