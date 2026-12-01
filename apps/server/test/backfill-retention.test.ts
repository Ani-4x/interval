import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { resolveRange } from "@interval/shared";
import { closeDb, getDb, queryRows } from "../src/db/client";
import { articles, backfillState, clusters, ingestionRuns } from "../src/db/schema";
import { runBackfill } from "../src/ingestion/backfill";
import { recoverInterruptedRuns, runIngestion } from "../src/ingestion/pipeline";
import os from "node:os";
import { coverageFor, invalidateCoverageCache } from "../src/services/coverage";
import { pruneOldData } from "../src/services/retention";
import { feed, hoursAgo, resetDb, source, startFixtureServer, type FixtureServer } from "./helpers";

let fx: FixtureServer;
beforeAll(async () => {
  fx = await startFixtureServer();
});
afterAll(async () => {
  await fx.close();
  await closeDb();
});
beforeEach(async () => {
  await resetDb();
});

/** Fake HN Algolia endpoint: returns stored stories whose created_at_i falls inside the numericFilters. */
function hnRoute(stories: { id: string; title: string; hoursAgo: number }[]) {
  return (_req: unknown, url: URL) => {
    const filters = url.searchParams.get("numericFilters") ?? "";
    const gt = Number(/created_at_i>(\d+)/.exec(filters)?.[1] ?? 0);
    const lte = Number(/created_at_i<=(\d+)/.exec(filters)?.[1] ?? Number.MAX_SAFE_INTEGER);
    const hits = stories
      .map((s) => ({ ...s, t: Math.floor((Date.now() - s.hoursAgo * 3_600_000) / 1000) }))
      .filter((s) => s.t > gt && s.t <= lte)
      .map((s) => ({ objectID: s.id, title: s.title, url: `https://hn-linked.example/${s.id}`, author: "x", points: 200, num_comments: 50, created_at_i: s.t }));
    return { status: 200, headers: { "content-type": "application/json" }, body: JSON.stringify({ hits, nbPages: 1 }) };
  };
}

const HN_STORIES = [
  { id: "1", title: "Show of hands: favourite text editor in 2026", hoursAgo: 12 },
  { id: "2", title: "Open-source CAD program reaches version 2.0", hoursAgo: 36 },
  { id: "3", title: "Postmortem of a week-long cloud outage", hoursAgo: 60 },
  { id: "4", title: "Old story outside the requested range", hoursAgo: 100 },
];
const noSleep = async () => {};

describe("historical backfill", () => {
  it("fills supported sources window by window, skips RSS, and is idempotent", async () => {
    fx.route("/hn", hnRoute(HN_STORIES));
    fx.route("/rss", feed([]));
    const catalog = [source("hn", fx.url("/hn"), { kind: "hackernews", name: "HN fixture", config: { minPoints: 1 } }), source("rss", fx.url("/rss"))];

    const report = await runBackfill({ days: 3, catalog, sleep: noSleep });
    expect(report.sources).toHaveLength(1); // the RSS source is silently not backfillable
    expect(report.sources[0]).toMatchObject({ slug: "hn", status: "complete", windows: 3, inserted: 3 });
    expect(fx.hits("/rss")).toBe(0);
    const db = await getDb();
    expect((await db.select().from(articles)).map((a) => a.title).sort()).toEqual(HN_STORIES.slice(0, 3).map((s) => s.title).sort());
    const [state] = await db.select().from(backfillState);
    expect(state).toMatchObject({ sourceSlug: "hn", status: "complete", items: 3 });

    // Re-running is a no-op (already covered); --restart walks again without duplicating anything.
    const again = await runBackfill({ days: 3, catalog, sleep: noSleep });
    expect(again.sources[0]).toMatchObject({ status: "skipped" });
    const restarted = await runBackfill({ days: 3, catalog, sleep: noSleep, restart: true });
    expect(restarted.sources[0]).toMatchObject({ status: "complete", inserted: 0 });
    expect(await db.select().from(articles)).toHaveLength(3);

    // Asking explicitly for an RSS source explains why it can't be backfilled.
    const rssOnly = await runBackfill({ days: 3, catalog, sleep: noSleep, only: ["rss"] });
    expect(rssOnly.sources[0]).toMatchObject({ slug: "rss", status: "unsupported" });
  });

  it("resumes from saved progress after an interruption", async () => {
    let calls = 0;
    const ok = hnRoute(HN_STORIES);
    fx.route("/hn", (req, url) => (++calls === 2 ? { status: 404, body: "boom" } : ok(req, url)));
    const catalog = [source("hn", fx.url("/hn"), { kind: "hackernews", name: "HN fixture", config: { minPoints: 1 } })];

    const failed = await runBackfill({ days: 3, catalog, sleep: noSleep });
    expect(failed.sources[0]).toMatchObject({ status: "error", windows: 1, inserted: 1 });
    expect(failed.sources[0]!.message).toMatch(/re-run to resume/);
    const db = await getDb();
    const [state] = await db.select().from(backfillState).where(eq(backfillState.sourceSlug, "hn"));
    expect(state!.status).toBe("error");
    const resumeFrom = state!.oldestAt;

    const before = fx.requests.length;
    const resumed = await runBackfill({ days: 3, catalog, sleep: noSleep });
    expect(resumed.sources[0]).toMatchObject({ status: "complete", windows: 2, inserted: 2 });
    // The first request after resuming starts where the interrupted run stopped.
    const firstResumed = fx.requests[before]!.url.searchParams.get("numericFilters")!;
    expect(firstResumed).toContain(`created_at_i<=${Math.floor(resumeFrom.getTime() / 1000)}`);
    expect(await db.select().from(articles)).toHaveLength(3);
  });

  it("reports coverage honestly: partial before collection began, backfilled sources named", async () => {
    const week = resolveRange({ range: "7d" });
    expect(await coverageFor(week)).toEqual({ completeFrom: null, partial: true, backfilledSources: [] });

    fx.route("/rss", feed([{ title: "First live story ever collected", link: "https://n.example/first", pubDate: hoursAgo(1) }]));
    await runIngestion("cli", { catalog: [source("rss", fx.url("/rss"))] });
    invalidateCoverageCache();
    const day = await coverageFor({ start: new Date(Date.now() + 60_000), end: new Date(Date.now() + 120_000) });
    expect(day.partial).toBe(false);
    const c = await coverageFor(week);
    expect(c.partial).toBe(true);
    expect(c.completeFrom).not.toBeNull();

    fx.route("/hn", hnRoute(HN_STORIES));
    await runBackfill({ days: 7, catalog: [source("hn", fx.url("/hn"), { kind: "hackernews", name: "HN fixture", config: { minPoints: 1 } })], sleep: noSleep });
    invalidateCoverageCache();
    expect((await coverageFor(week)).backfilledSources).toEqual(["HN fixture"]);
  });
});

describe("retention", () => {
  it("prunes stories older than RETENTION_DAYS (180) but keeps every 90-day story; trims run history", async () => {
    fx.route("/rss", feed([
      { title: "Story that will become very old", link: "https://n.example/old", pubDate: hoursAgo(2) },
      { title: "Story that is about 100 days old", link: "https://n.example/mid", pubDate: hoursAgo(3) },
      { title: "Story published just yesterday", link: "https://n.example/new", pubDate: hoursAgo(4) },
    ]));
    await runIngestion("cli", { catalog: [source("rss", fx.url("/rss"))] });
    const db = await getDb();
    const age = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
    await db.execute(sql`update clusters set first_published_at = ${age(200)}::timestamptz, last_published_at = ${age(200)}::timestamptz where title like 'Story that will become%'`);
    await db.execute(sql`update clusters set first_published_at = ${age(100)}::timestamptz, last_published_at = ${age(100)}::timestamptz where title like 'Story that is about%'`);
    for (let i = 0; i < 60; i++) {
      await db.insert(ingestionRuns).values({ trigger: "cron", status: "success", startedAt: new Date(Date.now() - (40 + i) * 86_400_000), finishedAt: new Date() });
    }

    const report = await pruneOldData(db);
    expect(report).toMatchObject({ clusters: 1, articles: 1 });
    expect((await db.select().from(clusters)).map((c) => c.title).sort()).toEqual(["Story published just yesterday", "Story that is about 100 days old"]);
    expect(await db.select().from(articles)).toHaveLength(2);
    const [runs] = await queryRows<{ n: number }>(db, sql`select count(*)::int as n from ingestion_runs`);
    expect(runs!.n).toBe(50); // runs older than RUN_HISTORY_DAYS are trimmed, but the latest 50 are kept
  });
});

describe("leases left by dead processes", () => {
  it("are released on recovery so ingestion and backfill can proceed; live foreign leases are respected", async () => {
    const db = await getDb();
    // A lease held by a process on this host that no longer exists (e.g. restored from a snapshot).
    await db.execute(sql`insert into job_locks (name, holder, expires_at) values ('ingestion', ${`${os.hostname()}:999999:dead`}, now() + interval '10 minutes')`);
    await db.insert(ingestionRuns).values({ trigger: "cron", status: "running" });
    expect(await recoverInterruptedRuns(db)).toBe(1);
    const [run] = await db.select().from(ingestionRuns);
    expect(run!.status).toBe("failed");
    fx.route("/hn", hnRoute(HN_STORIES));
    const report = await runBackfill({ days: 1, catalog: [source("hn", fx.url("/hn"), { kind: "hackernews", name: "HN fixture", config: { minPoints: 1 } })], sleep: noSleep });
    expect(report.sources[0]!.status).toBe("complete");

    // A lease held by another host is left alone (it may be alive); the backfill refuses to overlap it.
    await db.execute(sql`insert into job_locks (name, holder, expires_at) values ('ingestion', 'other-host:1:x', now() + interval '10 minutes')`);
    await expect(runBackfill({ days: 1, sleep: noSleep, catalog: [] })).rejects.toThrow(/lease is held/);
  });
});
