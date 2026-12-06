import { timingSafeEqual } from "node:crypto";
import { Router, type NextFunction, type Request, type Response } from "express";
import { z } from "zod";
import { desc, sql } from "drizzle-orm";
import {
  CATEGORY_IDS,
  InvalidRangeError,
  RANGE_KEYS,
  resolveRange,
  type BriefingResponse,
  type Freshness,
  type OverviewResponse,
  type ResolvedRange,
  type ResponseMeta,
  type SearchResponse,
  type StatusResponse,
  type StoriesResponse,
  type StoryResponse,
  type TimelineResponse,
  type TrendingResponse,
} from "@interval/shared";
import { env } from "../config/env";
import { getEmbeddingProvider } from "../ai/embeddings";
import { aiHealth, getLLM } from "../ai/llm";
import { checkDatabaseReady, getDb, queryRows } from "../db/client";
import { ingestionRuns, sources } from "../db/schema";
import { backfillCapable } from "../ingestion/backfill";
import { isIngesting } from "../ingestion/pipeline";
import { nextRunAt, runAndWarm, runNewsletterJobs } from "../ingestion/scheduler";
import { getBriefing } from "../services/briefing";
import { coverageFor, getCoverage } from "../services/coverage";
import { currentDataMode, dataModeOf, hasLiveData } from "../services/data-mode";
import { getOverview, getStory, getTimeline, getTrending, listStories, search } from "../services/news";
import { rateLimit } from "./rate-limit";

export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

const rangeSchema = z.object({
  range: z.enum(RANGE_KEYS).default("7d"),
  from: z.string().max(40).optional(),
  to: z.string().max(40).optional(),
});

export function parse<T extends z.ZodType>(schema: T, input: unknown): z.infer<T> {
  const r = schema.safeParse(input);
  if (!r.success) throw new HttpError(400, "invalid_request", z.prettifyError(r.error));
  return r.data;
}

function rangeFrom(query: unknown): ResolvedRange {
  const q = parse(rangeSchema, query);
  try {
    return resolveRange(q);
  } catch (err) {
    if (err instanceof InvalidRangeError) throw new HttpError(400, "invalid_range", err.message);
    throw err;
  }
}

async function meta(range: ResolvedRange | null, dataMode: ResponseMeta["dataMode"]): Promise<ResponseMeta> {
  return {
    dataMode,
    generatedAt: new Date().toISOString(),
    ...(range
      ? {
          range: { key: range.key, start: range.start.toISOString(), end: range.end.toISOString() },
          // Tells the UI when the window reaches back before continuous collection (incomplete history).
          coverage: await coverageFor(range),
        }
      : {}),
  };
}

function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** Admin endpoints are disabled (404) unless ADMIN_TOKEN is set, and need `Authorization: Bearer <token>`. */
function requireAdmin(req: Request): void {
  if (!env.ADMIN_TOKEN) throw new HttpError(404, "not_found", "Not found");
  if (!safeEqual(req.get("authorization") ?? "", `Bearer ${env.ADMIN_TOKEN}`)) throw new HttpError(401, "unauthorized", "Invalid admin token");
}

export const handler =
  (fn: (req: Request, res: Response) => Promise<unknown>) => (req: Request, res: Response, next: NextFunction) =>
    fn(req, res).catch(next);

function cache(res: Response, seconds: number) {
  res.setHeader("Cache-Control", `public, max-age=${seconds}, stale-while-revalidate=${seconds * 4}`);
}

type RunRow = typeof ingestionRuns.$inferSelect;
type SourceRowT = typeof sources.$inferSelect;

/** Operational health derived from run history, source failure streaks and AI provider calls. */
function opsHealth(runs: RunRow[], lastSuccess: RunRow | null, srcs: SourceRowT[]): StatusResponse["health"] {
  const now = Date.now();
  const last = runs[0] ?? null;
  const successAt = lastSuccess ? (lastSuccess.finishedAt ?? lastSuccess.startedAt).getTime() : null;
  const minutesSinceSuccess = successAt === null ? null : Math.round((now - successAt) / 60_000);
  const stuck = last?.status === "running" && now - last.startedAt.getTime() > Math.max(30, env.INGEST_INTERVAL_MINUTES * 2) * 60_000;
  const recent = runs.slice(0, 3);
  let ingestion: StatusResponse["health"]["ingestion"];
  if (!env.INGEST_ENABLED) ingestion = "idle";
  else if (recent.length >= 2 && recent.every((r) => r.status === "failed")) ingestion = "failing";
  else if (stuck || (minutesSinceSuccess !== null && minutesSinceSuccess > env.INGEST_INTERVAL_MINUTES * 3) || (!lastSuccess && runs.length > 0 && now - runs[runs.length - 1]!.startedAt.getTime() > env.INGEST_INTERVAL_MINUTES * 3 * 60_000))
    ingestion = "stalled";
  else ingestion = "ok";
  const ai = aiHealth();
  const durationMs = last?.finishedAt ? last.finishedAt.getTime() - last.startedAt.getTime() : null;
  return {
    ingestion,
    lastRunStatus: last?.status ?? null,
    lastRunDurationMs: durationMs,
    minutesSinceSuccess,
    failingSources: srcs.filter((s) => s.enabled && s.consecutiveFailures >= env.SOURCE_FAILURE_ALERT_THRESHOLD).map((s) => s.slug),
    ai: { calls: ai.calls, failures: ai.failures, consecutiveFailures: ai.consecutiveFailures, lastError: ai.lastError, lastFailureAt: ai.lastFailureAt },
  };
}

export function apiRouter(): Router {
  const r = Router();

  // Liveness: the process is up and serving. Cheap; no dependencies.
  r.get(["/health", "/health/live"], (_req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.json({ ok: true });
  });

  // Readiness: the database answers and all shipped migrations are applied. 503 otherwise.
  r.get(["/ready", "/health/ready"], async (_req, res) => {
    const db = await checkDatabaseReady();
    res.setHeader("Cache-Control", "no-store");
    if (!db.ok) {
      res.status(503).json({ ok: false, checks: { database: db.reason } });
      return;
    }
    res.json({ ok: true, checks: { database: "ok", migrations: db.applied } });
  });

  r.use(rateLimit({ name: "api", limit: env.RATE_LIMIT_API_PER_MIN }));

  r.get(
    "/overview",
    handler(async (req, res) => {
      const range = rangeFrom(req.query);
      const data = await getOverview(range);
      cache(res, 30);
      const body: OverviewResponse = { meta: await meta(range, dataModeOf([...data.featured, ...data.latest])), ...data };
      res.json(body);
    }),
  );

  const storiesQuery = rangeSchema.extend({
    category: z.enum(CATEGORY_IDS).optional(),
    topic: z.string().trim().min(1).max(80).optional(),
    q: z.string().trim().min(1).max(120).optional(),
    /** Comma-separated source slugs ("My sources" feed filter). */
    sources: z
      .string()
      .max(4000)
      .optional()
      .transform((v) => (v === undefined ? undefined : [...new Set(v.split(",").map((x) => x.trim()).filter(Boolean))].slice(0, 200))),
    sort: z.enum(["top", "latest", "coverage"]).default("top"),
    limit: z.coerce.number().int().min(1).max(50).default(20),
    offset: z.coerce.number().int().min(0).max(5000).default(0),
  });

  r.get(
    "/stories",
    handler(async (req, res) => {
      const range = rangeFrom(req.query);
      const q = parse(storiesQuery, req.query);
      const { items, total } = await listStories({ window: range, ...q });
      const nextOffset = q.offset + items.length < total ? q.offset + items.length : null;
      cache(res, 30);
      const body: StoriesResponse = { meta: await meta(range, dataModeOf(items)), items, total, nextOffset };
      res.json(body);
    }),
  );

  r.get(
    "/stories/:id",
    handler(async (req, res) => {
      const id = parse(z.uuid(), req.params.id);
      const story = await getStory(id);
      if (!story) throw new HttpError(404, "not_found", "Story not found");
      cache(res, 60);
      const body: StoryResponse = { meta: await meta(null, story.isDemo ? "demo" : "live"), story };
      res.json(body);
    }),
  );

  r.get(
    "/briefing",
    handler(async (req, res) => {
      const range = rangeFrom(req.query);
      const briefing = await getBriefing(range.key, range);
      cache(res, 120);
      const body: BriefingResponse = { meta: await meta(range, briefing ? await currentDataMode() : "empty"), briefing };
      res.json(body);
    }),
  );

  r.get(
    "/trending",
    handler(async (req, res) => {
      const range = rangeFrom(req.query);
      const topics = await getTrending(range);
      cache(res, 60);
      const body: TrendingResponse = { meta: await meta(range, topics.length ? await currentDataMode() : "empty"), topics };
      res.json(body);
    }),
  );

  r.get(
    "/timeline",
    handler(async (req, res) => {
      const range = rangeFrom(req.query);
      const days = await getTimeline(range);
      cache(res, 60);
      const body: TimelineResponse = { meta: await meta(range, dataModeOf(days.flatMap((d) => d.stories))), days };
      res.json(body);
    }),
  );

  r.get(
    "/search",
    rateLimit({ name: "search", limit: env.RATE_LIMIT_SEARCH_PER_MIN }),
    handler(async (req, res) => {
      const q = parse(z.object({ q: z.string().trim().min(1).max(120) }), req.query).q;
      const range = rangeFrom({ range: "90d", ...req.query });
      const result = await search(q, range);
      cache(res, 30);
      const body: SearchResponse = { meta: await meta(range, dataModeOf(result.stories)), ...result };
      res.json(body);
    }),
  );

  r.get(
    "/status",
    handler(async (_req, res) => {
      const db = await getDb();
      const [srcs, lastRuns, totals] = await Promise.all([
        db.select().from(sources).orderBy(sources.isDemo, sources.name),
        db.select().from(ingestionRuns).orderBy(desc(ingestionRuns.startedAt)).limit(20),
        queryRows<{ stories: number; articles: number; live: number; demo: number }>(
          db,
          sql`select (select count(*)::int from clusters) as stories, (select count(*)::int from articles) as articles,
                     (select count(*)::int from clusters where is_demo = false) as live,
                     (select count(*)::int from clusters where is_demo = true) as demo`,
        ),
      ]);
      const lastRun = lastRuns[0] ?? null;
      const lastSuccess = lastRuns.find((r) => r.status === "success" || r.status === "partial") ?? null;
      const live = await hasLiveData();
      const showsDemo = env.DEMO_DATA === "always" || (env.DEMO_DATA === "auto" && !live);
      let freshness: Freshness;
      if (!live && showsDemo) freshness = "demo";
      else if (!lastSuccess) freshness = "offline";
      else {
        const ageMin = (Date.now() - (lastSuccess.finishedAt ?? lastSuccess.startedAt).getTime()) / 60_000;
        freshness = ageMin <= env.INGEST_INTERVAL_MINUTES * 2.5 ? "live" : env.INGEST_ENABLED ? "stale" : "offline";
      }
      const llm = getLLM();
      const t = totals[0] ?? { stories: 0, articles: 0, live: 0, demo: 0 };
      const health = opsHealth(lastRuns, lastSuccess, srcs);
      const body: StatusResponse = {
        meta: await meta(null, await currentDataMode()),
        freshness,
        lastRunAt: lastRun?.startedAt.toISOString() ?? null,
        lastSuccessAt: (lastSuccess?.finishedAt ?? lastSuccess?.startedAt)?.toISOString() ?? null,
        nextRunAt: nextRunAt()?.toISOString() ?? null,
        running: isIngesting(),
        intervalMinutes: env.INGEST_INTERVAL_MINUTES,
        totals: { stories: t.stories, articles: t.articles, liveStories: t.live, demoStories: t.demo },
        ai: { provider: llm?.name ?? "none", model: llm?.model ?? null, embeddings: getEmbeddingProvider().name },
        sources: srcs
          .filter((s) => s.enabled || s.isDemo || s.lastFetchedAt)
          .map((s) => ({
            slug: s.slug,
            name: s.name,
            kind: s.kind,
            homepage: s.homepage,
            enabled: s.enabled,
            status: (["ok", "error", "pending", "not_modified"].includes(s.lastStatus) ? s.lastStatus : "pending") as StatusResponse["sources"][number]["status"],
            lastFetchedAt: s.lastFetchedAt?.toISOString() ?? null,
            lastSuccessAt: s.lastSuccessAt?.toISOString() ?? null,
            lastItemCount: s.lastItemCount,
            error: s.lastError,
            isDemo: s.isDemo,
            consecutiveFailures: s.consecutiveFailures,
            lastAttempts: s.lastAttempts,
            supportsBackfill: backfillCapable(s),
          })),
        coverage: await getCoverage(),
        health,
      };
      res.setHeader("Cache-Control", "no-store");
      res.json(body);
    }),
  );

  // Manual ingestion trigger (protected). Disabled entirely unless ADMIN_TOKEN is configured.
  r.post(
    "/admin/ingest",
    rateLimit({ name: "admin", limit: env.RATE_LIMIT_ADMIN_PER_MIN }),
    handler(async (req, res) => {
      requireAdmin(req);
      const alreadyRunning = isIngesting();
      // The full post-run work too (pruning, briefings, alert emails), so an external scheduler can replace cron.
      void runAndWarm("manual");
      res.status(202).json({ started: !alreadyRunning, running: true });
    }),
  );

  // Sends due newsletters and prunes expired sessions; for hosts where the API sleeps between requests.
  r.post(
    "/admin/newsletters",
    rateLimit({ name: "admin", limit: env.RATE_LIMIT_ADMIN_PER_MIN }),
    handler(async (req, res) => {
      requireAdmin(req);
      res.json({ sent: await runNewsletterJobs() });
    }),
  );

  return r;
}

