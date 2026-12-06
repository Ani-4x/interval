import path from "node:path";
import { fileURLToPath } from "node:url";
import { config as loadDotenv } from "dotenv";
import { z } from "zod";

import fs from "node:fs";

const here = path.dirname(fileURLToPath(import.meta.url));
/**
 * The server package root (holds `drizzle/` migrations). Found by walking up so it resolves the same
 * from `src/config` (dev, tsx) and from the bundled `dist/` (production build).
 */
function findServerRoot(start: string): string {
  let dir = start;
  for (let i = 0; i < 6; i++) {
    if (fs.existsSync(path.join(dir, "drizzle", "meta", "_journal.json"))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return path.resolve(start, "../..");
}
export const SERVER_ROOT = findServerRoot(here);
// Also load the monorepo-root .env so a single file can configure everything.
loadDotenv({ path: path.resolve(SERVER_ROOT, ".env"), quiet: true });
loadDotenv({ path: path.resolve(SERVER_ROOT, "../../.env"), quiet: true });

const bool = (fallback: boolean) =>
  z
    .string()
    .optional()
    .transform((v) => (v === undefined || v === "" ? fallback : ["1", "true", "yes", "on"].includes(v.toLowerCase())));

const optionalString = z
  .string()
  .optional()
  .transform((v) => (v && v.trim() !== "" ? v.trim() : undefined));

const schema = z.object({
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  PORT: z.coerce.number().int().min(0).default(4000),
  /** Interface to bind. Use 127.0.0.1 when a reverse proxy on the same host fronts the API. */
  HOST: z.string().default("0.0.0.0"),
  /**
   * Express `trust proxy` setting, used for client IPs (rate limiting, logs). `loopback` trusts proxies on
   * the same host only (Next.js rewrites, a local Caddy/nginx). A hop count (e.g. `2`) or comma-separated
   * IPs/CIDRs are also accepted; `false` disables X-Forwarded-For handling.
   */
  TRUST_PROXY: z.string().default("loopback"),
  /**
   * Shared secret with the web app's /api proxy. When set, a request carrying it in `x-interval-proxy-secret`
   * is rate-limited by the visitor IP the proxy forwards in `x-interval-client-ip`, whatever proxies sit in
   * between (e.g. Vercel → Render). Use a long random value and set the same value on the web app.
   */
  PROXY_SECRET: optionalString,
  LOG_FORMAT: z.enum(["text", "json"]).default("text"),
  SHUTDOWN_TIMEOUT_MS: z.coerce.number().int().min(0).default(25_000),
  RATE_LIMIT_API_PER_MIN: z.coerce.number().int().min(0).default(300),
  RATE_LIMIT_SEARCH_PER_MIN: z.coerce.number().int().min(0).default(30),
  RATE_LIMIT_ADMIN_PER_MIN: z.coerce.number().int().min(0).default(5),
  CORS_ORIGIN: z.string().default("http://localhost:3000"),

  DATABASE_URL: optionalString,
  /** Embedded-database snapshot file, or `memory` for a throwaway in-memory database (tests, smoke checks). */
  PGLITE_SNAPSHOT: z.string().default(".data/pglite.tar.gz"),

  DEMO_DATA: z.enum(["auto", "always", "never"]).default("never"),
  SEED_DEMO_ON_EMPTY: bool(false),

  INGEST_ENABLED: bool(true),
  INGEST_CRON: z.string().default("*/30 * * * *"),
  INGEST_INTERVAL_MINUTES: z.coerce.number().int().positive().default(30),
  INGEST_ON_START: bool(true),
  INGEST_CONCURRENCY: z.coerce.number().int().min(1).max(16).default(4),
  INGEST_MAX_AGE_DAYS: z.coerce.number().int().min(1).max(365).default(90),
  /** Lookback for scheduled runs (days). Longer history comes from `pnpm backfill`. */
  INGEST_LOOKBACK_DAYS: z.coerce.number().int().min(1).max(30).default(3),
  /** Extra attempts for transient fetch failures (timeouts, network errors, HTTP 408/429/5xx). */
  INGEST_RETRIES: z.coerce.number().int().min(0).max(5).default(2),
  INGEST_RETRY_BASE_MS: z.coerce.number().int().min(0).default(1_000),
  /** Longest single wait between attempts; a longer Retry-After gives up instead of stalling the run. */
  INGEST_RETRY_MAX_WAIT_MS: z.coerce.number().int().min(0).default(30_000),
  /** Consecutive failed runs after which a source is reported as failing. */
  SOURCE_FAILURE_ALERT_THRESHOLD: z.coerce.number().int().min(1).default(3),
  /**
   * Days of stories to keep (by last publication). Must exceed the longest UI window (90 days); 0 disables
   * pruning. Older stories, their articles and cached data are deleted, and their links return 404.
   */
  RETENTION_DAYS: z.coerce
    .number()
    .int()
    .min(0)
    .default(180)
    .refine((v) => v === 0 || v >= 91, "RETENTION_DAYS must be 0 (keep forever) or at least 91"),
  RUN_HISTORY_DAYS: z.coerce.number().int().min(1).default(30),
  DISABLED_SOURCES: z
    .string()
    .optional()
    .transform((v) => new Set((v ?? "").split(",").map((s) => s.trim()).filter(Boolean))),
  HTTP_USER_AGENT: z.string().default("IntervalNewsBot/0.1 (+https://github.com/interval-news; RSS reader)"),
  GITHUB_TOKEN: optionalString,

  ADMIN_TOKEN: optionalString,

  // ── Optional accounts (magic-link sign-in, alerts, newsletter) ──
  /** Public URL of the web app; used for links in emails (sign-in, story, unsubscribe). */
  APP_URL: z.string().url().default("http://localhost:3000"),
  SESSION_DAYS: z.coerce.number().int().min(1).max(365).default(30),
  LOGIN_TOKEN_MINUTES: z.coerce.number().int().min(1).max(120).default(15),
  RATE_LIMIT_AUTH_PER_MIN: z.coerce.number().int().min(0).default(10),
  /** SMTP delivery. Without SMTP_HOST, emails are written to the API log instead of being sent. */
  SMTP_HOST: optionalString,
  SMTP_PORT: z.coerce.number().int().min(1).default(587),
  /** true = TLS from the start (port 465); false = STARTTLS when offered. */
  SMTP_SECURE: bool(false),
  SMTP_USER: optionalString,
  SMTP_PASS: optionalString,
  MAIL_FROM: z.string().default("Interval <no-reply@interval.local>"),
  /** Hourly check that sends due daily/weekly newsletters. */
  NEWSLETTER_ENABLED: bool(true),
  NEWSLETTER_CRON: z.string().default("5 * * * *"),
  /** Alert emails after ingestion runs. */
  ALERTS_ENABLED: bool(true),

  LLM_PROVIDER: z.enum(["auto", "anthropic", "openai", "none"]).default("auto"),
  LLM_MODEL: optionalString,
  LLM_EFFORT: z.enum(["low", "medium", "high"]).default("low"),
  LLM_MAX_STORIES_PER_RUN: z.coerce.number().int().min(0).default(60),
  LLM_BATCH_SIZE: z.coerce.number().int().min(1).max(20).default(8),
  ANTHROPIC_API_KEY: optionalString,
  OPENAI_API_KEY: optionalString,
  OPENAI_BASE_URL: z.string().default("https://api.openai.com/v1"),

  EMBEDDING_PROVIDER: z.enum(["auto", "openai", "hash"]).default("auto"),
  EMBEDDING_MODEL: z.string().default("text-embedding-3-small"),

  CLUSTER_SIMILARITY_THRESHOLD: z.coerce.number().min(0).max(1).optional(),
  CLUSTER_WINDOW_HOURS: z.coerce.number().int().min(1).default(72),
});

// Treat empty values (e.g. `FOO=` copied from .env.example) as unset so defaults apply.
const rawEnv = Object.fromEntries(Object.entries(process.env).filter(([, v]) => v !== undefined && v.trim() !== ""));
const parsed = schema.safeParse(rawEnv);
if (!parsed.success) {
  console.error("Invalid environment configuration:\n", z.prettifyError(parsed.error));
  process.exit(1);
}

export const env = parsed.data;
export type Env = typeof env;

/** Must match the vector column dimension in the schema/migrations. */
export const EMBEDDING_DIMENSIONS = 384;
