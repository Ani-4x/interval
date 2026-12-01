import { sql, type SQL } from "drizzle-orm";
import type { DataMode } from "@interval/shared";
import { env } from "../config/env";
import { getDb, queryRows } from "../db/client";

/**
 * Demo-data visibility.
 *  - always: demo and live stories are both shown (each clearly labelled)
 *  - never:  demo stories are never shown
 *  - auto:   demo stories are shown only until real news has been ingested
 */
let liveDataCache: { value: boolean; at: number } | null = null;
let demoDataCache: { value: boolean; at: number } | null = null;
const CACHE_MS = 60_000;

export async function hasLiveData(force = false): Promise<boolean> {
  if (!force && liveDataCache && Date.now() - liveDataCache.at < CACHE_MS) return liveDataCache.value;
  const db = await getDb();
  const [row] = await queryRows<{ live: boolean }>(db, sql`select exists(select 1 from clusters where is_demo = false) as live`);
  liveDataCache = { value: Boolean(row?.live), at: Date.now() };
  return liveDataCache.value;
}

export async function hasDemoData(force = false): Promise<boolean> {
  if (!force && demoDataCache && Date.now() - demoDataCache.at < CACHE_MS) return demoDataCache.value;
  const db = await getDb();
  const [row] = await queryRows<{ demo: boolean }>(db, sql`select exists(select 1 from clusters where is_demo = true) as demo`);
  demoDataCache = { value: Boolean(row?.demo), at: Date.now() };
  return demoDataCache.value;
}

export function invalidateDataModeCache() {
  liveDataCache = null;
  demoDataCache = null;
}

/** SQL predicate restricting a `clusters` alias (default `c`) to visible rows. */
export async function visibilityFilter(alias = "c"): Promise<SQL> {
  const col = sql.raw(`${alias}.is_demo`);
  if (env.DEMO_DATA === "never") return sql`${col} = false`;
  if (env.DEMO_DATA === "always") return sql`true`;
  return (await hasLiveData()) ? sql`${col} = false` : sql`true`;
}

export function dataModeOf(items: { isDemo: boolean }[]): DataMode {
  if (items.length === 0) return "empty";
  const demo = items.filter((i) => i.isDemo).length;
  if (demo === 0) return "live";
  if (demo === items.length) return "demo";
  return "mixed";
}

/**
 * Data mode for aggregate endpoints (no item list to inspect), derived from what is *visible* under the
 * DEMO_DATA rule: `empty` when nothing visible exists, never `live` for an empty database.
 */
export async function currentDataMode(): Promise<DataMode> {
  const live = await hasLiveData();
  if (env.DEMO_DATA === "never") return live ? "live" : "empty";
  const demo = await hasDemoData();
  if (env.DEMO_DATA === "auto") return live ? "live" : demo ? "demo" : "empty";
  if (live && demo) return "mixed";
  return live ? "live" : demo ? "demo" : "empty";
}
