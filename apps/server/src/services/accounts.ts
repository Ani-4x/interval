import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { and, eq, gt, isNull, lt, ne } from "drizzle-orm";
import type { AccountUser, NewsletterFrequency } from "@interval/shared";
import { env } from "../config/env";
import { getDb } from "../db/client";
import { accounts, alerts, loginTokens, sessions, type AccountRow } from "../db/schema";
import { appUrl, escapeHtml, layout, sendMail } from "../lib/mailer";

export const SESSION_COOKIE = "interval_session";

export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");
const newLinkToken = () => randomBytes(32).toString("base64url");
const newSessionToken = () => randomBytes(32).toString("hex");

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function toAccountUser(a: AccountRow): AccountUser {
  return {
    id: a.id,
    email: a.email,
    name: a.name,
    newsletter: (["off", "daily", "weekly"].includes(a.newsletter) ? a.newsletter : "off") as NewsletterFrequency,
    hasPassword: Boolean(a.passwordHash),
    emailVerified: Boolean(a.emailVerifiedAt),
    createdAt: a.createdAt.toISOString(),
  };
}

/** Sanitises a post-login redirect: same-site relative paths only. */
export function safeNext(next: string | undefined): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return "/";
  return next.slice(0, 300);
}

// ── Passwords ────────────────────────────────────────────────────────────────

function scryptHash(password: string, salt: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, 64, { N: 65536, maxmem: 96 * 1024 * 1024 }, (error, key) => {
      if (error) reject(error);
      else resolve(key);
    });
  });
}

/** Stored as `salt.hash` (both hex). */
export async function makePasswordHash(password: string): Promise<string> {
  const salt = randomBytes(16).toString("hex");
  return `${salt}.${(await scryptHash(password, salt)).toString("hex")}`;
}

const dummySalt = randomBytes(16).toString("hex");

/** Checks a password. Always runs scrypt, so unknown emails and link-only accounts take as long as real ones. */
async function passwordMatches(stored: string | null | undefined, password: string): Promise<boolean> {
  const [salt, hash] = stored?.split(".") ?? [];
  const computed = await scryptHash(password, salt || dummySalt);
  if (!salt || !hash) return false;
  const expected = Buffer.from(hash, "hex");
  return expected.length === computed.length && timingSafeEqual(computed, expected);
}

// ── Sessions ─────────────────────────────────────────────────────────────────

/** Opens a session, replacing the one the browser already had (if any). Returns the cookie value. */
export async function createSession(accountId: string, previousToken?: string): Promise<string> {
  const db = await getDb();
  const token = newSessionToken();
  await db.transaction(async (tx) => {
    if (previousToken) await tx.delete(sessions).where(eq(sessions.tokenHash, hashToken(previousToken)));
    await tx.insert(sessions).values({ tokenHash: hashToken(token), accountId, expiresAt: new Date(Date.now() + env.SESSION_DAYS * 86_400_000) });
  });
  return token;
}

/** Resolves a session cookie to its account; extends the session (sliding expiry) at most once a day. */
export async function accountForSession(token: string | undefined): Promise<AccountRow | null> {
  if (!token || token.length > 100) return null;
  const db = await getDb();
  const tokenHash = hashToken(token);
  const [hit] = await db
    .select({ account: accounts, session: sessions })
    .from(sessions)
    .innerJoin(accounts, eq(accounts.id, sessions.accountId))
    .where(and(eq(sessions.tokenHash, tokenHash), gt(sessions.expiresAt, new Date())))
    .limit(1);
  if (!hit) return null;
  if (Date.now() - hit.session.lastSeenAt.getTime() > 86_400_000) {
    await db
      .update(sessions)
      .set({ lastSeenAt: new Date(), expiresAt: new Date(Date.now() + env.SESSION_DAYS * 86_400_000) })
      .where(eq(sessions.tokenHash, tokenHash));
  }
  return hit.account;
}

export async function deleteSession(token: string | undefined): Promise<void> {
  if (!token) return;
  const db = await getDb();
  await db.delete(sessions).where(eq(sessions.tokenHash, hashToken(token)));
}

export async function pruneSessions(): Promise<void> {
  const db = await getDb();
  await db.delete(sessions).where(lt(sessions.expiresAt, new Date()));
}

// ── Password sign-up / sign-in ───────────────────────────────────────────────

export type SignupResult = { status: "created"; account: AccountRow; sessionToken: string; verifyLink: string | null } | { status: "email_in_use" };

/**
 * Creates a password account and signs it in. The address is unverified until the owner opens the
 * confirmation link we email, so alerts and newsletters stay off for it until then.
 */
export async function passwordSignup(rawEmail: string, password: string, opts: { name?: string; previousToken?: string } = {}): Promise<SignupResult> {
  const db = await getDb();
  const email = normalizeEmail(rawEmail);
  const passwordHash = await makePasswordHash(password);
  const [account] = await db
    .insert(accounts)
    .values({ email, passwordHash, name: opts.name?.trim() || null, lastLoginAt: new Date() })
    .onConflictDoNothing({ target: accounts.email })
    .returning();
  if (!account) return { status: "email_in_use" };
  const sessionToken = await createSession(account.id, opts.previousToken);
  const sent = await requestLoginLink(email, { purpose: "verify" });
  return { status: "created", account, sessionToken, verifyLink: sent.status === "sent" ? sent.link : null };
}

export async function passwordLogin(rawEmail: string, password: string, previousToken?: string): Promise<{ account: AccountRow; sessionToken: string } | null> {
  const db = await getDb();
  const [found] = await db.select().from(accounts).where(eq(accounts.email, normalizeEmail(rawEmail))).limit(1);
  if (!(await passwordMatches(found?.passwordHash, password)) || !found) return null;
  const [account] = await db.update(accounts).set({ lastLoginAt: new Date() }).where(eq(accounts.id, found.id)).returning();
  return { account: account!, sessionToken: await createSession(found.id, previousToken) };
}

/**
 * Sets or replaces the password of a signed-in account and signs out every other session. No current
 * password is asked for: the emailed link is the recovery path, so "forgot password" is just
 * "sign in by link, then set a new one".
 */
export async function setPassword(accountId: string, password: string, keepToken: string | undefined): Promise<AccountRow> {
  const db = await getDb();
  const [account] = await db.update(accounts).set({ passwordHash: await makePasswordHash(password) }).where(eq(accounts.id, accountId)).returning();
  await db
    .delete(sessions)
    .where(and(eq(sessions.accountId, accountId), keepToken ? ne(sessions.tokenHash, hashToken(keepToken)) : undefined));
  return account!;
}

// ── Emailed links ────────────────────────────────────────────────────────────

export type LoginLinkResult = { status: "sent"; link: string } | { status: "throttled" };

/**
 * Creates a single-use token and emails the link. Works for new and existing addresses alike (the
 * account is created when the link is opened), so the response never reveals whether an account exists.
 */
export async function requestLoginLink(
  rawEmail: string,
  opts: { name?: string; next?: string; purpose?: "login" | "verify" } = {},
): Promise<LoginLinkResult> {
  const db = await getDb();
  const email = normalizeEmail(rawEmail);
  const purpose = opts.purpose ?? "login";
  // Per-address throttle: at most one link every 30 seconds, and 5 per hour.
  const recent = await db
    .select({ createdAt: loginTokens.createdAt })
    .from(loginTokens)
    .where(and(eq(loginTokens.email, email), gt(loginTokens.createdAt, new Date(Date.now() - 60 * 60_000))));
  if (recent.length >= 5 || recent.some((r) => Date.now() - r.createdAt.getTime() < 30_000)) return { status: "throttled" };

  const token = newLinkToken();
  await db.insert(loginTokens).values({
    tokenHash: hashToken(token),
    email,
    name: opts.name?.trim() || null,
    purpose,
    expiresAt: new Date(Date.now() + env.LOGIN_TOKEN_MINUTES * 60_000),
  });
  // Housekeeping: drop expired tokens.
  await db.delete(loginTokens).where(lt(loginTokens.expiresAt, new Date(Date.now() - 24 * 60 * 60_000)));

  const params = new URLSearchParams({ token });
  const next = safeNext(opts.next);
  if (next !== "/") params.set("next", next);
  const link = appUrl(`/auth/verify?${params.toString()}`);
  const existing = await db.select({ id: accounts.id }).from(accounts).where(eq(accounts.email, email)).limit(1);
  const title =
    purpose === "verify" ? "Confirm your email for Interval" : existing.length ? "Sign in to Interval" : "Finish creating your Interval account";
  const intro =
    purpose === "verify"
      ? "Someone, hopefully you, created an Interval account with this address. Confirm it to receive alerts and newsletters."
      : "Use the button below to continue.";
  await sendMail({
    to: email,
    subject: title,
    text: `${title}\n\n${intro}\nOpen this link (valid for ${env.LOGIN_TOKEN_MINUTES} minutes, single use):\n${link}\n\nIf you didn't request this, you can ignore this email.`,
    html: layout(
      title,
      `<p>${escapeHtml(intro)} The link is valid for ${env.LOGIN_TOKEN_MINUTES} minutes and works once.</p>
<p style="margin:24px 0"><a href="${escapeHtml(link)}" style="display:inline-block;background:#16171a;color:#ffffff;text-decoration:none;padding:11px 18px;border-radius:6px;font-weight:600">Continue to Interval</a></p>
<p style="font-size:13px;color:#6b6d73;word-break:break-all">Or paste this link into your browser:<br>${escapeHtml(link)}</p>`,
      "If you didn't request this email, you can safely ignore it.",
    ),
  });
  return { status: "sent", link };
}

/**
 * Consumes an emailed-link token: creates the account if needed, marks the address verified and opens
 * a session. If an unverified account already had a password and this is a sign-in link (not the
 * confirmation sent at sign-up), the password was set by someone who never proved the address, so it
 * is removed and every existing session is signed out before the real owner gets in.
 */
export async function verifyLoginToken(
  token: string,
  previousToken?: string,
): Promise<{ account: AccountRow; sessionToken: string; created: boolean } | null> {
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
  let [account] = await db.select().from(accounts).where(eq(accounts.email, row.email)).limit(1);
  if (!account) {
    [account] = await db
      .insert(accounts)
      .values({ email: row.email, name: row.name, emailVerifiedAt: now, lastLoginAt: now })
      .onConflictDoNothing({ target: accounts.email })
      .returning();
    created = Boolean(account);
    if (!account) [account] = await db.select().from(accounts).where(eq(accounts.email, row.email)).limit(1);
  }
  if (!account) return null;
  if (!created) {
    const firstVerification = !account.emailVerifiedAt;
    const untrustedPassword = firstVerification && row.purpose === "login" && account.passwordHash;
    [account] = await db
      .update(accounts)
      .set({ lastLoginAt: now, ...(firstVerification ? { emailVerifiedAt: now } : {}), ...(untrustedPassword ? { passwordHash: null } : {}) })
      .where(eq(accounts.id, account.id))
      .returning();
    if (untrustedPassword) await db.delete(sessions).where(eq(sessions.accountId, account!.id));
    // Alerts created before verification start counting from now, not from when they were made.
    if (firstVerification) await db.update(alerts).set({ checkedAt: now }).where(eq(alerts.accountId, account!.id));
  }
  const sessionToken = await createSession(account!.id, previousToken);
  return { account: account!, sessionToken, created };
}

// ── Profile ──────────────────────────────────────────────────────────────────

export async function updateAccount(id: string, patch: { name?: string | null; newsletter?: NewsletterFrequency }): Promise<AccountRow> {
  const db = await getDb();
  const set: Partial<typeof accounts.$inferInsert> = {};
  if (patch.name !== undefined) set.name = patch.name?.trim() || null;
  if (patch.newsletter !== undefined) {
    set.newsletter = patch.newsletter;
    // The first issue goes out one period after subscribing (or changing frequency).
    set.newsletterSentAt = new Date();
  }
  if (!Object.keys(set).length) {
    const [a] = await db.select().from(accounts).where(eq(accounts.id, id));
    return a!;
  }
  const [a] = await db.update(accounts).set(set).where(eq(accounts.id, id)).returning();
  return a!;
}

export async function deleteAccount(id: string): Promise<void> {
  const db = await getDb();
  await db.delete(accounts).where(eq(accounts.id, id)); // cascades to sessions, saved stories, sources, alerts
}

/** One-click unsubscribe: turns off the newsletter and every alert. */
export async function unsubscribe(token: string): Promise<boolean> {
  const db = await getDb();
  const [a] = await db.update(accounts).set({ newsletter: "off" }).where(eq(accounts.unsubscribeToken, token)).returning();
  if (!a) return false;
  await db.update(alerts).set({ enabled: false }).where(eq(alerts.accountId, a.id));
  return true;
}
