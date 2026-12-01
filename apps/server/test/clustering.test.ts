import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { closeDb, getDb } from "../src/db/client";
import { clusters, sources } from "../src/db/schema";
import { storeItems, syncSources, type StoreStats } from "../src/ingestion/pipeline";
import type { CleanItem } from "../src/ingestion/clean";
import { canonicalizeUrl } from "../src/processing/text";
import { hoursAgo, resetDb, source } from "./helpers";

afterAll(() => closeDb());
beforeEach(async () => {
  await resetDb();
  await syncSources(await getDb(), [source("a", "http://unused/a", { name: "Source A" }), source("b", "http://unused/b", { name: "Source B" })]);
});

async function store(slug: "a" | "b", item: { title: string; url: string; excerpt?: string; publishedAt?: Date }): Promise<StoreStats> {
  const db = await getDb();
  const [row] = await db.select().from(sources).where(eq(sources.slug, slug));
  const clean: CleanItem = {
    title: item.title,
    url: item.url,
    canonicalUrl: canonicalizeUrl(item.url)!,
    excerpt: item.excerpt ?? null,
    publishedAt: item.publishedAt ?? hoursAgo(1),
    publishedAtEstimated: false,
  };
  const stats: StoreStats = { inserted: 0, updated: 0, newStories: 0, merged: 0 };
  await storeItems(db, row!, [clean], stats);
  return stats;
}
const clusterCount = async () => (await (await getDb()).select().from(clusters)).length;

describe("duplicate detection boundaries", () => {
  it("merges the same canonical URL from another source (tracking params and trailing slash ignored)", async () => {
    await store("a", { title: "Vendor ships the new runtime", url: "https://vendor.example/post" });
    const s = await store("b", { title: "Totally different wording of the headline", url: "https://www.vendor.example/post/?utm_source=hn" });
    expect(s.merged).toBe(1);
    expect(await clusterCount()).toBe(1);
  });

  it("merges identical normalised titles only within the time window", async () => {
    await store("a", { title: "Quantum Chip Breaks Error-Correction Record", url: "https://one.example/q", publishedAt: hoursAgo(10) });
    const near = await store("b", { title: "quantum chip breaks error correction record", url: "https://two.example/q", publishedAt: hoursAgo(5) });
    expect(near.merged).toBe(1);
    // Same headline more than CLUSTER_WINDOW_HOURS (72h) away is a different event (e.g. a yearly report).
    const far = await store("b", { title: "Quantum chip breaks error-correction record", url: "https://three.example/q", publishedAt: hoursAgo(10 + 100) });
    expect(far.newStories).toBe(1);
    expect(await clusterCount()).toBe(2);
  });

  it("merges close paraphrases by embedding similarity but keeps unrelated stories apart", async () => {
    const excerpt = "Acme Cloud is raising prices for its object storage service by twenty percent starting in March for all customers.";
    await store("a", { title: "Acme Cloud raises object storage prices by 20 percent", url: "https://one.example/acme", excerpt });
    const para = await store("b", { title: "Acme Cloud raises its object storage prices 20 percent", url: "https://two.example/acme", excerpt });
    expect(para.merged).toBe(1);

    // Shares a company name but is about something else entirely: must not merge.
    const other = await store("b", {
      title: "Acme Cloud opens a new office in Lisbon",
      url: "https://two.example/lisbon",
      excerpt: "The company will hire engineers for its new European office in Portugal next year.",
    });
    expect(other.newStories).toBe(1);
    const unrelated = await store("a", {
      title: "Rust compiler gets faster incremental builds",
      url: "https://one.example/rust",
      excerpt: "The compiler team landed changes that speed up incremental compilation for large workspaces.",
    });
    expect(unrelated.newStories).toBe(1);
    expect(await clusterCount()).toBe(3);
  });
});
