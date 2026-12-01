import { and, desc, eq, ne, sql } from "drizzle-orm";
import { CATEGORIES, isCategoryId, type Briefing, type CategoryId, type OverviewResponse, type RangeKey, type Story } from "@interval/shared";
import { getLLM } from "../ai/llm";
import { BRIEFING_SYSTEM, BriefingSchema, buildBriefingPrompt } from "../ai/prompts";
import { getDb } from "../db/client";
import { briefings } from "../db/schema";
import { logger } from "../lib/logger";
import { sha1 } from "../processing/text";
import { currentDataMode } from "./data-mode";
import { getOverview, listStories } from "./news";
import type { TimeWindow } from "./story-query";

/** Stories the briefing is written from. */
const BRIEFING_INPUT_STORIES = 16;
/** When an LLM briefing fell back to the heuristic one, retry the LLM after this long. */
const FALLBACK_RETRY_MS = 15 * 60_000;
/** Superseded briefings for the same window are kept briefly for debugging, then dropped. */
const KEEP_PER_SCOPE = 3;

const inflight = new Map<string, Promise<Briefing | null>>();

function rangeLabel(key: RangeKey, w: TimeWindow): string {
  const fmt = (d: Date) => d.toISOString().slice(0, 10);
  const preset: Record<Exclude<RangeKey, "custom">, string> = {
    "24h": "the past 24 hours",
    "7d": "the past 7 days",
    "14d": "the past 14 days",
    "30d": "the past 30 days",
    "90d": "the past 90 days",
  };
  return key === "custom" ? `${fmt(w.start)} to ${fmt(w.end)}` : `${preset[key]} (ending ${fmt(w.end)})`;
}

/** The window a briefing describes: a preset key, or a custom range's exact dates. */
export function briefingScope(key: RangeKey, w: TimeWindow): string {
  return key === "custom" ? `custom:${w.start.toISOString().slice(0, 10)}_${w.end.toISOString().slice(0, 13)}` : key;
}

interface BriefingInputs {
  items: Story[];
  overview: Omit<OverviewResponse, "meta">;
}

async function loadInputs(w: TimeWindow): Promise<BriefingInputs> {
  const [{ items }, overview] = await Promise.all([
    listStories({ window: w, sort: "top", limit: BRIEFING_INPUT_STORIES, offset: 0 }),
    getOverview(w),
  ]);
  return { items, overview };
}

/**
 * Fingerprint of everything the briefing text is generated from. An LLM briefing depends on the top stories
 * and their text, so it is regenerated only when those change (a new high-ranked story, a corrected headline,
 * a new summary, wider coverage). The heuristic briefing also quotes the period's totals, so they are included.
 */
export function briefingInputHash(inputs: BriefingInputs, generator: "llm" | "heuristic"): string {
  const stories = [...inputs.items]
    .map((s) => [s.id, s.title, s.summary || s.signal, s.category, s.sourceCount])
    .sort((a, b) => String(a[0]).localeCompare(String(b[0])));
  const extra =
    generator === "heuristic"
      ? { total: inputs.overview.stats.developments, cats: inputs.overview.categories.slice(0, 3), lead: inputs.items[0]?.id }
      : {};
  return sha1(JSON.stringify({ stories, extra })).slice(0, 20);
}

/** Deterministic briefing built from ranked stories when no LLM is configured (or the LLM fails). */
function heuristicBriefing(key: RangeKey, w: TimeWindow, stories: Story[], total: number, cats: { category: CategoryId; count: number }[]): Briefing {
  const lead = stories[0]!;
  const topCats = cats.slice(0, 3).map((c) => `${CATEGORIES[c.category].label} (${c.count})`);
  const picks: Story[] = [];
  const seen = new Set<CategoryId>();
  for (const s of stories) {
    if (picks.length >= 5) break;
    if (!seen.has(s.category) || picks.length >= 4) {
      picks.push(s);
      seen.add(s.category);
    }
  }
  return {
    headline: lead.title,
    overview: `${total} developments tracked over ${rangeLabel(key, w).replace(/ \(ending.*\)$/, "")}. Most activity came from ${topCats.join(", ")}. The highest-ranked story: ${lead.title}.`,
    takeaways: picks.map((s) => ({
      title: s.title,
      detail: s.summary || s.signal,
      category: s.category,
      storyIds: [s.id],
    })),
    generatedBy: "heuristic",
    model: null,
    generatedAt: new Date().toISOString(),
    storyCount: total,
  };
}

async function generate(key: RangeKey, w: TimeWindow, inputs: BriefingInputs, cacheKey: string, scope: string, inputHash: string): Promise<Briefing> {
  const { items, overview } = inputs;
  let briefing: Briefing | null = null;
  const llm = getLLM();
  if (llm && items.length >= 3) {
    try {
      const out = await llm.generate({
        system: BRIEFING_SYSTEM,
        prompt: buildBriefingPrompt(
          rangeLabel(key, w),
          items.map((s) => ({ ...s, summary: s.summary || s.signal })),
        ),
        schema: BriefingSchema,
        maxTokens: 4000,
      });
      const validIds = new Set(items.map((s) => s.id));
      const takeaways = out.takeaways
        .map((t) => ({
          title: t.title.trim(),
          detail: t.detail.trim(),
          category: isCategoryId(t.category) ? t.category : "software",
          storyIds: t.storyIds.filter((id) => validIds.has(id)).slice(0, 3),
        }))
        .filter((t) => t.title && t.detail)
        .slice(0, 6);
      if (takeaways.length >= 2) {
        briefing = {
          headline: out.headline.trim().replace(/\.$/, ""),
          overview: out.overview.trim(),
          takeaways,
          generatedBy: "llm",
          model: llm.model,
          generatedAt: new Date().toISOString(),
          storyCount: overview.stats.developments,
        };
      }
    } catch (err) {
      logger.warn("Briefing generation via LLM failed; using heuristic briefing", err);
    }
  }
  briefing ??= heuristicBriefing(key, w, items, overview.stats.developments, overview.categories);

  const db = await getDb();
  await db
    .insert(briefings)
    .values({ cacheKey, scope, inputHash, rangeStart: w.start, rangeEnd: w.end, content: briefing, generatedBy: briefing.generatedBy, model: briefing.model })
    .onConflictDoUpdate({ target: briefings.cacheKey, set: { content: briefing, generatedBy: briefing.generatedBy, model: briefing.model, createdAt: new Date() } });
  // Older briefings for the same window are superseded; keep only the most recent few.
  await db.execute(sql`
    delete from briefings where scope = ${scope} and cache_key <> ${cacheKey} and id not in (
      select id from briefings where scope = ${scope} order by created_at desc limit ${KEEP_PER_SCOPE}
    )`);
  return briefing;
}

/**
 * Returns the briefing for a window. The cache key includes a fingerprint of the briefing's inputs, so:
 *  - after ingestion adds or changes top stories, the next call (the scheduler warms 24h/7d) regenerates it;
 *  - when nothing relevant changed, the cached briefing is returned and no LLM call is made.
 */
export async function getBriefing(key: RangeKey, w: TimeWindow): Promise<Briefing | null> {
  const inputs = await loadInputs(w);
  if (inputs.items.length === 0) return null;

  const llm = getLLM();
  const generator = llm && inputs.items.length >= 3 ? "llm" : "heuristic";
  const scope = briefingScope(key, w);
  const inputHash = briefingInputHash(inputs, generator);
  const cacheKey = `${scope}:${await currentDataMode()}:${generator === "llm" ? `${llm!.name}/${llm!.model}` : "heuristic"}:${inputHash}`;

  const db = await getDb();
  const [hit] = await db.select().from(briefings).where(eq(briefings.cacheKey, cacheKey)).limit(1);
  const fallbackExpired = hit && generator === "llm" && hit.generatedBy !== "llm" && Date.now() - hit.createdAt.getTime() > FALLBACK_RETRY_MS;
  // The development count can move without changing the briefing's text; always report the current one.
  if (hit && !fallbackExpired) return { ...hit.content, storyCount: inputs.overview.stats.developments };

  const existing = inflight.get(cacheKey);
  if (existing) return existing;
  const p = generate(key, w, inputs, cacheKey, scope, inputHash).finally(() => inflight.delete(cacheKey));
  inflight.set(cacheKey, p);
  return p;
}

/** Most recent cached briefing for a window (diagnostics/tests). */
export async function latestCachedBriefing(scope: string) {
  const db = await getDb();
  const [row] = await db.select().from(briefings).where(eq(briefings.scope, scope)).orderBy(desc(briefings.createdAt)).limit(1);
  return row ?? null;
}

/** Drops old cached briefings (keeps the table small). */
export async function pruneBriefings(maxAgeDays = 7): Promise<number> {
  const db = await getDb();
  const rows = await db
    .delete(briefings)
    .where(and(sql`created_at < now() - make_interval(days => ${maxAgeDays})`, ne(briefings.cacheKey, "")))
    .returning({ id: briefings.id });
  return rows.length;
}
