import { sql } from "drizzle-orm";
import {
  boolean,
  customType,
  index,
  integer,
  jsonb,
  pgTable,
  real,
  serial,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  vector,
} from "drizzle-orm/pg-core";
import type { CategoryId, Engagement, Entity, Briefing } from "@interval/shared";

const tsvector = customType<{ data: string }>({
  dataType() {
    return "tsvector";
  },
});

const tstz = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });

export const sources = pgTable("sources", {
  id: serial("id").primaryKey(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  kind: text("kind").notNull(), // rss | hackernews | github-search | demo
  url: text("url").notNull(),
  homepage: text("homepage"),
  defaultCategory: text("default_category").$type<CategoryId>(),
  /** Editorial authority 0–1, used when picking the primary article and ranking. */
  weight: real("weight").notNull().default(0.6),
  enabled: boolean("enabled").notNull().default(true),
  isDemo: boolean("is_demo").notNull().default(false),
  config: jsonb("config").$type<Record<string, unknown>>().notNull().default({}),
  etag: text("etag"),
  lastModified: text("last_modified"),
  lastFetchedAt: tstz("last_fetched_at"),
  lastSuccessAt: tstz("last_success_at"),
  lastStatus: text("last_status").notNull().default("pending"),
  lastError: text("last_error"),
  lastItemCount: integer("last_item_count"),
  /** Failed runs in a row (reset by a success); drives "repeatedly failing" alerts. */
  consecutiveFailures: integer("consecutive_failures").notNull().default(0),
  /** Fetch attempts used by the last run (>1 means transient failures were retried). */
  lastAttempts: integer("last_attempts"),
  lastDurationMs: integer("last_duration_ms"),
  createdAt: tstz("created_at").notNull().defaultNow(),
});

export const clusters = pgTable(
  "clusters",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    title: text("title").notNull(),
    summary: text("summary").notNull().default(""),
    whyItMatters: text("why_it_matters"),
    category: text("category").$type<CategoryId>().notNull(),
    categories: text("categories").array().$type<CategoryId[]>().notNull().default(sql`'{}'::text[]`),
    entities: jsonb("entities").$type<Entity[]>().notNull().default([]),
    /** Lower-cased entity names for fast containment lookups. */
    entityKeys: text("entity_keys").array().notNull().default(sql`'{}'::text[]`),
    /** 0–1 editorial importance (LLM or heuristic). */
    importance: real("importance").notNull().default(0.3),
    /** 0–1 normalised engagement across member articles. */
    popularity: real("popularity").notNull().default(0),
    engagement: jsonb("engagement").$type<Engagement>(),
    sourceCount: integer("source_count").notNull().default(1),
    articleCount: integer("article_count").notNull().default(1),
    primaryArticleId: uuid("primary_article_id"),
    primaryUrl: text("primary_url").notNull(),
    primarySourceName: text("primary_source_name").notNull(),
    firstPublishedAt: tstz("first_published_at").notNull(),
    lastPublishedAt: tstz("last_published_at").notNull(),
    eventAt: tstz("event_at"),
    embedding: vector("embedding", { dimensions: 384 }),
    summaryStatus: text("summary_status").notNull().default("pending"), // pending | llm | heuristic | failed
    summaryInputHash: text("summary_input_hash"),
    summarizedAt: tstz("summarized_at"),
    model: text("model"),
    isDemo: boolean("is_demo").notNull().default(false),
    createdAt: tstz("created_at").notNull().defaultNow(),
    updatedAt: tstz("updated_at").notNull().defaultNow(),
    searchVector: tsvector("search_vector").generatedAlwaysAs(
      sql`setweight(to_tsvector('english', coalesce(title, '')), 'A') || setweight(to_tsvector('english', coalesce(summary, '')), 'B')`,
    ),
  },
  (t) => [
    index("clusters_first_published_idx").on(t.firstPublishedAt),
    index("clusters_last_published_idx").on(t.lastPublishedAt),
    index("clusters_category_idx").on(t.category, t.firstPublishedAt),
    index("clusters_demo_idx").on(t.isDemo),
    index("clusters_summary_status_idx").on(t.summaryStatus),
    index("clusters_entity_keys_idx").using("gin", t.entityKeys),
    index("clusters_search_idx").using("gin", t.searchVector),
    index("clusters_embedding_idx").using("hnsw", t.embedding.op("vector_cosine_ops")),
  ],
);

export const articles = pgTable(
  "articles",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sourceId: integer("source_id")
      .notNull()
      .references(() => sources.id, { onDelete: "cascade" }),
    clusterId: uuid("cluster_id").references(() => clusters.id, { onDelete: "set null" }),
    externalId: text("external_id"),
    url: text("url").notNull(),
    canonicalUrl: text("canonical_url").notNull(),
    title: text("title").notNull(),
    titleHash: text("title_hash").notNull(),
    /** Short feed-provided excerpt (≤500 chars). Full articles are never stored. */
    excerpt: text("excerpt"),
    author: text("author"),
    publishedAt: tstz("published_at").notNull(),
    ingestedAt: tstz("ingested_at").notNull().defaultNow(),
    eventAt: tstz("event_at"),
    engagement: jsonb("engagement").$type<Engagement>(),
    discussionUrl: text("discussion_url"),
    entities: jsonb("entities").$type<Entity[]>().notNull().default([]),
    embedding: vector("embedding", { dimensions: 384 }),
    isDemo: boolean("is_demo").notNull().default(false),
  },
  (t) => [
    uniqueIndex("articles_source_url_uq").on(t.sourceId, t.canonicalUrl),
    index("articles_canonical_url_idx").on(t.canonicalUrl),
    index("articles_title_hash_idx").on(t.titleHash),
    index("articles_cluster_idx").on(t.clusterId),
    index("articles_published_idx").on(t.publishedAt),
  ],
);

export const briefings = pgTable(
  "briefings",
  {
    id: serial("id").primaryKey(),
    cacheKey: text("cache_key").notNull(),
    rangeStart: tstz("range_start").notNull(),
    rangeEnd: tstz("range_end").notNull(),
    content: jsonb("content").$type<Briefing>().notNull(),
    /** Which window this briefing describes (e.g. `7d`, `custom:2026-11-01_2026-11-07`); newer entries supersede older ones. */
    scope: text("scope"),
    /** Fingerprint of the stories/text the briefing was generated from. */
    inputHash: text("input_hash"),
    generatedBy: text("generated_by").notNull(),
    model: text("model"),
    createdAt: tstz("created_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("briefings_cache_key_uq").on(t.cacheKey),
    index("briefings_created_idx").on(t.createdAt),
    index("briefings_scope_idx").on(t.scope, t.createdAt),
  ],
);

export const ingestionRuns = pgTable(
  "ingestion_runs",
  {
    id: serial("id").primaryKey(),
    trigger: text("trigger").notNull(), // cron | startup | manual | cli
    status: text("status").notNull().default("running"), // running | success | partial | failed
    startedAt: tstz("started_at").notNull().defaultNow(),
    finishedAt: tstz("finished_at"),
    stats: jsonb("stats").$type<Record<string, unknown>>().notNull().default({}),
    error: text("error"),
  },
  (t) => [index("ingestion_runs_started_idx").on(t.startedAt)],
);

/**
 * Lease-based job lock (works on PostgreSQL and PGlite). Keeps ingestion/backfill single-flight even if
 * several API processes share one database.
 */
export const jobLocks = pgTable("job_locks", {
  name: text("name").primaryKey(),
  holder: text("holder").notNull(),
  acquiredAt: tstz("acquired_at").notNull().defaultNow(),
  expiresAt: tstz("expires_at").notNull(),
});

/** Resumable historical backfill progress per source. */
export const backfillState = pgTable("backfill_state", {
  sourceSlug: text("source_slug").primaryKey(),
  /** Oldest instant fully covered so far (backfill walks backwards from `newestAt`). */
  oldestAt: tstz("oldest_at").notNull(),
  newestAt: tstz("newest_at").notNull(),
  /** Requested lower bound; the backfill is complete when `oldestAt <= targetAt`. */
  targetAt: tstz("target_at").notNull(),
  items: integer("items").notNull().default(0),
  status: text("status").notNull().default("running"), // running | complete | error
  error: text("error"),
  updatedAt: tstz("updated_at").notNull().defaultNow(),
});

export type SourceRow = typeof sources.$inferSelect;
export type ClusterRow = typeof clusters.$inferSelect;
export type ArticleRow = typeof articles.$inferSelect;
export type NewArticle = typeof articles.$inferInsert;
export type NewCluster = typeof clusters.$inferInsert;

export const accounts = pgTable("accounts", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
});

export const sessions = pgTable("sessions", {
  tokenHash: text("token_hash").primaryKey(),
  accountId: uuid("account_id").notNull().references(() => accounts.id, { onDelete: "cascade" }),
  expiresAt: tstz("expires_at").notNull(),
}, (table) => [index("sessions_expires_at_idx").on(table.expiresAt)]);
