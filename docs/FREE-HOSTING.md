# Hosting Interval for free

No server needed: each part runs on a free plan.

```
Browser ──HTTPS──▶ Vercel (web app, /api proxy) ──▶ Render (API) ──▶ Neon (PostgreSQL + pgvector)
                                                       ▲    │
                    GitHub Actions (every 30 min) ─────┘    └──▶ Resend (sign-in links, alerts, newsletters)
```

| Part | Service | Free plan limits to know |
|---|---|---|
| Web app | [Vercel](https://vercel.com) Hobby | Non-commercial use only |
| API | [Render](https://render.com) free web service | Sleeps after 15 idle minutes, then takes up to a minute to wake; 750 instance hours a month |
| Database | [Neon](https://neon.tech) free | Limited storage (0.5 GB at the time of writing); pauses when idle and wakes in about a second |
| Background jobs | GitHub Actions (`.github/workflows/scheduled-jobs.yml`) | Free for public repositories; runs can start late |
| Email | [Resend](https://resend.com) free | Daily and monthly sending caps; sending to others needs a domain you own |

Free plans change: check each provider's current limits when you sign up.

**Why GitHub Actions:** the API normally collects news on its own timer, but a sleeping free instance has no
running timer. The workflow calls the API instead: it collects news every 30 minutes, sends due newsletters
every hour, and pings the API every 10 minutes so visitors rarely hit a cold start. Always awake uses about 744
of Render's 750 monthly hours, so keep this the only free Render service, or set the repository variable
`INTERVAL_KEEP_WARM=false`.

## 1. Push the code

Commit and push to GitHub; every service below deploys from the repository. The scheduled workflow only runs
from the default branch (`master`).

## 2. Generate two secrets

Run this twice and keep both values; you will paste them into several dashboards:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

- the first is `PROXY_SECRET` (shared by Vercel and Render);
- the second is optional: Render can generate `ADMIN_TOKEN` itself, and you copy it from there.

## 3. Database: Neon

1. Create a project. Pick the region closest to your Render region: Render's default is **Oregon (US West)**,
   so choose Neon's **AWS US West 2 (Oregon)**.
2. **Connect** → copy the connection string. Use the direct connection (not "pooled"), and keep only
   `?sslmode=require` at the end: remove `&channel_binding=require` if present.
   It looks like `postgresql://user:password@ep-xxx.us-west-2.aws.neon.tech/neondb?sslmode=require`.

Nothing else to do: the API creates the tables and the `vector` extension on its first start.

## 4. Email: Resend

1. Sign up, then **Domains → Add domain** and add the DNS records it shows at your domain registrar (SPF and
   DKIM; adding the suggested DMARC record also helps delivery). Wait until the domain shows **Verified**.
2. **API Keys → Create** with "Sending access" and copy the key (`re_…`).

Without a verified domain Resend only sends to your own email address, so you can test, but other visitors
won't get sign-in links. A domain costs about $10 a year; the website itself can stay on its free
`*.vercel.app` address.

## 5. API: Render

1. Decide your Vercel project name now (for example `interval`). The site will be at
   `https://<name>.vercel.app`, which the API needs for links in emails.
2. Render → **New → Blueprint** → connect the GitHub repository. Render reads `render.yaml` and asks for:

   | Variable | Value |
   |---|---|
   | `DATABASE_URL` | the Neon connection string |
   | `APP_URL` | `https://<name>.vercel.app` |
   | `PROXY_SECRET` | the secret from step 2 |
   | `SMTP_PASS` | the Resend API key |
   | `MAIL_FROM` | e.g. `Interval <no-reply@yourdomain.com>` (on the domain verified in Resend) |
   | `HTTP_USER_AGENT` | e.g. `IntervalNewsBot/0.1 (+https://<name>.vercel.app/sources; RSS reader)` |

3. Wait for the deploy, then open `https://<service>.onrender.com/api/ready`: it should return `{"ok":true,…}`.
4. Open the service's **Environment** tab and copy the generated `ADMIN_TOKEN`.

Optional, under **Environment**: `ANTHROPIC_API_KEY` or `OPENAI_API_KEY` for AI summaries, and
`GITHUB_TOKEN` for higher GitHub rate limits.

## 6. Web app: Vercel

1. **Add New → Project** → import the repository, using the project name from step 5.
2. **Root Directory:** `apps/web`. Vercel detects Next.js and the pnpm workspace; leave the build settings at
   their defaults.
3. **Environment Variables:**

   | Variable | Value |
   |---|---|
   | `API_URL` | `https://<service>.onrender.com` |
   | `PROXY_SECRET` | the same secret as on Render |
   | `SITE_URL` | `https://<name>.vercel.app` (used at build time: redeploy after changing it) |

4. Deploy and open the site. If the address Vercel gave you differs from what you planned, update `APP_URL` on
   Render and `SITE_URL` on Vercel, then redeploy both.

## 7. Background jobs: GitHub Actions

1. Repository → **Settings → Secrets and variables → Actions → New repository secret**:
   - `INTERVAL_API_URL` = `https://<service>.onrender.com`
   - `INTERVAL_ADMIN_TOKEN` = the `ADMIN_TOKEN` from Render
2. **Actions → Scheduled jobs → Run workflow** to start the first collection now. The log should end with
   `{"started":true,"running":true}` and a newsletter count.

The first collection takes about a minute; refresh the site afterwards.

## 8. Optional: 90 days of history on day one

From your own machine, point the backfill at Neon (it uses the same ingestion lease, so it is safe while the
API runs):

```bash
DATABASE_URL="postgresql://…neon.tech/neondb?sslmode=require" pnpm backfill --days 90
```

Windows PowerShell:

```powershell
$env:DATABASE_URL = "postgresql://…neon.tech/neondb?sslmode=require"; pnpm backfill --days 90; Remove-Item Env:DATABASE_URL
```

## 9. Check it works

- Sign up with a password: the confirmation email arrives from Resend and the link opens the site.
- "Email me a sign-in link" works too.
- `https://<service>.onrender.com/api/status` shows recent runs and source health.
- Visitor IPs reach the API (needed for fair rate limits): request
  `https://<name>.vercel.app/api/status` from two different networks (for example Wi-Fi and phone data) and
  compare the `RateLimit` response headers. Each network should start its own count (`remaining=299`). If both
  share one count, `PROXY_SECRET` differs between Vercel and Render.

## Things to keep in mind

- **Cold starts.** If the API was asleep (keep-warm disabled or a delayed GitHub run), the first page load
  waits for it to start. Story pages show an "unavailable" message instead of a 404 meanwhile.
- **Storage.** `render.yaml` sets `RETENTION_DAYS=91` so the database stays small. Watch the usage in Neon's
  dashboard.
- **Paused schedules.** GitHub pauses scheduled workflows in public repositories after 60 days without
  commits, and emails you before it does. Re-enable it from the Actions tab.
- **Logs.** Render keeps recent logs in its dashboard; `/api/status` reports ingestion and source health.
- **Commercial use.** Vercel Hobby is non-commercial. If the site starts earning money, move to a paid plan
  or self-host (see [DEPLOYMENT.md](DEPLOYMENT.md)).
