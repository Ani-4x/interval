import { and, desc, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { CATEGORIES, resolveRange, type CategoryId, type SavedStory, type Story, type UserAlert } from "@interval/shared";
import { getDb, queryRows } from "../db/client";
import { alerts, savedStories, sources, userSources, accounts, type AlertRow, type AccountRow } from "../db/schema";
import { tryAcquireLease } from "../lib/job-lock";
import { logger } from "../lib/logger";
import { appUrl, escapeHtml, layout, sendMail } from "../lib/mailer";
import { getBriefing } from "./briefing";
import { listStories, searchPredicate } from "./news";
import { STORY_COLUMNS, toStory, type StoryRow } from "./story-query";

export const MAX_ALERTS = 20;
export const MAX_SAVED = 1000;

// ── Saved stories ───────────────────────────────────────────────────────────

export async function listSaved(userId: string, limit = 500): Promise<SavedStory[]> {
  const db = await getDb();
  const rows = await queryRows<StoryRow & { savedAt: Date | string }>(
    db,
    sql`select ${STORY_COLUMNS}, s.saved_at as "savedAt"
        from saved_stories s join clusters c on c.id = s.cluster_id
        where s.account_id = ${userId} order by s.saved_at desc limit ${limit}`,
  );
  return rows.map((r) => ({ story: toStory(r), savedAt: new Date(r.savedAt).toISOString() }));
}

/** Returns false when the story doesn't exist (or the saved-story limit is reached). */
export async function saveStory(userId: string, clusterId: string): Promise<"ok" | "not_found" | "limit"> {
  const db = await getDb();
  const [exists] = await queryRows<{ n: number }>(db, sql`select count(*)::int as n from clusters where id = ${clusterId}`);
  if (!exists?.n) return "not_found";
  const [count] = await queryRows<{ n: number }>(db, sql`select count(*)::int as n from saved_stories where account_id = ${userId}`);
  if ((count?.n ?? 0) >= MAX_SAVED) return "limit";
  await db.insert(savedStories).values({ accountId: userId, clusterId }).onConflictDoNothing();
  return "ok";
}

export async function unsaveStory(userId: string, clusterId: string): Promise<void> {
  const db = await getDb();
  await db.delete(savedStories).where(and(eq(savedStories.accountId, userId), eq(savedStories.clusterId, clusterId)));
}

// ── My sources ──────────────────────────────────────────────────────────────

export async function getMySources(userId: string): Promise<string[]> {
  const db = await getDb();
  const rows = await db.select({ slug: userSources.sourceSlug }).from(userSources).where(eq(userSources.accountId, userId)).orderBy(userSources.sourceSlug);
  return rows.map((r) => r.slug);
}

/** Replaces the user's source list; unknown slugs are dropped. Returns the stored list. */
export async function setMySources(userId: string, slugs: string[]): Promise<string[]> {
  const db = await getDb();
  const wanted = [...new Set(slugs)];
  const known = wanted.length
    ? (await db.select({ slug: sources.slug }).from(sources).where(and(inArray(sources.slug, wanted), eq(sources.isDemo, false)))).map((r) => r.slug)
    : [];
  await db.transaction(async (tx) => {
    await tx.delete(userSources).where(eq(userSources.accountId, userId));
    if (known.length) await tx.insert(userSources).values(known.map((sourceSlug) => ({ accountId: userId, sourceSlug })));
  });
  return known.sort();
}

// ── Alerts ──────────────────────────────────────────────────────────────────

export function toUserAlert(a: AlertRow): UserAlert {
  return {
    id: a.id,
    query: a.query,
    category: a.category ?? null,
    enabled: a.enabled,
    lastNotifiedAt: a.lastNotifiedAt?.toISOString() ?? null,
    lastMatchCount: a.lastMatchCount,
    createdAt: a.createdAt.toISOString(),
  };
}

export async function listAlerts(userId: string): Promise<UserAlert[]> {
  const db = await getDb();
  const rows = await db.select().from(alerts).where(eq(alerts.accountId, userId)).orderBy(desc(alerts.createdAt));
  return rows.map(toUserAlert);
}

export async function createAlert(userId: string, query: string, category: CategoryId | null): Promise<UserAlert | "limit"> {
  const db = await getDb();
  const [count] = await queryRows<{ n: number }>(db, sql`select count(*)::int as n from alerts where account_id = ${userId}`);
  if ((count?.n ?? 0) >= MAX_ALERTS) return "limit";
  const [row] = await db.insert(alerts).values({ accountId: userId, query: query.trim(), category }).returning();
  return toUserAlert(row!);
}

export async function updateAlert(userId: string, id: string, patch: { enabled?: boolean }): Promise<UserAlert | null> {
  const db = await getDb();
  const set: Partial<typeof alerts.$inferInsert> = {};
  if (patch.enabled !== undefined) {
    set.enabled = patch.enabled;
    // Re-enabling starts fresh: no flood of stories collected while it was off.
    if (patch.enabled) set.checkedAt = new Date();
  }
  const [row] = await db.update(alerts).set(set).where(and(eq(alerts.id, id), eq(alerts.accountId, userId))).returning();
  return row ? toUserAlert(row) : null;
}

export async function deleteAlert(userId: string, id: string): Promise<boolean> {
  const db = await getDb();
  const rows = await db.delete(alerts).where(and(eq(alerts.id, id), eq(alerts.accountId, userId))).returning({ id: alerts.id });
  return rows.length > 0;
}

/** Live stories collected in (since, until] that match the alert. */
export async function alertMatches(a: Pick<AlertRow, "query" | "category">, since: Date, until: Date, limit = 10): Promise<Story[]> {
  const db = await getDb();
  const parts = [
    sql`c.is_demo = false`,
    sql`c.created_at > ${since.toISOString()}::timestamptz and c.created_at <= ${until.toISOString()}::timestamptz`,
    searchPredicate(a.query),
  ];
  if (a.category) parts.push(sql`c.category = ${a.category}`);
  const rows = await queryRows<StoryRow>(
    db,
    sql`select ${STORY_COLUMNS} from clusters c where ${sql.join(parts, sql` and `)}
        order by c.importance desc, c.first_published_at desc limit ${limit}`,
  );
  return rows.map(toStory);
}

function storyListHtml(stories: Story[]): string {
  return stories
    .map(
      (s) => `<div style="margin:0 0 16px">
<a href="${escapeHtml(appUrl(`/story/${s.id}`))}" style="color:#16171a;font-weight:600;text-decoration:none;font-size:16px">${escapeHtml(s.title)}</a>
<div style="font-size:12px;color:#8a8c92;margin-top:2px">${escapeHtml(CATEGORIES[s.category]?.label ?? s.category)} · ${escapeHtml(s.primarySource)}${s.sourceCount > 1 ? ` · ${s.sourceCount} sources` : ""}</div>
${s.summary ? `<div style="color:#43454b;font-size:14px;margin-top:4px">${escapeHtml(s.summary.slice(0, 280))}</div>` : ""}
</div>`,
    )
    .join("");
}

const storyListText = (stories: Story[]) => stories.map((s) => `• ${s.title} (${s.primarySource})\n  ${appUrl(`/story/${s.id}`)}`).join("\n");

function footer(u: AccountRow, reason: string) {
  const unsub = appUrl(`/unsubscribe?token=${encodeURIComponent(u.unsubscribeToken)}`);
  return {
    unsub,
    html: `${escapeHtml(reason)} <a href="${escapeHtml(appUrl("/account?tab=alerts"))}" style="color:#6b6d73">Manage preferences</a> · <a href="${escapeHtml(unsub)}" style="color:#6b6d73">Unsubscribe from all emails</a>`,
    text: `${reason}\nManage preferences: ${appUrl("/account")}\nUnsubscribe from all emails: ${unsub}`,
  };
}

/**
 * Checks every enabled alert for stories collected since its last check and emails each user one
 * digest of their matches. Run after each ingestion run.
 */
export async function processAlerts(): Promise<{ alerts: number; emails: number }> {
  const db = await getDb();
  const lease = await tryAcquireLease(db, "alerts", 5 * 60_000);
  if (!lease) return { alerts: 0, emails: 0 };
  try {
    const until = new Date();
    const rows = await db
      .select({ alert: alerts, user: accounts })
      .from(alerts)
      .innerJoin(accounts, eq(accounts.id, alerts.accountId))
      .where(and(eq(alerts.enabled, true), isNotNull(accounts.emailVerifiedAt)));
    const byUser = new Map<string, { user: AccountRow; hits: { alert: AlertRow; stories: Story[] }[] }>();
    for (const { alert, user } of rows) {
      const stories = await alertMatches(alert, alert.checkedAt, until);
      const entry = byUser.get(user.id) ?? { user, hits: [] };
      entry.hits.push({ alert, stories });
      byUser.set(user.id, entry);
    }
    let emails = 0;
    for (const { user, hits } of byUser.values()) {
      const matched = hits.filter((h) => h.stories.length > 0);
      try {
        if (matched.length) {
          const total = matched.reduce((n, h) => n + h.stories.length, 0);
          const subject =
            matched.length === 1
              ? `Interval alert: ${total} new ${total === 1 ? "story" : "stories"} for “${matched[0]!.alert.query}”`
              : `Interval alerts: ${total} new stories for ${matched.length} alerts`;
          const f = footer(user, "You're receiving this because you set up alerts on Interval.");
          await sendMail({
            to: user.email,
            subject,
            unsubscribeUrl: f.unsub,
            text: `${matched.map((h) => `Alert “${h.alert.query}”${h.alert.category ? ` in ${CATEGORIES[h.alert.category].label}` : ""}:\n${storyListText(h.stories)}`).join("\n\n")}\n\n${f.text}`,
            html: layout(
              "New stories for your alerts",
              matched
                .map(
                  (h) =>
                    `<h2 style="font-size:13px;letter-spacing:.08em;text-transform:uppercase;color:#6b6d73;margin:20px 0 10px">“${escapeHtml(h.alert.query)}”${h.alert.category ? ` · ${escapeHtml(CATEGORIES[h.alert.category].label)}` : ""}</h2>${storyListHtml(h.stories)}`,
                )
                .join(""),
              f.html,
            ),
          });
          emails++;
        }
        // Advance every checked alert (matched or not) so stories are never sent twice.
        for (const h of hits) {
          await db
            .update(alerts)
            .set({ checkedAt: until, ...(h.stories.length ? { lastNotifiedAt: until, lastMatchCount: h.stories.length } : {}) })
            .where(eq(alerts.id, h.alert.id));
        }
      } catch (err) {
        // Leave checkedAt unchanged so the next run retries this user's alerts.
        logger.warn(`Alert email to user ${user.id} failed`, err);
      }
    }
    if (emails) logger.info(`Alerts: ${emails} email(s) sent for ${rows.length} alert(s)`);
    return { alerts: rows.length, emails };
  } finally {
    await lease.release();
  }
}

// ── Newsletter ──────────────────────────────────────────────────────────────

const PERIOD_MS = { daily: 24 * 3_600_000, weekly: 7 * 24 * 3_600_000 } as const;
/** Slack so an hourly check never slips a whole period because of timing jitter. */
const GRACE_MS = 30 * 60_000;

export async function buildNewsletter(user: AccountRow, frequency: "daily" | "weekly") {
  const key = frequency === "daily" ? "24h" : "7d";
  const range = resolveRange({ range: key });
  const [{ items }, briefing, mine] = await Promise.all([
    listStories({ window: range, sort: "top", limit: 8, offset: 0 }),
    getBriefing(key, range).catch(() => null),
    getMySources(user.id),
  ]);
  const fromMine = mine.length ? (await listStories({ window: range, sort: "top", limit: 5, offset: 0, sources: mine })).items : [];
  const mineFresh = fromMine.filter((s) => !items.some((i) => i.id === s.id));
  const label = frequency === "daily" ? "Your daily tech briefing" : "Your weekly tech briefing";
  const f = footer(user, `You're receiving this ${frequency} newsletter because you subscribed on Interval.`);
  const greeting = user.name ? `Hi ${user.name},` : "Hi,";
  const html = layout(
    briefing?.headline ?? label,
    `<p style="color:#43454b">${escapeHtml(greeting)} here's what happened in tech over the past ${frequency === "daily" ? "24 hours" : "week"}.</p>
${briefing?.overview ? `<p>${escapeHtml(briefing.overview)}</p>` : ""}
<h2 style="font-size:13px;letter-spacing:.08em;text-transform:uppercase;color:#6b6d73;margin:24px 0 12px">Top stories</h2>
${items.length ? storyListHtml(items) : "<p>No new stories this period.</p>"}
${mineFresh.length ? `<h2 style="font-size:13px;letter-spacing:.08em;text-transform:uppercase;color:#6b6d73;margin:24px 0 12px">From your sources</h2>${storyListHtml(mineFresh)}` : ""}
<p style="margin-top:24px"><a href="${escapeHtml(appUrl(`/?range=${key}`))}" style="color:#16171a;font-weight:600">Open the full briefing →</a></p>`,
    f.html,
  );
  const text = `${greeting}\n\n${briefing?.headline ?? label}\n${briefing?.overview ?? ""}\n\nTop stories:\n${storyListText(items)}${mineFresh.length ? `\n\nFrom your sources:\n${storyListText(mineFresh)}` : ""}\n\nFull briefing: ${appUrl(`/?range=${key}`)}\n\n${f.text}`;
  return { subject: `${label} · ${items.length} top stories`, html, text, unsubscribeUrl: f.unsub, storyCount: items.length };
}

/** Sends newsletters that are due (run hourly). */
export async function sendDueNewsletters(now = new Date()): Promise<number> {
  const db = await getDb();
  const lease = await tryAcquireLease(db, "newsletter", 10 * 60_000);
  if (!lease) return 0;
  let sent = 0;
  try {
    const subscribers = await db.select().from(accounts).where(and(inArray(accounts.newsletter, ["daily", "weekly"]), isNotNull(accounts.emailVerifiedAt)));
    for (const u of subscribers) {
      const freq = u.newsletter as "daily" | "weekly";
      const last = u.newsletterSentAt ?? u.createdAt;
      if (now.getTime() - last.getTime() < PERIOD_MS[freq] - GRACE_MS) continue;
      try {
        const n = await buildNewsletter(u, freq);
        if (n.storyCount > 0) {
          await sendMail({ to: u.email, subject: n.subject, text: n.text, html: n.html, unsubscribeUrl: n.unsubscribeUrl });
          sent++;
        }
        await db.update(accounts).set({ newsletterSentAt: now }).where(eq(accounts.id, u.id));
      } catch (err) {
        logger.warn(`Newsletter to user ${u.id} failed`, err);
      }
    }
    if (sent) logger.info(`Newsletter: ${sent} sent`);
    return sent;
  } finally {
    await lease.release();
  }
}
