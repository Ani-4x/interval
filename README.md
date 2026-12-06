# Interval

**What did I miss in the tech world?** Interval collects technology news from public feeds, APIs, official blogs and release
channels. It merges duplicate coverage into single developments, ranks them, and briefs you on any time window: the past 24 hours,
7 / 14 / 30 / 90 days, or a custom range.

- **Tech Briefing**: an AI-written overview of the period's most important developments (cached per range).
- **Featured**: an editorial bento grid where card size follows rank.
- **Trending**: companies, technologies and topics rising versus the previous period, with sparklines.
- **The Feed**: ranked, filterable (category / topic) and sortable (top / latest / most covered), with pagination.
- **Timeline**: chronological, day by day, with an activity scrubber.
- **Search**: across stories, companies, technologies and sources (⌘K / `/` anywhere, plus a full results page).
- **Optional accounts**: sign in with a password or an emailed one-time link, for saved stories, followed sources ("My sources" feed
  filter), keyword alerts by email, and a daily/weekly newsletter. Everything else works without an account.
- **Live data freshness**: the nav indicator and ticker reflect the real ingestion status; `/sources` shows per-source health
  and how much history is actually stored.

## Quick start

Requirements: **Node.js 20.10+** (22 recommended) and **pnpm 10** (`corepack enable`).

```bash
pnpm install
pnpm dev            # API on http://localhost:4000, web on http://localhost:3000
```

That's it. On first start:

1. The API creates an **embedded database** (PGlite: real Postgres + pgvector compiled to WASM, no install needed).
2. It starts collecting **real news** in the background. The first run takes ~20–60 s; until it finishes, sections show
   empty states. (Optional fictional demo data is available, see [Demo data](#demo-data).)

Optional: copy `.env.example` to `.env` to configure AI, PostgreSQL, sources and scheduling.

Longer windows (30/90 days) fill up as Interval keeps running. To get history for a fresh install now, run
`pnpm backfill --days 90` (stop `pnpm dev` first when using the embedded database). See
[Historical coverage](#historical-coverage) for exactly what can be backfilled.

**Production:** build, configure, migrate, run behind HTTPS, back up and monitor as described in
[docs/DEPLOYMENT.md](docs/DEPLOYMENT.md). No server? [docs/FREE-HOSTING.md](docs/FREE-HOSTING.md) runs it on free
plans (Vercel, Render, Neon, Resend, GitHub Actions).

### Using PostgreSQL (recommended for production)

```bash
docker compose up -d db
# .env
DATABASE_URL=postgres://interval:interval@localhost:5433/interval
pnpm dev
```

Any PostgreSQL 15+ with the [`pgvector`](https://github.com/pgvector/pgvector) extension works. Migrations run automatically on startup (or `pnpm db:migrate`).

### Enabling AI summaries

Set **one** of these in `.env`:

```bash
ANTHROPIC_API_KEY=sk-ant-…          # uses claude-opus-5-5 by default (LLM_MODEL to change)
# or any OpenAI-compatible API (OpenAI, OpenRouter, Groq, Ollama, LM Studio…):
OPENAI_API_KEY=…
OPENAI_BASE_URL=https://api.openai.com/v1
LLM_MODEL=gpt-4.1-mini
```

Without a key everything still works. Summaries come from feed excerpts, categories and importance from heuristics, and the
briefing is compiled from top stories. Cards then show a factual "signal" line (coverage, engagement) instead of an invented
"why it matters".

Cost controls: summaries are cached per story by an input fingerprint (a story is only re-summarised when a more authoritative
source joins it). Requests are batched (`LLM_BATCH_SIZE`), capped per run (`LLM_MAX_STORIES_PER_RUN`), and use low effort
(`LLM_EFFORT`). Briefings are cached per range and time bucket and pre-generated after each run for 24h / 7d. With Anthropic,
the server-side refusal fallback is enabled, so a declined request is retried on a fallback model automatically.

## Architecture

```
News sources ──▶ Scheduled collection (node-cron) ──▶ Cleaning ──▶ Duplicate detection ──▶ AI enrichment ──▶ PostgreSQL ──▶ REST API ──▶ Next.js
  RSS/Atom          bounded concurrency,               HTML strip,     URL → title hash →       summaries,          + pgvector    Express      TanStack Query
  HN Algolia API    ETag/Last-Modified,                URL canon.,     pgvector similarity      why-it-matters,                   zod-validated URL-state filters
  GitHub API        per-source health                  date checks     + entity overlap         categories, entities
```

One API process (Express + the cron worker) and one web process. No queues and no microservices. The web app
forwards `/api/*` to the API at request time (`apps/web/proxy.ts`), so `API_URL` is runtime configuration.

```
apps/
  server/                Express API + ingestion worker
    src/sources/         catalog.ts (add a feed = add an entry) · adapters.ts (rss, hackernews, github-search)
    src/ingestion/       pipeline · clean · cluster (dedup + aggregates) · enrich (AI) · scheduler
    src/processing/      text utils · entity gazetteer · heuristic classification / importance
    src/ai/              LLM providers (Anthropic SDK / OpenAI-compatible) · embeddings · prompts
    src/services/        overview · stories · briefing · trending · timeline · search queries
    src/api/             REST endpoints · rate limiting
    src/lib/             logger (text/JSON) · retry/backoff · database job lease
    src/demo/            demo dataset + seeder
    drizzle/             SQL migrations
    test/                vitest suite (fixture HTTP servers, fake LLM, in-memory database)
  web/                   Next.js App Router, Tailwind v4, shadcn/ui primitives, Framer Motion
packages/shared/         Types, categories and time-range logic shared by both apps
```

### Data model

- `sources`: the catalog plus per-source health (last fetch, status, error, ETag).
- `articles`: one row per source item: title, a short excerpt (≤500 chars), link, and **publication / ingestion / event
  timestamps stored separately**, engagement, entities, and a 384-d embedding.
- `clusters`: one row per real-world development, aggregating its articles: AI or heuristic text, category, importance,
  popularity, source count, centroid embedding (HNSW index), and a generated full-text `tsvector` (GIN index).
- `briefings`: cached briefings, keyed by window and a fingerprint of their inputs. `ingestion_runs`: run history
  with per-source results.
- `job_locks`: the ingestion lease (single-flight across processes). `backfill_state`: resumable backfill progress.
- Accounts (optional): `accounts` (email, optional scrypt password hash, email-verified time, preferences),
  `login_tokens` (SHA-256 of single-use emailed-link tokens), `sessions` (SHA-256 of the session cookie),
  `saved_stories`, `user_sources` (followed source slugs), `alerts`.

### Duplicate detection

An incoming article joins an existing story if, within ±72h:
1. the same canonical URL was already collected from another source (e.g. HN linking a TechCrunch article), or
2. its normalised title hash matches, or
3. its embedding's cosine similarity to a story centroid clears the threshold. Shared specific entities (companies,
   products) add a small bonus, but they can only rescue near-misses, never merge unrelated items.

Embeddings come from any OpenAI-compatible embeddings API, or from a local feature-hashing embedder when no key is set
(precise but less recall; semantic embeddings catch paraphrased headlines).

### Keeping stories current

- Items a source has already delivered are **refreshed** when the feed corrects them: headline, excerpt, link,
  author, discussion link, engagement, and the publication time (when the feed states one). Story membership never
  changes, so story links stay stable. Affected stories' aggregates are recomputed.
- AI summaries are cached by a **fingerprint of their actual inputs**: the source name, headline, excerpt and
  date of the three most authoritative articles. A corrected headline or excerpt, or a more authoritative source
  joining, triggers a new summary. Engagement changes and extra low-ranked coverage don't.
- **Briefings** are cached by window plus a fingerprint of the top stories they are written from. After each run
  the scheduler regenerates the 24h/7d briefings, but only when those inputs changed, so unchanged data never
  costs another LLM call. Heuristic briefings follow the same rule, and the development count is always current.

### Ranking

`score = 42% importance + 20% popularity + 14% coverage + 24% recency`. Recency decays relative to the selected window, so a
90-day view still surfaces the period's biggest stories rather than only the latest. Importance comes from the LLM (1–10)
or a heuristic based on source authority, coverage, engagement and impact keywords.

## REST API

All list endpoints accept `range=24h|7d|14d|30d|90d|custom` (with `from`/`to` as `YYYY-MM-DD` for custom) and return
`meta.dataMode` (`live` / `demo` / `mixed` / `empty`).

| Endpoint | Description |
|---|---|
| `GET /api/overview` | Stats, category mix, histogram, featured stories, latest headlines |
| `GET /api/stories?category&topic&q&sources&sort&limit&offset` | Ranked feed (paginated); `sources` = comma-separated slugs |
| `GET /api/stories/:id` | Story with all source articles and related stories |
| `GET /api/briefing` | AI or compiled briefing for the range |
| `GET /api/trending` | Trending entities with change vs. previous period and sparklines |
| `GET /api/timeline` | Top stories per day |
| `GET /api/search?q` | Stories, matching companies/technologies, and sources (default range 90d; 30 req/min per IP) |
| `GET /api/status` | Freshness, last/next run, per-source health (failure streaks, retries), coverage, operational `health` |
| `GET /api/health` | Liveness (also `/api/health/live`) |
| `GET /api/ready` | Readiness: database reachable and all migrations applied, else 503 (also `/api/health/ready`) |
| `POST /api/admin/ingest` | Trigger a run, then pruning, briefings and alert emails (needs `ADMIN_TOKEN`; disabled otherwise; rate-limited) |
| `POST /api/admin/newsletters` | Send due newsletters and prune expired sessions (needs `ADMIN_TOKEN`) |

**Accounts.** There are two ways in, and one account per email address:

- **Password**: `POST /api/auth/signup {email, password, name?}` or `POST /api/auth/login {email, password}`.
  Passwords are 12–128 characters, hashed with scrypt. A password sign-up doesn't prove the address, so it starts
  unverified and we email a confirmation link.
- **Emailed link**: `POST /api/auth/request {email, name?, next?}` emails a single-use link to `/auth/verify`, whose
  page calls `POST /api/auth/verify {token}` (an explicit click, so mail scanners can't use up the token). This
  creates the account on first use, marks the address verified, and doubles as "forgot password".

Alerts and newsletters only go to verified addresses. If someone registers an address with a password and the real
owner then signs in by link, that password is removed and its sessions are signed out. A signed-in account can set
or change its password with `PUT /api/me/password`, which signs out its other sessions.

Every sign-in sets an `HttpOnly; SameSite=Lax` session cookie. State-changing account requests must send
`X-Interval-Client: 1` and, when the browser reports it, `Sec-Fetch-Site: same-origin` (CSRF guard). Account
responses are `private, no-store`.

| Endpoint | Description |
|---|---|
| `POST /api/auth/signup` · `/auth/login` | Password sign-up and sign-in (15 attempts per 15 min per IP) |
| `POST /api/auth/request` · `/auth/verify` | Emailed-link sign-in (10 req/min per IP, 1 link per 30 s per address) |
| `POST /api/auth/logout` | Sign out this session |
| `GET /api/me` · `PATCH /api/me {name, newsletter}` · `DELETE /api/me` | Current account (`{user: null}` when signed out), profile, account deletion |
| `PUT /api/me/password {password}` · `POST /api/me/verify-email` | Set or change the password; resend the email confirmation link |
| `GET /api/me/saved` · `PUT`/`DELETE /api/me/saved/:id` | Saved stories |
| `GET`/`PUT /api/me/sources {slugs}` | Followed sources |
| `GET`/`POST /api/me/alerts` · `PATCH`/`DELETE /api/me/alerts/:id` | Keyword alerts (up to 20), emailed after collection runs |
| `POST /api/unsubscribe {token}` | One-click unsubscribe from the newsletter and all alerts (link in every email) |

Email goes through SMTP (`SMTP_*`, see `.env.example`). Without `SMTP_HOST`, emails are logged to the API console.

Range responses also include `meta.coverage` (`completeFrom`, `partial`, `backfilledSources`); see below.

## Scripts

| Command | What it does |
|---|---|
| `pnpm dev` | API + web in watch mode |
| `pnpm build` / `pnpm start` | Production build (API → `apps/server/dist`, web → `.next`) / start both built apps with `node` |
| `pnpm typecheck` | Type-check all packages (including tests) |
| `pnpm test` | Unit + integration tests (no network, no API keys, in-memory database) |
| `pnpm smoke` | Start the built API, check migrations, `/api/ready`, `/api/health`, `/api/status` and graceful shutdown |
| `pnpm verify:prod` | Production-only install of the built apps in a scratch dir; start both and check them |
| `pnpm check` | typecheck → test → build → smoke (what CI runs, minus `verify:prod`) |
| `pnpm ingest` | One ingestion run, then exit (handy for host-level cron) |
| `pnpm backfill --days N [--source slug] [--restart]` | Resumable historical backfill for sources that support it |
| `pnpm db:migrate` | Apply migrations |
| `pnpm db:generate` | Generate a migration after editing `apps/server/src/db/schema.ts` |
| `pnpm db:seed` | (Re)seed demo data (requires `DEMO_DATA=auto` or `always`) |
| `pnpm db:clear-demo` | Delete all demo data |
| `pnpm db:reprocess` | Re-derive entities and heuristic fields after tuning the gazetteer/heuristics |

Production equivalents that need no dev tooling: `pnpm --filter @interval/server prod:migrate`, `prod:ingest`, `prod:backfill`.

> With the embedded database, only one process can open it at a time. Stop `pnpm dev` before running `db:*`, `ingest` or
> `backfill` scripts (you'll get a clear error otherwise), or use PostgreSQL.

## Historical coverage

What a time window can show depends on what has been collected. The UI says so instead of implying complete history.

- **Since the first run**, coverage is continuous for every source while the service runs. Each scheduled run looks
  back `INGEST_LOOKBACK_DAYS` (3) days, so short outages are filled in.
- **Before the first run**, RSS/Atom sources (TechCrunch, The Verge, Ars Technica, BleepingComputer, official blogs,
  release feeds, arXiv) only expose their most recent entries. Older days hold whatever the feeds still listed;
  **they cannot be backfilled**.
- **Hacker News and GitHub rising repositories** support history: `pnpm backfill --days 90` fills up to
  `INGEST_MAX_AGE_DAYS` (90). It is resumable, idempotent and rate-limit aware.
- Range responses carry `meta.coverage`. When a window starts before continuous collection began, the dashboard
  shows a "Partial history" note naming any backfilled sources. `/sources` shows the collection start date and
  backfilled ranges.

## Testing and CI

`pnpm test` runs vitest in each package. The server suite uses an in-memory database per file, local HTTP fixture
servers for feeds and APIs, and a fake LLM, so it makes no external calls and needs no API keys. It covers:
- migrations on a clean database
- feed cleaning
- URL, title and semantic clustering boundaries
- per-source health (304, empty, retried, failed fetch, storage failure)
- refresh of corrected items
- re-summarisation when an authoritative source joins
- briefing invalidation
- demo visibility (`never`/`auto`/`always`)
- backfill and resume
- retention
- a fixture-to-REST-API integration test (rate limiting and admin auth included)

Set `TEST_DATABASE_URL` to run it against a disposable PostgreSQL + pgvector database instead.

`.github/workflows/ci.yml` runs typecheck, tests, build, the API smoke test and `verify:prod`, plus the server suite
and smoke test against a `pgvector/pgvector:pg17` service.

## Demo data

Demo data is **off by default** (`DEMO_DATA=never`): no demo sources or stories are created, and any left over from an
earlier seed are deleted when the API starts.

For local UI work without network access you can opt in: set `DEMO_DATA=auto` (shown only until real news exists) or
`always` (shown alongside real news), then run `pnpm db:seed` or set `SEED_DEMO_ON_EMPTY=true`. Demo stories are about
**fictional companies** (Helix AI, Stratus Cloud, …), are stored with `is_demo = true`, come from sources named
"Demo Wire", "Sample Daily" etc., link to `example.com`, and are badged **Demo** everywhere, with a site-wide banner.

## Adding a source

Append to `apps/server/src/sources/catalog.ts`:

```ts
{ slug: "my-blog", name: "My Blog", kind: "rss", url: "https://example.com/feed.xml",
  homepage: "https://example.com", defaultCategory: "software", weight: 0.8,
  config: { maxItems: 20, exclude: "sponsored", excludeCategories: ["Webinar"] } },
```

`exclude`/`include` match titles; `excludeCategories` matches the publisher's own RSS `<category>` tags (used to drop
OpenAI's customer case studies and courses). When a source's config changes, its next fetch is a full one, and items
stored earlier that the filter now rejects are removed.

For a new kind of source (e.g. another API), add an adapter to `adapters.ts` that returns `RawItem[]`. Cleaning,
deduplication, enrichment and storage are shared.

## Responsible collection

- Only public RSS/Atom feeds and documented public APIs, fetched on a schedule (never per page view), with bounded
  concurrency, timeouts, conditional requests (ETag / Last-Modified) and an identifying User-Agent (`HTTP_USER_AGENT`).
- Transient failures (timeouts, network errors, HTTP 408/429/5xx) are retried at most `INGEST_RETRIES` times with
  exponential backoff, honouring `Retry-After` up to `INGEST_RETRY_MAX_WAIT_MS`. Permanent errors (404, 403…) are
  not retried.
- Interval stores headlines, short feed excerpts and links. It never stores or republishes full articles. Every story
  attributes and links to its publisher, and AI summaries are labelled as such.
- Disable any source with `DISABLED_SOURCES=slug1,slug2`.

## Accessibility & performance

Semantic landmarks, a skip link, keyboard-operable controls (the range selector is an arrow-key radio group), visible focus
rings, `aria-live` updates, and support for reduced motion. Data loads in parallel per section with skeletons, keeps
previous results visible while new ranges load, and paginates the feed. API responses are cache-friendly
(`Cache-Control`) and backed by indexes on timestamps, categories, entities (GIN), full text (GIN) and vectors (HNSW).
