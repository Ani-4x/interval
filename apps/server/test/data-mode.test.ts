import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { resolveRange } from "@interval/shared";
import { env } from "../src/config/env";
import { closeDb, getDb, queryRows } from "../src/db/client";
import { seedDemo } from "../src/demo/seed";
import { runIngestion } from "../src/ingestion/pipeline";
import { currentDataMode, invalidateDataModeCache } from "../src/services/data-mode";
import { getStory, listStories, search } from "../src/services/news";
import { feed, hoursAgo, resetDb, source, startFixtureServer, type FixtureServer } from "./helpers";

let fx: FixtureServer;
const originalMode = env.DEMO_DATA;
beforeAll(async () => {
  fx = await startFixtureServer();
  fx.route("/live", feed([{ title: "Live story about compiler releases", link: "https://live.example/compiler", description: "A real story collected from a live feed, not demo data at all.", pubDate: hoursAgo(2) }]));
});
afterAll(async () => {
  env.DEMO_DATA = originalMode;
  await fx.close();
  await closeDb();
});
beforeEach(async () => {
  await resetDb();
});

function setMode(mode: typeof env.DEMO_DATA) {
  env.DEMO_DATA = mode;
  invalidateDataModeCache();
}
const week = () => resolveRange({ range: "90d" });
async function anyDemoStoryId() {
  const [row] = await queryRows<{ id: string }>(await getDb(), sql`select id from clusters where is_demo = true limit 1`);
  return row!.id;
}
async function addLive() {
  await runIngestion("cli", { catalog: [source("live", fx.url("/live"))] });
  invalidateDataModeCache();
}

describe("DEMO_DATA=never", () => {
  it("reports empty (not live) for an empty database", async () => {
    setMode("never");
    expect(await currentDataMode()).toBe("empty");
  });

  it("hides demo stories everywhere, including direct story requests", async () => {
    setMode("never");
    await seedDemo(await getDb());
    invalidateDataModeCache();
    expect(await currentDataMode()).toBe("empty");
    expect((await listStories({ window: week(), sort: "top", limit: 50, offset: 0 })).total).toBe(0);
    expect(await getStory(await anyDemoStoryId())).toBeNull();
    await addLive();
    expect(await currentDataMode()).toBe("live");
  });
});

describe("DEMO_DATA=auto", () => {
  it("shows demo data only until live data exists, then hides it including by ID", async () => {
    setMode("auto");
    expect(await currentDataMode()).toBe("empty");
    await seedDemo(await getDb());
    invalidateDataModeCache();
    const demoId = await anyDemoStoryId();
    expect(await currentDataMode()).toBe("demo");
    expect((await getStory(demoId))?.isDemo).toBe(true);
    expect((await listStories({ window: week(), sort: "top", limit: 50, offset: 0 })).items.every((s) => s.isDemo)).toBe(true);

    await addLive();
    expect(await currentDataMode()).toBe("live");
    expect(await getStory(demoId)).toBeNull();
    const list = await listStories({ window: week(), sort: "top", limit: 50, offset: 0 });
    expect(list.items.map((s) => s.isDemo)).toEqual([false]);
    const found = await search("compiler", week());
    expect(found.stories.every((s) => !s.isDemo)).toBe(true);
  });
});

describe("DEMO_DATA=always", () => {
  it("shows both, labelled, and reports mixed", async () => {
    setMode("always");
    expect(await currentDataMode()).toBe("empty");
    await seedDemo(await getDb());
    await addLive();
    expect(await currentDataMode()).toBe("mixed");
    const demoId = await anyDemoStoryId();
    expect((await getStory(demoId))?.isDemo).toBe(true);
    const list = await listStories({ window: week(), sort: "latest", limit: 50, offset: 0 });
    expect(list.items.some((s) => s.isDemo)).toBe(true);
    expect(list.items.some((s) => !s.isDemo)).toBe(true);
  });
});
