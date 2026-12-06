# Deploying and operating Interval

Interval is two Node.js processes and a database:

```
            HTTPS                     127.0.0.1:3000                 127.0.0.1:4000
Browser ──▶ reverse proxy (Caddy/nginx) ──▶ web (Next.js) ──/api/*──▶ API (Express + scheduler) ──▶ PostgreSQL + pgvector
```

- **web** (`apps/web`): pages, plus a same-origin proxy for `/api/*` (`apps/web/proxy.ts`) to the API.
- **API** (`apps/server`): REST API, and the ingestion scheduler (cron) in the same process.
- **PostgreSQL 15+ with pgvector** for production. Embedded PGlite is for local development and single-process
  demos only (see [Backups](#backups)).

Only the reverse proxy is exposed publicly. The API binds to `127.0.0.1` and is reached through the web app.

No server of your own? [FREE-HOSTING.md](FREE-HOSTING.md) runs the same code on free hosted plans.

## 1. Build

Requirements: Node.js 20.10+ (22 recommended), pnpm 10 (`corepack enable`).

```bash
pnpm install --frozen-lockfile
SITE_URL=https://interval.example.com pnpm build   # server → apps/server/dist, web → apps/web/.next
pnpm install --prod --frozen-lockfile              # optional: drop devDependencies (tsx, TypeScript, …)
```

- The API build (`apps/server/dist`) is plain JavaScript run with `node`. The shared package is bundled in.
  Migrations ship as SQL in `apps/server/drizzle/`. No `tsx` or TypeScript is needed at runtime.
- `SITE_URL` (and `ALLOW_INDEXING`) must be set **at build time**: static pages embed canonical URLs and the
  robots policy. `API_URL` is read **at runtime**, so one web build works in any environment.
- `pnpm verify:prod` repeats this on a scratch copy: production-only install, start both apps, check pages,
  the `/api` proxy, story metadata and 404s. CI runs it on every push.

## 2. Configure

Copy `.env.example` to `.env` (the API and web read the repo-root `.env`; real environment variables win).
Minimum for production:

```bash
NODE_ENV=production
DATABASE_URL=postgres://interval:…@db-host:5432/interval
HOST=127.0.0.1                      # API only reachable locally
TRUST_PROXY=loopback                # client IPs via the local web proxy / reverse proxy
API_URL=http://127.0.0.1:4000       # how the web server reaches the API
SITE_URL=https://interval.example.com
HTTP_USER_AGENT=IntervalNewsBot/0.1 (+https://interval.example.com/sources; RSS reader)
LOG_FORMAT=json
# optional: ANTHROPIC_API_KEY or OPENAI_API_KEY, GITHUB_TOKEN, ADMIN_TOKEN
```

Secrets (`DATABASE_URL`, AI keys, `GITHUB_TOKEN`, `ADMIN_TOKEN`) are only read by the API process. None are
`NEXT_PUBLIC_*`, so none reach the browser. Keep `.env` readable only by the service user (`chmod 600`).

## 3. Database and migration order

Create a database with the extension available (`CREATE EXTENSION vector` needs a role that may create it; the
first migration runs `CREATE EXTENSION IF NOT EXISTS vector`). `docker compose up -d db` starts a local
`pgvector/pgvector:pg17` on port 5433 for development.

For each release:

1. **Back up** the database (see below).
2. **Migrate**: `pnpm --filter @interval/server prod:migrate`. Migrations are ordered, recorded in
   `drizzle.__drizzle_migrations`, and idempotent. The API also applies pending migrations on startup, but
   running them explicitly first keeps a failing migration from crash-looping the service.
3. **Start/restart the API**, and wait until `GET /api/ready` returns 200. It returns 503 until the database
   answers and every shipped migration is applied.
4. **Start/restart the web app.**

## 4. Processes and restarts (systemd)

```ini
# /etc/systemd/system/interval-api.service
[Unit]
Description=Interval API + ingestion scheduler
After=network-online.target postgresql.service

[Service]
User=interval
WorkingDirectory=/srv/interval/apps/server
EnvironmentFile=/srv/interval/.env
ExecStartPre=/usr/bin/node dist/scripts/migrate.js
ExecStart=/usr/bin/node dist/index.js
Restart=always
RestartSec=5
KillSignal=SIGTERM
# Must exceed SHUTDOWN_TIMEOUT_MS (default 25 s) so an in-flight ingestion run can finish.
TimeoutStopSec=40

[Install]
WantedBy=multi-user.target
```

```ini
# /etc/systemd/system/interval-web.service
[Unit]
Description=Interval web
After=interval-api.service

[Service]
User=interval
WorkingDirectory=/srv/interval/apps/web
EnvironmentFile=/srv/interval/.env
ExecStart=/srv/interval/apps/web/node_modules/.bin/next start --hostname 127.0.0.1 --port 3000
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
```

`systemctl enable --now interval-api interval-web`.

Graceful shutdown (SIGTERM/SIGINT) stops the scheduler and HTTP server, and waits up to `SHUTDOWN_TIMEOUT_MS`
for an active ingestion run. It then closes the database; with PGlite it writes a final snapshot. A run that
didn't finish is marked `failed (interrupted)` at the next start. Its stored items are kept, and the next run
fetches anything missing.

## 5. HTTPS and reverse proxy

Caddy obtains and renews certificates automatically:

```caddy
interval.example.com {
	encode zstd gzip
	reverse_proxy 127.0.0.1:3000
}
```

By default Caddy ignores `X-Forwarded-For` sent by clients and sets it to the real client address. Next.js
passes it to the API, and the API trusts it only from loopback (`TRUST_PROXY=loopback`). Per-IP rate limits
therefore apply to real visitors, and clients cannot spoof their IP.

nginx equivalent: overwrite the header rather than appending to it:

```nginx
location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $remote_addr;   # not $proxy_add_x_forwarded_for
    proxy_set_header X-Forwarded-Proto $scheme;
}
```

If the proxy runs on another host, set `TRUST_PROXY` to its address/CIDR (e.g. `10.0.0.5` or
`10.0.0.0/8, loopback`). Never use `true` unless every path to the API goes through a proxy that overwrites
the header.

## 6. One scheduler, more replicas

The architecture is one API process that also runs ingestion. If you run several API processes (for request
load or zero-downtime restarts):

- set `INGEST_ENABLED=true` on **exactly one** of them and `false` on the rest;
- as a safety net, ingestion and backfill take a **database lease** (`job_locks` table). A second process
  that tries to ingest at the same time logs `ingestion.skipped` and does nothing. Leases expire after 10
  minutes if their holder dies. On the same host, a restart releases a dead process's lease immediately;
- rate limits are kept in memory per process, so with N replicas a client gets up to N× the per-minute budget;
- PGlite cannot be shared between processes (a lock file enforces this); use PostgreSQL.

## Backups

**PostgreSQL** (production): take a nightly logical backup and keep several generations off-host.

```bash
pg_dump --format=custom --no-owner "$DATABASE_URL" > interval-$(date +%F).dump        # backup
createdb interval_restore && psql interval_restore -c 'CREATE EXTENSION vector'
pg_restore --no-owner --dbname=interval_restore interval-2026-12-01.dump                # restore
```

Then point `DATABASE_URL` at the restored database and start the API; migrations newer than the backup are
applied on startup. Managed PostgreSQL point-in-time recovery works too.

**PGlite** (local/demo): the whole database is one gzip snapshot, `apps/server/.data/pglite.tar.gz` (`PGLITE_SNAPSHOT`).

- It is written every 5 minutes, after every ingestion run, and on shutdown, always by an atomic
  write-then-rename. Copying the file at any time is safe, but it can be up to 5 minutes behind memory. For an
  exact copy, stop the API first (shutdown writes a final snapshot).
- Restore: stop the API, replace the file, start the API.
- Unlike PostgreSQL, there is no write-ahead log or point-in-time recovery. A hard kill (`kill -9`, power loss)
  loses changes since the last snapshot. A corrupt snapshot is moved aside (`*.corrupt-<time>`) and the API starts empty.
- There is no PGlite → PostgreSQL migration path. Start PostgreSQL empty and run `pnpm backfill` (below).

Everything in the database can be re-collected except history that sources no longer expose. Back it up for
that history, and for AI summaries, which cost money to regenerate.

## Retention

Pruning runs at most every 6 hours, after a scheduled ingestion run (and after `pnpm ingest`):

| Data | Kept | Setting |
|---|---|---|
| Stories + their articles | until their **latest** article is older than 180 days | `RETENTION_DAYS` (0 = forever; otherwise ≥ 91, so every 90-day view stays complete) |
| Ingestion run history | 30 days, and always the latest 50 runs | `RUN_HISTORY_DAYS` |
| Cached briefings | superseded when inputs change; deleted after 7 days | — |
| Backfill progress | kept (tiny) | — |

A deleted story's link (`/story/<id>`) returns 404. The sitemap only lists stories from the last 90 days.
Demo rows are not pruned; they are controlled by `DEMO_DATA`.

## Historical data: what exists

- **From the first run on**, every scheduled run asks each source for the last `INGEST_LOOKBACK_DAYS` (3),
  so coverage is continuous as long as the service keeps running. Gaps longer than 3 days (for example, the
  service was down for a week) are not refilled for RSS sources.
- **Before the first run**, RSS/Atom feeds only expose their most recent entries. That might be the last 10
  posts or the last year, depending on the publisher. These sources **cannot be backfilled**; older days hold
  only what feeds still listed on the first run.
- **Hacker News** (Algolia API) and **GitHub rising repositories** (search API) support history:

  ```bash
  pnpm backfill --days 90                       # all sources that support it
  pnpm backfill --days 30 --source hacker-news  # one source
  pnpm --filter @interval/server prod:backfill -- --days 90   # from a production build
  ```

  Backfill walks backwards one day (Hacker News) or one week (GitHub) at a time. It pauses between requests
  (0.4 s for HN; 7 s for GitHub, or 2.5 s with `GITHUB_TOKEN`) and retries rate limits, honouring
  `Retry-After`. Progress is saved after every window, so it is **resumable**: re-running continues where it
  stopped, and `--restart` walks again. It is **idempotent**: items are de-duplicated like normal ingestion.
  It holds the ingestion lease, so it never overlaps a scheduled run. With PGlite, stop the API first; with
  PostgreSQL it can run alongside. A 90-day backfill takes about a minute for HN and 1–2 minutes for GitHub.
  GitHub star counts are today's, not historical.
- The API reports this on every range response (`meta.coverage`: `completeFrom`, `partial`,
  `backfilledSources`). The dashboard shows a "Partial history" note when a window starts before continuous
  collection began. `/sources` and `/api/status` (`coverage`) show the start date and backfilled ranges.

Scheduled runs stay fast. Each asks for 3 days of data and uses conditional requests (ETag/Last-Modified),
so a typical run is 20–60 s for 39 sources.

## Monitoring and alerts

Endpoints:

| Endpoint | Use |
|---|---|
| `GET /api/health` (or `/api/health/live`) | Liveness: the process is serving. No dependencies. |
| `GET /api/ready` (or `/api/health/ready`) | Readiness: database reachable and all migrations applied; **503** otherwise. Use for load balancers and deploy checks. |
| `GET /api/status` | Freshness, last/next run, per-source health, coverage and `health`: `ingestion` (`ok`/`stalled`/`failing`/`idle`), `lastRunDurationMs`, `minutesSinceSuccess`, `failingSources`, `ai` (calls, failures, consecutive failures, last error). |

With `LOG_FORMAT=json`, every operational log line is one JSON object with a stable `event` field:

| Event | Level | Meaning |
|---|---|---|
| `ingestion.completed` | info / warn when partial | Run summary: counts, duration, `failedSources` |
| `ingestion.failed` | error | Run aborted (e.g. database error) |
| `ingestion.slow` | warn | Run took more than half the interval |
| `ingestion.skipped` | info | Another process held the ingestion lease |
| `source.error` | info | A source failed this run (`stage`: fetch/store, `attempts`, `consecutiveFailures`) |
| `source.failing` | warn | A source failed `SOURCE_FAILURE_ALERT_THRESHOLD` (3) runs in a row |
| `ai.failure` | warn | An LLM call failed (`retryable`, `consecutiveFailures`) |
| `backfill.error` | warn | A backfill stopped (re-run to resume) |
| `retention.pruned` | info | Rows removed by retention |

Suggested alerts:

1. **API down**: `/api/ready` not 200 for 2 minutes.
2. **Ingestion stalled**: `/api/status` → `health.ingestion` is `stalled` or `failing` for 15 minutes, or
   `minutesSinceSuccess > 3 × INGEST_INTERVAL_MINUTES`. Causes: a stuck run, database or network problems.
3. **Source repeatedly failing**: `source.failing` events, or `health.failingSources` non-empty for a day.
   Check `/sources` for the error. Fix the feed URL in `catalog.ts` or disable it (`DISABLED_SOURCES`).
4. **Slow runs**: `ingestion.slow` more than 3 times in an hour.
5. **AI provider failing**: `health.ai.consecutiveFailures ≥ 3`, or `ai.failure` with `retryable:false`
   (bad key or model). Stories fall back to heuristic summaries meanwhile, so the site keeps working.

## Public-deployment safety

- **Admin trigger** `POST /api/admin/ingest` is disabled (404) unless `ADMIN_TOKEN` is set. It needs
  `Authorization: Bearer <token>` (constant-time comparison) and is rate-limited per IP (`RATE_LIMIT_ADMIN_PER_MIN`).
- **Rate limits** per client IP: 300 requests/min across the API, 30/min for search (`RATE_LIMIT_*`, 0 disables).
  Responses carry `RateLimit` headers; over the limit returns 429 with `Retry-After`.
- **Crawling and indexing**: robots.txt disallows everything unless `SITE_URL` is set (and `ALLOW_INDEXING` isn't
  `false`). `/api/` and `/search` are always disallowed. Demo stories are `noindex` and never in the sitemap.
- **Publisher content**: only headlines, ≤500-character feed excerpts and links are stored, and every story
  links to its publisher. Fetching is scheduled, never per page view, with a descriptive `HTTP_USER_AGENT`,
  conditional requests, bounded retries and backoff.

## Troubleshooting

- **One source always fails with a connect timeout.** It may be blocked on your network rather than broken.
  Example found during validation: an ISP resolver returned a sinkhole address for `krebsonsecurity.com`
  (public DNS: `130.211.45.45`, where the feed returns 200). Compare `nslookup <host>` with
  `nslookup <host> 1.1.1.1`. If it is blocked, add the slug to `DISABLED_SOURCES`.
- **"The embedded database is in use by another Interval process"**: stop `pnpm dev` (or the API) before
  running `db:*`, `ingest` or `backfill` with PGlite, or use PostgreSQL.
- **New filter in `catalog.ts`** (e.g. `exclude`, `excludeCategories`): the next run re-fetches that source in
  full (its ETag is reset when its config changes) and removes stored items the filter now rejects.
