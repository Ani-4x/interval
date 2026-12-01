import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { resolveRange } from "@interval/shared";
import { closeDb } from "../src/db/client";
import { runIngestion } from "../src/ingestion/pipeline";
import { warmBriefings } from "../src/ingestion/scheduler";
import { setLLMProviderForTesting } from "../src/ai/llm";
import { getBriefing, latestCachedBriefing } from "../src/services/briefing";
import { feed, fakeLLM, hoursAgo, resetDb, source, startFixtureServer, type FeedItem, type FixtureServer } from "./helpers";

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
  setLLMProviderForTesting(null);
});

const baseItems: FeedItem[] = [
  { title: "Browser engine adds WebGPU compute shaders", link: "https://n.example/webgpu", description: "Compute shaders are now enabled by default for all users of the engine.", pubDate: hoursAgo(20) },
  { title: "Package registry enforces two-factor auth", link: "https://n.example/2fa", description: "Maintainers of popular packages must enable two-factor authentication now.", pubDate: hoursAgo(30) },
  { title: "Cloud provider opens three new regions", link: "https://n.example/regions", description: "The new regions are in South America, Africa and Southeast Asia this year.", pubDate: hoursAgo(40) },
  { title: "Database release improves vector search", link: "https://n.example/vector", description: "The release adds faster approximate nearest neighbour search to the database.", pubDate: hoursAgo(50) },
];
const scope7d = () => resolveRange({ range: "7d" });

describe("briefing freshness", () => {
  it("does not regenerate an LLM briefing when ingestion brings no relevant change", async () => {
    const llm = fakeLLM();
    setLLMProviderForTesting(llm.provider);
    fx.route("/feed", feed(baseItems));
    const catalog = [source("feed", fx.url("/feed"))];

    await runIngestion("cli", { catalog });
    await warmBriefings();
    const first = await getBriefing("7d", scope7d());
    expect(first?.generatedBy).toBe("llm");
    // 7d uses the LLM; the 24h window holds a single story, below the 3 needed, so it is heuristic.
    const briefingCalls = llm.calls.briefing;
    expect(briefingCalls).toBe(1);

    // Same feed again → same inputs → cached briefing, no LLM call.
    await runIngestion("cli", { catalog });
    await warmBriefings();
    const again = await getBriefing("7d", scope7d());
    expect(llm.calls.briefing).toBe(briefingCalls);
    expect(again!.generatedAt).toBe(first!.generatedAt);
    expect(again!.headline).toBe(first!.headline);
  });

  it("regenerates after ingestion adds a new high-ranked story", async () => {
    const llm = fakeLLM();
    setLLMProviderForTesting(llm.provider);
    fx.route("/feed", feed(baseItems));
    fx.route("/official", feed([]));
    const catalog = [source("feed", fx.url("/feed")), source("official", fx.url("/official"), { name: "Official", weight: 0.95 })];

    await runIngestion("cli", { catalog });
    await warmBriefings();
    const before = await getBriefing("7d", scope7d());
    const calls = llm.calls.briefing;

    fx.route("/official", feed([{ title: "Major model launch with open weights", link: "https://official.example/launch", description: "The company released a frontier model with open weights and a permissive license.", pubDate: hoursAgo(1) }]));
    const stats = await runIngestion("cli", { catalog });
    expect(stats.newStories).toBe(1);
    await warmBriefings();

    const after = await getBriefing("7d", scope7d());
    expect(llm.calls.briefing).toBeGreaterThan(calls);
    expect(after!.generatedAt).not.toBe(before!.generatedAt);
    expect(llm.calls.briefingPrompts.at(-1)).toContain("Major model launch with open weights");
    expect(after!.takeaways.some((t) => t.title.includes("Major model launch"))).toBe(true);
    expect(after!.storyCount).toBe(5);

    // The superseded briefing for the same window is replaced in the cache.
    const cached = await latestCachedBriefing("7d");
    expect(cached!.content.generatedAt).toBe(after!.generatedAt);
  });

  it("keeps heuristic briefings current too (no LLM configured)", async () => {
    fx.route("/feed", feed(baseItems.slice(0, 2)));
    const catalog = [source("feed", fx.url("/feed"))];
    await runIngestion("cli", { catalog });
    await warmBriefings();
    const before = await getBriefing("7d", scope7d());
    expect(before).toMatchObject({ generatedBy: "heuristic", storyCount: 2 });

    // Unchanged → identical cached briefing.
    await runIngestion("cli", { catalog });
    expect((await getBriefing("7d", scope7d()))!.generatedAt).toBe(before!.generatedAt);

    fx.route("/feed", feed(baseItems));
    await runIngestion("cli", { catalog });
    await warmBriefings();
    const after = await getBriefing("7d", scope7d());
    expect(after!.storyCount).toBe(4);
    expect(after!.overview).toMatch(/^4 developments/);
    expect(after!.generatedAt).not.toBe(before!.generatedAt);
  });

  it("returns null when the window has no stories", async () => {
    expect(await getBriefing("24h", resolveRange({ range: "24h" }))).toBeNull();
  });
});
