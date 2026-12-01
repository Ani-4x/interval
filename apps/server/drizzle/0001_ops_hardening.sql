CREATE TABLE "backfill_state" (
	"source_slug" text PRIMARY KEY NOT NULL,
	"oldest_at" timestamp with time zone NOT NULL,
	"newest_at" timestamp with time zone NOT NULL,
	"target_at" timestamp with time zone NOT NULL,
	"items" integer DEFAULT 0 NOT NULL,
	"status" text DEFAULT 'running' NOT NULL,
	"error" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "job_locks" (
	"name" text PRIMARY KEY NOT NULL,
	"holder" text NOT NULL,
	"acquired_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "briefings" ADD COLUMN "scope" text;--> statement-breakpoint
ALTER TABLE "briefings" ADD COLUMN "input_hash" text;--> statement-breakpoint
ALTER TABLE "sources" ADD COLUMN "consecutive_failures" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "sources" ADD COLUMN "last_attempts" integer;--> statement-breakpoint
ALTER TABLE "sources" ADD COLUMN "last_duration_ms" integer;--> statement-breakpoint
CREATE INDEX "briefings_scope_idx" ON "briefings" USING btree ("scope","created_at");--> statement-breakpoint
-- Cached briefings are derived data; drop entries written by the old time-bucket cache.
DELETE FROM "briefings";
