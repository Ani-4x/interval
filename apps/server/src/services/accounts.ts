import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, isNull, lt, sql } from "drizzle-orm";
import type { AccountUser, NewsletterFrequency } from "@interval/shared";
import { env } from "../config/env";
import { getDb } from "../db/client";
import { loginTokens, sessions, users, type UserRow } from "../db/schema";
import { appUrl, escapeHtml, layout, sendMail } from "../lib/mailer";

export const SESSION_COOKIE = "interval_session";

const newToken = () => randomBytes(32).toString("base64url");
export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function toAccountUser(u: UserRow): AccountUser {
  return {
    id: u.id,
    email: u.email,
    name: u.name,
    newsletter: (["off", "daily", "weekly"].includes(u.newsletter) ? u.newsletter : "off") as NewsletterFrequency,
    createdAt: u.createdAt.toISOString(),
  };
}

/** Sanitises a post-login redirect: same-site relative paths only. */
export function safeNext(next: string | undefined): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return "/";
  return next.slice(0, 300);
}

export type LoginLinkResult = { status: "sent"; link: string } | { status: "throttled" };

/**
 * Creates a single-use sign-in token and emails the link. Works for new and existing addresses alike
 * (the account is created on verification), so the response never reveals whether an account exists.
 */
export async function requestLoginLink(rawEmail: string, opts: { name?: string; next?: string } = {}): Promise<LoginLinkResult> {
  const db = await getDb();
  const email = normalizeEmail(rawEmail);
  // Per-address throttle: at most one link every 30 seconds, and 5 per hour.
  const recent = await db
    .select({ createdAt: loginTokens.createdAt })
    .from(loginTokens)
    .where(and(eq(loginTokens.email, email), gt(loginTokens.createdAt, new Date(Date.now() - 60 * 60_000))));
  if (recent.length >= 5 || recent.some((r) => Date.now() - r.createdAt.getTime() < 30_000)) return { status: "throttled" };

  const token = newToken();
  await db.insert(loginTokens).values({
    tokenHash: hashToken(token),
    email,
    name: opts.name?.trim() || null,
    expiresAt: new Date(Date.now() + env.LOGIN_TOKEN_MINUTES * 60_000),
  });
  // Housekeeping: drop expired tokens.
  await db.delete(loginTokens).where(lt(loginTokens.expiresAt, new Date(Date.now() - 24 * 60 * 60_000)));

  const params = new URLSearchParams({ token });
  const next = safeNext(opts.next);
  if (next !== "/") params.set("next", next);
  const link = appUrl(`/auth/verify?${params.toString()}`);
  const existing = await db.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1);
  const title = existing.length ? "Sign in to Interval" : "Finish creating your Interval account";
  await sendMail({
    to: email,
    subject: title,
    text: `${title}\n\nOpen this link to continue (valid for ${env.LOGIN_TOKEN_MINUTES} minutes, single use):\n${link}\n\nIf you didn't request this, you can ignore this email.`,
    html: layout(
      title,
      `<p>Use the button below to continue. The link is valid for ${env.LOGIN_TOKEN_MINUTES} minutes and works once.</p>
<p style="margin:24px 0"><a href="${escapeHtml(link)}" style="display:inline-block;background:#16171a;color:#ffffff;text-decoration:none;padding:11px 18px;border-radius:6px;font-weight:600">Continue to Interval</a></p>
<p style="font-size:13px;color:#6b6d73;word-break:break-all">Or paste this link into your browser:<br>${escapeHtml(link)}</p>`,
      "If you didn't request this email, you can safely ignore it.",
    ),
  });
  return { status: "sent", link };
}

/** Consumes a magic-link token: creates the account if needed and opens a session. */
export async function verifyLoginToken(token: string): Promise<{ user: UserRow; sessionToken: string; created: boolean } | null> {
  const db = await getDb();
  const now = new Date();
  // Atomic single use: only one request can flip used_at.
  const [row] = await db
    .update(loginTokens)
    .set({ usedAt: now })
    .where(and(eq(loginTokens.tokenHash, hashToken(token)), isNull(loginTokens.usedAt), gt(loginTokens.expiresAt, now)))
    .returning();
  if (!row) return null;

  let created = false;
  let [user] = await db.select().from(users).where(eq(users.email, row.email)).limit(1);
  if (!user) {
    [user] = await db
      .insert(users)
      .values({ email: row.email, name: row.name, unsubscribeToken: newToken(), lastLoginAt: now })
      .onConflictDoNothing()
      .returning();
    created = Boolean(user);
    if (!user) [user] = await db.select().from(users).where(eq(users.email, row.email)).limit(1);
  } else {
    [user] = await db.update(users).set({ lastLoginAt: now }).where(eq(users.id, user.id)).returning();
  }
  if (!user) return null;
  const sessionToken = await createSession(user.id);
  return { user, sessionToken, created };
}

export async function createSession(userId: string): Promise<string> {
  const db = await getDb();
  const token = newToken();
  await db.insert(sessions).values({ id: hashToken(token), userId, expiresAt: new Date(Date.now() + env.SESSION_DAYS * 86_400_000) });
  return token;
}

/** Resolves a session cookie to its user; extends the session (sliding expiry) at most once a day. */
export async function userForSession(token: string | undefined): Promise<UserRow | null> {
  if (!token || token.length > 100) return null;
  const db = await getDb();
  const id = hashToken(token);
  const rows = await db
    .select({ user: users, session: sessions })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(and(eq(sessions.id, id), gt(sessions.expiresAt, new Date())))
    .limit(1);
  const hit = rows[0];
  if (!hit) return null;
  if (Date.now() - hit.session.lastSeenAt.getTime() > 86_400_000) {
    await db
      .update(sessions)
      .set({ lastSeenAt: new Date(), expiresAt: new Date(Date.now() + env.SESSION_DAYS * 86_400_000) })
      .where(eq(sessions.id, id));
  }
  return hit.user;
}

export async function deleteSession(token: string | undefined): Promise<void> {
  if (!token) return;
  const db = await getDb();
  await db.delete(sessions).where(eq(sessions.id, hashToken(token)));
}

export async function pruneSessions(): Promise<void> {
  const db = await getDb();
  await db.delete(sessions).where(lt(sessions.expiresAt, new Date()));
}

export async function updateUser(id: string, patch: { name?: string | null; newsletter?: NewsletterFrequency }): Promise<UserRow> {
  const db = await getDb();
  const set: Partial<typeof users.$inferInsert> = {};
  if (patch.name !== undefined) set.name = patch.name?.trim() || null;
  if (patch.newsletter !== undefined) {
    set.newsletter = patch.newsletter;
    // The first issue goes out one period after subscribing (or changing frequency).
    set.newsletterSentAt = new Date();
  }
  const [u] = await db.update(users).set(set).where(eq(users.id, id)).returning();
  return u!;
}

export async function deleteUser(id: string): Promise<void> {
  const db = await getDb();
  await db.delete(users).where(eq(users.id, id)); // cascades to sessions, saved stories, sources, alerts
}

/** One-click unsubscribe: turns off the newsletter and every alert. */
export async function unsubscribe(token: string): Promise<boolean> {
  const db = await getDb();
  const [u] = await db.update(users).set({ newsletter: "off" }).where(eq(users.unsubscribeToken, token)).returning();
  if (!u) return false;
  await db.execute(sql`update alerts set enabled = false where user_id = ${u.id}`);
  return true;
}

