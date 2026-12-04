import { Router, type NextFunction, type Request, type Response } from "express";
import { z } from "zod";
import {
  CATEGORY_IDS,
  NEWSLETTER_FREQUENCIES,
  PASSWORD_MAX,
  PASSWORD_MIN,
  type AlertsResponse,
  type AuthResponse,
  type LoginLinkResponse,
  type MeResponse,
  type MySourcesResponse,
  type SavedStoriesResponse,
} from "@interval/shared";
import { env } from "../config/env";
import { persistDb } from "../db/client";
import type { AccountRow } from "../db/schema";
import { logger } from "../lib/logger";
import { mailConfigured } from "../lib/mailer";
import {
  SESSION_COOKIE,
  accountForSession,
  deleteAccount,
  deleteSession,
  passwordLogin,
  passwordSignup,
  requestLoginLink,
  setPassword,
  toAccountUser,
  unsubscribe,
  updateAccount,
  verifyLoginToken,
} from "../services/accounts";
import {
  MAX_ALERTS,
  createAlert,
  deleteAlert,
  getMySources,
  listAlerts,
  listSaved,
  saveStory,
  setMySources,
  unsaveStory,
  updateAlert,
} from "../services/personalization";
import { rateLimit } from "./rate-limit";
import { HttpError, handler, parse } from "./routes";

/** Header every state-changing account request must carry. Cross-site pages and HTML forms can't send it. */
export const CLIENT_HEADER = "x-interval-client";

function readCookie(req: Request, name: string): string | undefined {
  const header = req.headers.cookie;
  if (!header) return undefined;
  for (const part of header.split(";")) {
    const i = part.indexOf("=");
    if (i < 0) continue;
    if (part.slice(0, i).trim() === name) {
      try {
        return decodeURIComponent(part.slice(i + 1).trim());
      } catch {
        return undefined;
      }
    }
  }
  return undefined;
}

const sessionCookie = (req: Request) => readCookie(req, SESSION_COOKIE);
const secureCookies = () => env.APP_URL.startsWith("https://") || env.NODE_ENV === "production";

function setSessionCookie(res: Response, token: string) {
  const parts = [`${SESSION_COOKIE}=${token}`, "Path=/", "HttpOnly", "SameSite=Lax", `Max-Age=${env.SESSION_DAYS * 86_400}`];
  if (secureCookies()) parts.push("Secure");
  res.append("Set-Cookie", parts.join("; "));
}

function clearSessionCookie(res: Response) {
  res.append("Set-Cookie", `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secureCookies() ? "; Secure" : ""}`);
}

function noStore(_req: Request, res: Response, next: NextFunction) {
  res.setHeader("Cache-Control", "private, no-store");
  next();
}

/** State-changing requests must be same-origin fetches from the Interval web app. */
function sameOrigin(req: Request, _res: Response, next: NextFunction) {
  if (req.method === "GET" || req.method === "HEAD") return next();
  const site = req.get("Sec-Fetch-Site");
  if (req.get(CLIENT_HEADER) !== "1" || (site !== undefined && site !== "same-origin")) {
    next(new HttpError(403, "forbidden", "This account request must come from Interval."));
    return;
  }
  next();
}

/** Embedded-database snapshots are written shortly after account changes, coalescing bursts (no-op on PostgreSQL). */
let persistTimer: NodeJS.Timeout | null = null;
function persistSoon(req: Request, res: Response, next: NextFunction) {
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.on("finish", () => {
      if (res.statusCode >= 400 || persistTimer) return;
      persistTimer = setTimeout(() => {
        persistTimer = null;
        persistDb().catch((err) => logger.error("Failed to persist account changes", err));
      }, 500);
      persistTimer.unref();
    });
  }
  next();
}

function requireAccount(fn: (req: Request, res: Response, account: AccountRow) => Promise<unknown>) {
  return handler(async (req, res) => {
    const account = await accountForSession(sessionCookie(req));
    if (!account) throw new HttpError(401, "unauthorized", "Sign in to use this feature");
    await fn(req, res, account);
  });
}

const devLinkAllowed = () => env.NODE_ENV === "development" && !mailConfigured();
const uuid = z.uuid();
const emailField = z.string().trim().toLowerCase().max(254).pipe(z.email());
const passwordField = z
  .string()
  .min(PASSWORD_MIN, `Use at least ${PASSWORD_MIN} characters.`)
  .max(PASSWORD_MAX, `Use at most ${PASSWORD_MAX} characters.`);

/**
 * Optional accounts: /api/auth/* (password and emailed-link sign-in), /api/me/* (personalization) and
 * /api/unsubscribe. Every response is private and uncached.
 */
export function authRouter(): Router {
  const r = Router();
  r.use(["/auth", "/me", "/unsubscribe"], noStore, sameOrigin, persistSoon);

  const linkLimit = rateLimit({ name: "auth", limit: env.RATE_LIMIT_AUTH_PER_MIN });
  // Password guessing gets a tighter budget: 15 attempts per 15 minutes per IP.
  const passwordLimit = rateLimit({ name: "auth-password", limit: env.RATE_LIMIT_AUTH_PER_MIN > 0 ? 15 : 0, windowMs: 15 * 60_000 });

  r.post(
    "/auth/signup",
    passwordLimit,
    handler(async (req, res) => {
      const body = parse(z.object({ email: emailField, password: passwordField, name: z.string().trim().max(80).optional() }), req.body);
      const result = await passwordSignup(body.email, body.password, { name: body.name, previousToken: sessionCookie(req) });
      if (result.status === "email_in_use") {
        throw new HttpError(409, "email_in_use", "This email already has an account. Sign in, or email yourself a sign-in link.");
      }
      setSessionCookie(res, result.sessionToken);
      const out: AuthResponse = { user: toAccountUser(result.account), created: true };
      if (devLinkAllowed() && result.verifyLink) out.devLink = result.verifyLink;
      res.status(201).json(out);
    }),
  );

  r.post(
    "/auth/login",
    passwordLimit,
    handler(async (req, res) => {
      const body = parse(z.object({ email: emailField, password: z.string().min(1).max(PASSWORD_MAX) }), req.body);
      const result = await passwordLogin(body.email, body.password, sessionCookie(req));
      if (!result) throw new HttpError(401, "invalid_credentials", "Email or password is incorrect.");
      setSessionCookie(res, result.sessionToken);
      const out: AuthResponse = { user: toAccountUser(result.account) };
      res.json(out);
    }),
  );

  r.post(
    "/auth/request",
    linkLimit,
    handler(async (req, res) => {
      const body = parse(
        z.object({ email: emailField, name: z.string().trim().max(80).optional(), next: z.string().max(300).optional() }),
        req.body,
      );
      const result = await requestLoginLink(body.email, { name: body.name, next: body.next });
      if (result.status === "throttled") throw new HttpError(429, "rate_limited", "A link was just sent. Check your inbox, or try again in a minute.");
      const out: LoginLinkResponse = { ok: true };
      // Local convenience only: with no mail server, hand the link to the developer directly.
      if (devLinkAllowed()) out.devLink = result.link;
      res.json(out);
    }),
  );

  r.post(
    "/auth/verify",
    linkLimit,
    handler(async (req, res) => {
      const { token } = parse(z.object({ token: z.string().min(20).max(100) }), req.body);
      const result = await verifyLoginToken(token, sessionCookie(req));
      if (!result) throw new HttpError(400, "invalid_token", "This link is invalid, expired or already used. Request a new one.");
      setSessionCookie(res, result.sessionToken);
      const out: AuthResponse = { user: toAccountUser(result.account), created: result.created };
      res.json(out);
    }),
  );

  r.post(
    "/auth/logout",
    handler(async (req, res) => {
      await deleteSession(sessionCookie(req));
      clearSessionCookie(res);
      const out: MeResponse = { user: null };
      res.json(out);
    }),
  );

  r.get(
    "/me",
    handler(async (req, res) => {
      const account = await accountForSession(sessionCookie(req));
      if (!account && sessionCookie(req)) clearSessionCookie(res); // expired/revoked session
      const body: MeResponse = { user: account ? toAccountUser(account) : null };
      res.json(body);
    }),
  );

  r.patch(
    "/me",
    requireAccount(async (req, res, account) => {
      const patch = parse(
        z.object({ name: z.string().trim().max(80).nullable().optional(), newsletter: z.enum(NEWSLETTER_FREQUENCIES).optional() }),
        req.body,
      );
      const body: MeResponse = { user: toAccountUser(await updateAccount(account.id, patch)) };
      res.json(body);
    }),
  );

  r.put(
    "/me/password",
    passwordLimit,
    requireAccount(async (req, res, account) => {
      const { password } = parse(z.object({ password: passwordField }), req.body);
      const body: MeResponse = { user: toAccountUser(await setPassword(account.id, password, sessionCookie(req))) };
      res.json(body);
    }),
  );

  r.post(
    "/me/verify-email",
    linkLimit,
    requireAccount(async (_req, res, account) => {
      if (account.emailVerifiedAt) throw new HttpError(409, "already_verified", "Your email is already confirmed.");
      const result = await requestLoginLink(account.email, { purpose: "verify" });
      if (result.status === "throttled") throw new HttpError(429, "rate_limited", "A link was just sent. Check your inbox, or try again in a minute.");
      const out: LoginLinkResponse = { ok: true };
      if (devLinkAllowed()) out.devLink = result.link;
      res.json(out);
    }),
  );

  r.delete(
    "/me",
    requireAccount(async (_req, res, account) => {
      await deleteAccount(account.id);
      clearSessionCookie(res);
      res.json({ ok: true });
    }),
  );

  // Saved stories
  r.get(
    "/me/saved",
    requireAccount(async (_req, res, account) => {
      const body: SavedStoriesResponse = { items: await listSaved(account.id) };
      res.json(body);
    }),
  );
  r.put(
    "/me/saved/:id",
    requireAccount(async (req, res, account) => {
      const result = await saveStory(account.id, parse(uuid, req.params.id));
      if (result === "not_found") throw new HttpError(404, "not_found", "Story not found");
      if (result === "limit") throw new HttpError(409, "limit", "You've reached the saved-story limit. Remove some to save more.");
      res.json({ ok: true });
    }),
  );
  r.delete(
    "/me/saved/:id",
    requireAccount(async (req, res, account) => {
      await unsaveStory(account.id, parse(uuid, req.params.id));
      res.json({ ok: true });
    }),
  );

  // My sources
  r.get(
    "/me/sources",
    requireAccount(async (_req, res, account) => {
      const body: MySourcesResponse = { slugs: await getMySources(account.id) };
      res.json(body);
    }),
  );
  r.put(
    "/me/sources",
    requireAccount(async (req, res, account) => {
      const { slugs } = parse(z.object({ slugs: z.array(z.string().trim().min(1).max(80)).max(200) }), req.body);
      const body: MySourcesResponse = { slugs: await setMySources(account.id, slugs) };
      res.json(body);
    }),
  );

  // Alerts
  r.get(
    "/me/alerts",
    requireAccount(async (_req, res, account) => {
      const body: AlertsResponse = { alerts: await listAlerts(account.id) };
      res.json(body);
    }),
  );
  r.post(
    "/me/alerts",
    requireAccount(async (req, res, account) => {
      const b = parse(z.object({ query: z.string().trim().min(2).max(80), category: z.enum(CATEGORY_IDS).nullable().optional() }), req.body);
      const alert = await createAlert(account.id, b.query, b.category ?? null);
      if (alert === "limit") throw new HttpError(409, "limit", `You can have up to ${MAX_ALERTS} alerts.`);
      res.status(201).json({ alert });
    }),
  );
  r.patch(
    "/me/alerts/:id",
    requireAccount(async (req, res, account) => {
      const b = parse(z.object({ enabled: z.boolean().optional() }), req.body);
      const alert = await updateAlert(account.id, parse(uuid, req.params.id), b);
      if (!alert) throw new HttpError(404, "not_found", "Alert not found");
      res.json({ alert });
    }),
  );
  r.delete(
    "/me/alerts/:id",
    requireAccount(async (req, res, account) => {
      if (!(await deleteAlert(account.id, parse(uuid, req.params.id)))) throw new HttpError(404, "not_found", "Alert not found");
      res.json({ ok: true });
    }),
  );

  r.post(
    "/unsubscribe",
    linkLimit,
    handler(async (req, res) => {
      const { token } = parse(z.object({ token: z.string().min(20).max(100) }), req.body);
      if (!(await unsubscribe(token))) throw new HttpError(400, "invalid_token", "This unsubscribe link is invalid.");
      res.json({ ok: true });
    }),
  );

  return r;
}
