-- pgvector is required for embedding similarity search
CREATE EXTENSION IF NOT EXISTS vector;--> statement-breakpoint
CREATE TABLE "articles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"source_id" integer NOT NULL,
	"cluster_id" uuid,
	"external_id" text,
	"url" text NOT NULL,
	"canonical_url" text NOT NULL,
	"title" text NOT NULL,
	"title_hash" text NOT NULL,
	"excerpt" text,
	"author" text,
	"published_at" timestamp with time zone NOT NULL,
	"ingested_at" timestamp with time zone DEFAULT now() NOT NULL,
	"event_at" timestamp with time zone,
	"engagement" jsonb,
	"discussion_url" text,
	"entities" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"embedding" vector(384),
	"is_demo" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "briefings" (
	"id" serial PRIMARY KEY NOT NULL,
	"cache_key" text NOT NULL,
	"range_start" timestamp with time zone NOT NULL,
	"range_end" timestamp with time zone NOT NULL,
	"content" jsonb NOT NULL,
	"generated_by" text NOT NULL,
	"model" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "clusters" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"title" text NOT NULL,
	"summary" text DEFAULT '' NOT NULL,
	"why_it_matters" text,
	"category" text NOT NULL,
	"categories" text[] DEFAULT '{}'::text[] NOT NULL,
	"entities" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"entity_keys" text[] DEFAULT '{}'::text[] NOT NULL,
	"importance" real DEFAULT 0.3 NOT NULL,
	"popularity" real DEFAULT 0 NOT NULL,
	"engagement" jsonb,
	"source_count" integer DEFAULT 1 NOT NULL,
	"article_count" integer DEFAULT 1 NOT NULL,
	"primary_article_id" uuid,
	"primary_url" text NOT NULL,
	"primary_source_name" text NOT NULL,
	"first_published_at" timestamp with time zone NOT NULL,
	"last_published_at" timestamp with time zone NOT NULL,
	"event_at" timestamp with time zone,
	"embedding" vector(384),
	"summary_status" text DEFAULT 'pending' NOT NULL,
	"summary_input_hash" text,
	"summarized_at" timestamp with time zone,
	"model" text,
	"is_demo" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"search_vector" "tsvector" GENERATED ALWAYS AS (setweight(to_tsvector('english', coalesce(title, '')), 'A') || setweight(to_tsvector('english', coalesce(summary, '')), 'B')) STORED
);
--> statement-breakpoint
CREATE TABLE "ingestion_runs" (
	"id" serial PRIMARY KEY NOT NULL,
	"trigger" text NOT NULL,
	"status" text DEFAULT 'running' NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	"stats" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"error" text
);
--> statement-breakpoint
CREATE TABLE "sources" (
	"id" serial PRIMARY KEY NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"kind" text NOT NULL,
	"url" text NOT NULL,
	"homepage" text,
	"default_category" text,
	"weight" real DEFAULT 0.6 NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"is_demo" boolean DEFAULT false NOT NULL,
	"config" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"etag" text,
	"last_modified" text,
	"last_fetched_at" timestamp with time zone,
	"last_success_at" timestamp with time zone,
	"last_status" text DEFAULT 'pending' NOT NULL,
	"last_error" text,
	"last_item_count" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sources_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
ALTER TABLE "articles" ADD CONSTRAINT "articles_source_id_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."sources"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "articles" ADD CONSTRAINT "articles_cluster_id_clusters_id_fk" FOREIGN KEY ("cluster_id") REFERENCES "public"."clusters"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "articles_source_url_uq" ON "articles" USING btree ("source_id","canonical_url");--> statement-breakpoint
CREATE INDEX "articles_canonical_url_idx" ON "articles" USING btree ("canonical_url");--> statement-breakpoint
CREATE INDEX "articles_title_hash_idx" ON "articles" USING btree ("title_hash");--> statement-breakpoint
CREATE INDEX "articles_cluster_idx" ON "articles" USING btree ("cluster_id");--> statement-breakpoint
CREATE INDEX "articles_published_idx" ON "articles" USING btree ("published_at");--> statement-breakpoint
CREATE UNIQUE INDEX "briefings_cache_key_uq" ON "briefings" USING btree ("cache_key");--> statement-breakpoint
CREATE INDEX "briefings_created_idx" ON "briefings" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "clusters_first_published_idx" ON "clusters" USING btree ("first_published_at");--> statement-breakpoint
CREATE INDEX "clusters_last_published_idx" ON "clusters" USING btree ("last_published_at");--> statement-breakpoint
CREATE INDEX "clusters_category_idx" ON "clusters" USING btree ("category","first_published_at");--> statement-breakpoint
CREATE INDEX "clusters_demo_idx" ON "clusters" USING btree ("is_demo");--> statement-breakpoint
CREATE INDEX "clusters_summary_status_idx" ON "clusters" USING btree ("summary_status");--> statement-breakpoint
CREATE INDEX "clusters_entity_keys_idx" ON "clusters" USING gin ("entity_keys");--> statement-breakpoint
CREATE INDEX "clusters_search_idx" ON "clusters" USING gin ("search_vector");--> statement-breakpoint
CREATE INDEX "clusters_embedding_idx" ON "clusters" USING hnsw ("embedding" vector_cosine_ops);--> statement-breakpoint
CREATE INDEX "ingestion_runs_started_idx" ON "ingestion_runs" USING btree ("started_at");