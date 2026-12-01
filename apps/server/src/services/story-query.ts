import { sql, type SQL } from "drizzle-orm";
import { rangeDurationHours, type Engagement, type Entity, type Story, type CategoryId } from "@interval/shared";
import { signalLine } from "../processing/classify";

export interface TimeWindow {
  start: Date;
  end: Date;
}

/** Selected columns for a Story, aliased for direct mapping. Expects the clusters alias `c`. */
export const STORY_COLUMNS = sql`
  c.id, c.title, c.summary, c.why_it_matters as "whyItMatters", c.category, c.categories, c.entities,
  c.first_published_at as "firstPublishedAt", c.last_published_at as "lastPublishedAt", c.event_at as "eventAt",
  c.created_at as "createdAt", c.primary_url as "primaryUrl", c.primary_source_name as "primarySourceName",
  c.source_count as "sourceCount", c.article_count as "articleCount", c.importance, c.popularity,
  c.engagement, c.summary_status as "summaryStatus", c.is_demo as "isDemo"`;

export interface StoryRow {
  id: string;
  title: string;
  summary: string;
  whyItMatters: string | null;
  category: CategoryId;
  categories: CategoryId[] | null;
  entities: Entity[] | null;
  firstPublishedAt: Date | string;
  lastPublishedAt: Date | string;
  eventAt: Date | string | null;
  createdAt: Date | string;
  primaryUrl: string;
  primarySourceName: string;
  sourceCount: number;
  articleCount: number;
  importance: number;
  popularity: number;
  engagement: Engagement | null;
  summaryStatus: string;
  isDemo: boolean;
  score?: number | string | null;
}

/**
 * Composite ranking score (0–100) for a window:
 *   importance (editorial) · popularity (engagement) · coverage (distinct sources) · recency (decays over the window)
 */
export function scoreExpr(window: TimeWindow): SQL {
  const halfLife = Math.max(6, rangeDurationHours(window) / 2.5);
  const end = window.end.toISOString();
  return sql`(100 * (
    0.42 * c.importance
    + 0.20 * c.popularity
    + 0.14 * least(1.0, ln(greatest(c.source_count, 1)) / ln(6))
    + 0.24 * exp(-greatest(0, extract(epoch from (${end}::timestamptz - c.first_published_at)) / 3600.0) / ${halfLife})
  ))`;
}

export const inWindow = (w: TimeWindow): SQL =>
  sql`c.first_published_at >= ${w.start.toISOString()}::timestamptz and c.first_published_at <= ${w.end.toISOString()}::timestamptz`;

const iso = (v: Date | string | null | undefined): string | null => (v ? new Date(v).toISOString() : null);

export function toStory(row: StoryRow): Story {
  const entities = row.entities ?? [];
  const categories = row.categories?.length ? row.categories : [row.category];
  return {
    id: row.id,
    title: row.title,
    summary: row.summary,
    whyItMatters: row.whyItMatters && row.whyItMatters.trim() ? row.whyItMatters : null,
    signal: signalLine({
      sourceCount: row.sourceCount,
      engagement: row.engagement,
      entities,
      primarySource: row.primarySourceName,
    }),
    category: row.category,
    categories,
    entities,
    publishedAt: iso(row.firstPublishedAt)!,
    updatedAt: iso(row.lastPublishedAt)!,
    eventAt: iso(row.eventAt),
    ingestedAt: iso(row.createdAt)!,
    primaryUrl: row.primaryUrl,
    primarySource: row.primarySourceName,
    sourceCount: row.sourceCount,
    articleCount: row.articleCount,
    importance: Math.round(row.importance * 100),
    score: row.score != null ? Math.round(Number(row.score)) : Math.round(row.importance * 100),
    engagement: row.engagement,
    summarySource: row.summaryStatus === "llm" ? "llm" : "heuristic",
    isDemo: row.isDemo,
  };
}

/** Greedy diversity selection: keeps rank order but caps items per category. */
export function diversify<T extends { category: CategoryId }>(items: T[], limit: number, perCategory: number): T[] {
  const picked: T[] = [];
  const counts = new Map<CategoryId, number>();
  const overflow: T[] = [];
  for (const it of items) {
    if (picked.length >= limit) break;
    const n = counts.get(it.category) ?? 0;
    if (n < perCategory) {
      picked.push(it);
      counts.set(it.category, n + 1);
    } else overflow.push(it);
  }
  for (const it of overflow) if (picked.length < limit) picked.push(it);
  return picked;
}
