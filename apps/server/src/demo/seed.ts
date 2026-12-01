import { sql } from "drizzle-orm";
import { HashEmbeddingProvider, getEmbeddingProvider } from "../ai/embeddings";
import { queryRows, type DB } from "../db/client";
import { articles, clusters, sources } from "../db/schema";
import { logger } from "../lib/logger";
import { popularityFrom } from "../processing/classify";
import { entityKey } from "../processing/entities";
import { titleHash } from "../processing/text";
import { invalidateDataModeCache } from "../services/data-mode";
import { DEMO_SOURCES, DEMO_STORIES } from "./dataset";

const slugify = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60);

export async function demoStoryCount(db: DB): Promise<number> {
  const [row] = await queryRows<{ n: number }>(db, sql`select count(*)::int as n from clusters where is_demo = true`);
  return row?.n ?? 0;
}

/**
 * Seeds the clearly-labelled demonstration dataset. Timestamps are relative to "now" so every time
 * range has content. Re-running replaces existing demo rows.
 */
export async function seedDemo(db: DB): Promise<number> {
  await clearDemo(db);
  const now = Date.now();

  const sourceIds: number[] = [];
  for (const s of DEMO_SOURCES) {
    const [row] = await db
      .insert(sources)
      .values({
        slug: s.slug,
        name: s.name,
        kind: "demo",
        url: `https://example.com/demo/${s.slug}`,
        homepage: "https://example.com",
        weight: s.weight,
        enabled: false,
        isDemo: true,
        lastStatus: "ok",
        lastFetchedAt: new Date(now),
        lastSuccessAt: new Date(now),
      })
      .returning({ id: sources.id });
    sourceIds.push(row!.id);
  }

  // Demo rows are embedded with the local hasher unless a remote provider is configured.
  const embedder = getEmbeddingProvider();
  let vectors: number[][];
  try {
    vectors = await embedder.embed(DEMO_STORIES.map((s) => `${s.title}. ${s.summary}`));
  } catch {
    vectors = await new HashEmbeddingProvider().embed(DEMO_STORIES.map((s) => `${s.title}. ${s.summary}`));
  }

  for (const [i, story] of DEMO_STORIES.entries()) {
    const first = new Date(now - story.h * 3_600_000);
    const entities = story.entities.map(([name, type]) => ({ name, type }));
    const forumIdx = DEMO_SOURCES.length - 1;
    // Pick covering sources: editorial first, forum included when the story has points.
    const picks = DEMO_SOURCES.map((_, idx) => idx)
      .filter((idx) => idx !== forumIdx)
      .slice(0, Math.max(1, story.sources - (story.points ? 1 : 0)));
    if (story.points) picks.push(forumIdx);
    const engagement = story.points || story.stars ? { points: story.points, comments: story.points ? Math.round(story.points * 0.45) : undefined, stars: story.stars } : null;
    const slug = slugify(story.title);
    const primaryIdx = picks[0]!;
    const primaryUrl = `https://example.com/demo/${slug}`;

    const [cluster] = await db
      .insert(clusters)
      .values({
        title: story.title,
        summary: story.summary,
        whyItMatters: story.why,
        category: story.cat,
        categories: [story.cat],
        entities,
        entityKeys: entities.map((e) => entityKey(e.name)),
        importance: story.imp / 10,
        popularity: popularityFrom(engagement),
        engagement,
        sourceCount: picks.length,
        articleCount: picks.length,
        primaryUrl,
        primarySourceName: DEMO_SOURCES[primaryIdx]!.name,
        firstPublishedAt: first,
        lastPublishedAt: new Date(first.getTime() + (picks.length - 1) * 40 * 60_000),
        embedding: vectors[i],
        summaryStatus: "demo",
        model: "demo-dataset",
        isDemo: true,
        createdAt: new Date(first.getTime() + 5 * 60_000),
      })
      .returning({ id: clusters.id });

    for (const [n, idx] of picks.entries()) {
      const isForum = idx === forumIdx;
      const url = n === 0 ? primaryUrl : `https://example.com/demo/${DEMO_SOURCES[idx]!.slug}/${slug}`;
      await db.insert(articles).values({
        sourceId: sourceIds[idx]!,
        clusterId: cluster!.id,
        url,
        canonicalUrl: url,
        title: story.title,
        titleHash: titleHash(story.title),
        excerpt: `[Demo excerpt] ${story.summary}`,
        author: "Demo Author",
        publishedAt: new Date(first.getTime() + n * 40 * 60_000),
        ingestedAt: new Date(first.getTime() + n * 40 * 60_000 + 5 * 60_000),
        engagement: isForum ? engagement : null,
        discussionUrl: isForum ? `https://example.com/demo/forum/${slug}` : null,
        entities,
        embedding: vectors[i],
        isDemo: true,
      });
    }
  }
  invalidateDataModeCache();
  logger.info(`Seeded ${DEMO_STORIES.length} demo stories (clearly labelled as demonstration data)`);
  return DEMO_STORIES.length;
}

export async function clearDemo(db: DB): Promise<void> {
  await db.execute(sql`delete from articles where is_demo = true`);
  await db.execute(sql`delete from clusters where is_demo = true`);
  await db.execute(sql`delete from sources where is_demo = true`);
  await db.execute(sql`delete from briefings`);
  invalidateDataModeCache();
}
