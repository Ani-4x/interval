# Interval — Implementation Plan

> "What did I miss in the tech world?"

## Repository state at start

Empty directory. Greenfield build.

## Architecture (single deployable backend + web app, no microservices)

```
pnpm monorepo
├── packages/shared    → @interval/shared: domain types, categories, time-range math (used by API + web)
├── apps/server        → @interval/server: Express REST API + cron ingestion worker (same process)
│   ├── db/            Drizzle schema, migrations, client (Postgres via DATABASE_URL, or embedded PGlite)
│   ├── sources/       Source catalog (config) + adapters (rss, hackernews, github-search)
│   ├── ingestion/     scheduler → fetch → clean → dedupe/cluster → enrich (AI) → store
│   ├── processing/    entities (gazetteer), embeddings, clustering, classification, ranking
│   ├── ai/            Configurable LLM providers (Anthropic | OpenAI-compatible | none) + prompts
│   ├── services/      Query services (overview, stories, briefing, trending, timeline, search)
│   ├── api/           Express routers + zod validation
│   └── demo/          Clearly-labelled demo dataset + seeder
└── apps/web           → @interval/web: Next.js App Router, Tailwind v4, shadcn/ui-style primitives, Framer Motion
```

Pipeline: `News Sources → Scheduled Collection → Cleaning → Duplicate Detection (URL + title hash + pgvector similarity + entity/date matching) → AI Categorization & Summarization (cached by input hash) → PostgreSQL → REST API → Frontend`.

## Key decisions

| Decision | Choice | Why |
|---|---|---|
| Database | PostgreSQL + pgvector; **PGlite fallback** when `DATABASE_URL` is unset | Zero-setup local dev with the *same SQL* (PGlite ships pgvector); Docker Compose for real Postgres |
| Story model | `articles` (one per source item) grouped into `clusters` (one per real-world event) | Dedup + "related source count" fall out naturally |
| Embeddings | OpenAI-compatible embeddings API **or** local feature-hashing embedder (384-d) | Works with no API key; semantic quality improves when configured |
| LLM | Provider interface: Anthropic SDK (default when key present), OpenAI-compatible, or none (heuristic fallback) | "Configurable LLM API"; app fully functional without keys |
| LLM cost control | Summaries cached per cluster by input hash; per-run cap; batched prompts; briefings cached per range bucket | Avoid unnecessary calls |
| Demo data | `is_demo` flag on every row, demo-only sources, `DEMO_DATA=auto` hides demo once live data exists; UI badges + banner | Clear distinction from real news |
| Copyright | Store title + short feed excerpt (≤500 chars) + link; summaries generated from excerpts; always attribute | Never republish full articles |
| State in UI | URL query params (range/category/topic/sort) + TanStack Query with `keepPreviousData` | Shareable, no full reloads, smooth transitions |

## Build order

1. Shared types & time-range logic
2. DB schema, migrations, indexes, demo seed
3. API (overview, stories, story detail, briefing, trending, timeline, search, status)
4. Frontend: design system → header/ticker → hero → range selector → briefing → bento → trending → feed → timeline → story/search/sources pages
5. Real ingestion: RSS (TechCrunch, The Verge, Ars Technica, official blogs, GitHub release feeds, arXiv), Hacker News (Algolia API), GitHub search API
6. AI enrichment (summaries, why-it-matters, categories, entities, importance) + briefing generation
7. README, `.env.example`, Docker Compose, verification

## Phase 2 — reliability, verification and operations

| Area | Change |
|---|---|
| Briefings | Cache key = window + fingerprint of the top stories' text; regenerated after runs only when inputs change (LLM and heuristic) |
| Source health | Status recorded after storage; storage failures reported against the source; ETag kept on failure; failure streaks; bounded retries with backoff and `Retry-After` |
| Freshness of stored items | Known items refreshed (headline, excerpt, link, author, engagement, explicit date); summary fingerprint built from the actual summary inputs |
| History | `pnpm backfill` (Hacker News, GitHub search): windowed, resumable, idempotent, rate-limited; `meta.coverage` + UI note for partial history |
| Demo visibility | Story detail obeys `DEMO_DATA`; `currentDataMode()` returns `empty` for an empty database |
| Verification | vitest suite (fixture servers, fake LLM, in-memory DB), API smoke test, production-only install check, GitHub Actions (incl. PostgreSQL job) |
| Deployment | tsup server build (`node dist/index.js`), runtime `/api` proxy (`proxy.ts`), DEPLOYMENT.md (systemd, Caddy/nginx, backups, retention, alerts), DB job lease, retention policy |
| Operations | `/api/ready`, `/api/status.health`, JSON log events, graceful shutdown waiting for runs, interrupted-run recovery |
| Public site | Rate limits, `TRUST_PROXY`, server-rendered story pages with metadata and 404s, sitemap/robots tied to `SITE_URL` |
| Data quality | URL-only excerpts dropped, publisher-category filters (OpenAI case studies), Node.js pre-release posts excluded, post-quantum → security, trailing-slash URL canonicalisation |
