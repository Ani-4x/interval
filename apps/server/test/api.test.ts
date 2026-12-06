import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import type { BriefingResponse, OverviewResponse, SearchResponse, StatusResponse, StoriesResponse, StoryResponse } from "@interval/shared";
import { env } from "../src/config/env";
import { closeDb, getDb } from "../src/db/client";
import { ingestionRuns } from "../src/db/schema";
import { currentRun, runIngestion } from "../src/ingestion/pipeline";
import { feed, hoursAgo, resetDb, source, startFixtureServer, type FixtureServer } from "./helpers";

let fx: FixtureServer;
let server: Server;
let base: string;

beforeAll(async () => {
  // Limits are read when the app is built; keep them small so the test can hit them.
  env.RATE_LIMIT_SEARCH_PER_MIN = 3;
  env.ADMIN_TOKEN = "s3cret-admin-token";
  env.PROXY_SECRET = "proxy-secret-for-tests";
  const { createApp } = await import("../src/app");
  server = createApp().listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", () => resolve()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;

  fx = await startFixtureServer();
  await resetDb();
  fx.route("/wire", feed([
    { title: "Open-source database adds native vector search", link: "https://wire.example/db-vector", description: "The project merged a native vector index type, removing the need for an extension.", pubDate: hoursAgo(3) },
    { title: "Browser vendor ships passkeys sync across devices", link: "https://wire.example/passkeys", description: "Passkeys now sync between desktop and mobile installs of the browser for all users.", pubDate: hoursAgo(8) },
  ]));
  fx.route("/blog", feed([
    { title: "Native vector search lands in our database", link: "https://wire.example/db-vector?utm_source=blog", description: "Our release adds a native vector index type, so no extension is needed anymore.", pubDate: hoursAgo(4) },
  ]));
  await runIngestion("cli", {
    catalog: [source("wire", fx.url("/wire"), { name: "Wire" }), source("blog", fx.url("/blog"), { name: "Project Blog", weight: 0.9 })],
  });
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await fx.close();
  await closeDb();
});

const get = async <T>(path: string, headers: Record<string, string> = {}) => {
  const res = await fetch(`${base}${path}`, { headers });
  return { status: res.status, headers: res.headers, body: (await res.json()) as T };
};

describe("REST API (fixture source → ingestion → API)", () => {
  it("serves an ingested, de-duplicated story in the feed and by ID", async () => {
    const list = await get<StoriesResponse>("/stories?range=7d&sort=top");
    expect(list.status).toBe(200);
    expect(list.body.meta).toMatchObject({ dataMode: "live", range: { key: "7d" } });
    expect(list.body.total).toBe(2);
    const story = list.body.items.find((s) => s.title.includes("vector search"))!;
    // Two sources, same canonical URL → one story with the more authoritative source as primary.
    expect(story).toMatchObject({ sourceCount: 2, articleCount: 2, primarySource: "Project Blog", isDemo: false, category: expect.any(String) });
    expect(story.primaryUrl).toBe("https://wire.example/db-vector?utm_source=blog");

    const detail = await get<StoryResponse>(`/stories/${story.id}`);
    expect(detail.status).toBe(200);
    expect(detail.body.story.articles.map((a) => a.sourceName).sort()).toEqual(["Project Blog", "Wire"]);
    expect(detail.body.story.articles.every((a) => a.publishedAt && a.ingestedAt)).toBe(true);
  });

  it("serves overview, briefing, search and coverage metadata", async () => {
    const overview = await get<OverviewResponse>("/overview?range=24h");
    expect(overview.body.stats.developments).toBe(2);
    expect(overview.body.meta.coverage).toMatchObject({ partial: true }); // collection started minutes ago
    const briefing = await get<BriefingResponse>("/briefing?range=7d");
    expect(briefing.body.briefing).toMatchObject({ generatedBy: "heuristic", storyCount: 2 });
    const found = await get<SearchResponse>("/search?q=passkeys");
    expect(found.body.stories.map((s) => s.title)).toEqual(["Browser vendor ships passkeys sync across devices"]);
  });

  it("reports source health, coverage and operational signals on /status", async () => {
    const status = await get<StatusResponse>("/status");
    expect(status.headers.get("cache-control")).toBe("no-store");
    expect(status.body.sources.map((s) => [s.slug, s.status, s.lastItemCount])).toEqual(
      expect.arrayContaining([
        ["wire", "ok", 2],
        ["blog", "ok", 1],
      ]),
    );
    expect(status.body.health).toMatchObject({ ingestion: "idle", lastRunStatus: "success", failingSources: [] });
    expect(status.body.coverage.collectingSince).not.toBeNull();
    expect(status.body.totals.liveStories).toBe(2);
  });

  it("validates input and returns proper errors", async () => {
    expect((await get("/stories?range=custom&from=2026-11-05&to=2026-11-01")).body).toMatchObject({ error: { code: "invalid_range" } });
    expect((await get("/stories?range=12h")).status).toBe(400);
    expect((await get("/stories?limit=500")).status).toBe(400);
    expect((await get("/stories/not-a-uuid")).status).toBe(400);
    const missing = await get("/stories/00000000-0000-4000-8000-000000000000");
    expect(missing.status).toBe(404);
    expect(missing.body).toMatchObject({ error: { code: "not_found" } });
    expect((await get("/nope")).status).toBe(404);
  });

  it("has liveness and readiness checks", async () => {
    expect((await get("/health")).body).toEqual({ ok: true });
    expect((await get("/health/live")).status).toBe(200);
    const ready = await get<{ ok: boolean; checks: Record<string, unknown> }>("/ready");
    expect(ready.status).toBe(200);
    expect(ready.body.checks.database).toBe("ok");
  });

  it("rate-limits search per client IP, using X-Forwarded-For only from trusted (loopback) proxies", async () => {
    const asClient = (ip: string) => get("/search?q=vector", { "x-forwarded-for": ip });
    for (let i = 0; i < 3; i++) expect((await asClient("203.0.113.7")).status).toBe(200);
    const limited = await asClient("203.0.113.7");
    expect(limited.status).toBe(429);
    expect(limited.headers.get("retry-after")).toBeTruthy();
    expect(limited.body).toMatchObject({ error: { code: "rate_limited" } });
    // A different visitor behind the same proxy has their own budget.
    expect((await asClient("198.51.100.20")).status).toBe(200);
  });

  it("takes the client IP from the web proxy only with the right PROXY_SECRET", async () => {
    const viaProxy = (ip: string, secret: string, xff: string) =>
      get("/search?q=vector", { "x-interval-proxy-secret": secret, "x-interval-client-ip": ip, "x-forwarded-for": xff });
    for (let i = 0; i < 3; i++) expect((await viaProxy("192.0.2.50", "proxy-secret-for-tests", "192.0.2.1")).status).toBe(200);
    // Same visitor, even though the proxy's own address (X-Forwarded-For) changed: limited.
    expect((await viaProxy("192.0.2.50", "proxy-secret-for-tests", "192.0.2.2")).status).toBe(429);
    // A wrong secret means the header is ignored: the request counts against its X-Forwarded-For address instead.
    expect((await viaProxy("192.0.2.50", "wrong-secret", "192.0.2.3")).status).toBe(200);
  });

  it("protects the admin trigger with ADMIN_TOKEN", async () => {
    const post = (auth?: string) => fetch(`${base}/admin/ingest`, { method: "POST", headers: auth ? { authorization: auth } : {} });
    expect((await post()).status).toBe(401);
    expect((await post("Bearer wrong")).status).toBe(401);
    // Hold the ingestion lease so the accepted trigger doesn't reach the real source catalog (no network).
    const db = await getDb();
    await db.execute(sql`insert into job_locks (name, holder, expires_at) values ('ingestion', 'other-host:1:test', now() + interval '5 minutes')`);
    const runsBefore = (await db.select().from(ingestionRuns)).length;
    const ok = await post("Bearer s3cret-admin-token");
    expect(ok.status).toBe(202);
    await currentRun(); // wait for the triggered run (if still in flight) before releasing the lease
    // The lease was held elsewhere, so the triggered run was skipped without recording or fetching anything.
    expect((await db.select().from(ingestionRuns)).length).toBe(runsBefore);
    await db.execute(sql`delete from job_locks`);
  });

  it("sends due newsletters on the admin trigger", async () => {
    const post = (auth?: string) => fetch(`${base}/admin/newsletters`, { method: "POST", headers: auth ? { authorization: auth } : {} });
    expect((await post()).status).toBe(401);
    const ok = await post("Bearer s3cret-admin-token");
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ sent: 0 });
  });
});
