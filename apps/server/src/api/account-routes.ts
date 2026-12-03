import { Router, type NextFunction, type Request, type Response } from "express";
import { z } from "zod";
import {
  CATEGORY_IDS,
  NEWSLETTER_FREQUENCIES,
  type AlertsResponse,
  type LoginLinkResponse,
  type MeResponse,
  type MySourcesResponse,
  type SavedStoriesResponse,
} from "@interval/shared";
import { env } from "../config/env";
import type { UserRow } from "../db/schema";
import { mailConfigured } from "../lib/mailer";
import {
  SESSION_COOKIE,
  deleteSession,
  deleteUser,
  requestLoginLink,
  toAccountUser,
  unsubscribe,
  updateUser,
  userForSession,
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

/** Header every state-changing request must carry. Cross-site pages can't set it without a CORS preflight. */
export const CSRF_HEADER = "x-interval-client";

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

const secureCookies = () => env.APP_URL.startsWith("https://");

function setSessionCookie(res: Response, token: string) {
  const parts = [
    `${SESSION_COOKIE}=${encodeURIComponent(token)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${env.SESSION_DAYS * 86_400}`,
  ];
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

function csrf(req: Request, _res: Response, next: NextFunction) {
  if (req.method !== "GET" && req.method !== "HEAD" && req.get(CSRF_HEADER) !== "1") {
    next(new HttpError(403, "csrf", "Missing client header"));
    return;
  }
  next();
}

async function currentUser(req: Request): Promise<UserRow | null> {
  return userForSession(readCookie(req, SESSION_COOKIE));
}

function requireUser(fn: (req: Request, res: Response, user: UserRow) => Promise<unknown>) {
  return handler(async (req, res) => {
    const user = await currentUser(req);
    if (!user) throw new HttpError(401, "unauthorized", "Sign in to use this feature");
    await fn(req, res, user);
  });
}

const uuid = z.uuid();

/** /api/auth/*, /api/me/* and /api/unsubscribe. Every response is private and uncached. */
export function accountRouter(): Router {
  const r = Router();
  r.use(["/auth", "/me", "/unsubscribe"], noStore, csrf);

  const authLimit = rateLimit({ name: "auth", limit: env.RATE_LIMIT_AUTH_PER_MIN });

  r.post(
    "/auth/request",
    authLimit,
    handler(async (req, res) => {
      const body = parse(
        z.object({
          email: z.email().max(254),
          name: z.string().trim().max(80).optional(),
          next: z.string().max(300).optional(),
        }),
        req.body,
      );
      const result = await requestLoginLink(body.email, { name: body.name, next: body.next });
      if (result.status === "throttled") throw new HttpError(429, "rate_limited", "A link was just sent. Check your inbox, or try again in a minute.");
      const out: LoginLinkResponse = { ok: true };
      // Local convenience only: with no mail server, hand the link to the developer directly.
      if (env.NODE_ENV === "development" && !mailConfigured()) out.devLink = result.link;
      res.json(out);
    }),
  );

  r.post(
    "/auth/verify",
    authLimit,
    handler(async (req, res) => {
      const { token } = parse(z.object({ token: z.string().min(20).max(100) }), req.body);
      const result = await verifyLoginToken(token);
      if (!result) throw new HttpError(400, "invalid_token", "This sign-in link is invalid, expired or already used. Request a new one.");
      setSessionCookie(res, result.sessionToken);
      res.json({ user: toAccountUser(result.user), created: result.created });
    }),
  );

  r.post(
    "/auth/logout",
    handler(async (req, res) => {
      await deleteSession(readCookie(req, SESSION_COOKIE));
      clearSessionCookie(res);
      res.json({ ok: true });
    }),
  );

  r.get(
    "/me",
    handler(async (req, res) => {
      const user = await currentUser(req);
      if (!user && readCookie(req, SESSION_COOKIE)) clearSessionCookie(res); // expired/revoked session
      const body: MeResponse = { user: user ? toAccountUser(user) : null };
      res.json(body);
    }),
  );

  r.patch(
    "/me",
    requireUser(async (req, res, user) => {
      const patch = parse(
        z.object({ name: z.string().trim().max(80).nullable().optional(), newsletter: z.enum(NEWSLETTER_FREQUENCIES).optional() }),
        req.body,
      );
      const updated = await updateUser(user.id, patch);
      const body: MeResponse = { user: toAccountUser(updated) };
      res.json(body);
    }),
  );

  r.delete(
    "/me",
    requireUser(async (_req, res, user) => {
      await deleteUser(user.id);
      clearSessionCookie(res);
      res.json({ ok: true });
    }),
  );

  // Saved stories
  r.get(
    "/me/saved",
    requireUser(async (_req, res, user) => {
      const body: SavedStoriesResponse = { items: await listSaved(user.id) };
      res.json(body);
    }),
  );
  r.put(
    "/me/saved/:id",
    requireUser(async (req, res, user) => {
      const result = await saveStory(user.id, parse(uuid, req.params.id));
      if (result === "not_found") throw new HttpError(404, "not_found", "Story not found");
      if (result === "limit") throw new HttpError(409, "limit", "You've reached the saved-story limit. Remove some to save more.");
      res.json({ ok: true });
    }),
  );
  r.delete(
    "/me/saved/:id",
    requireUser(async (req, res, user) => {
      await unsaveStory(user.id, parse(uuid, req.params.id));
      res.json({ ok: true });
    }),
  );

  // My sources
  r.get(
    "/me/sources",
    requireUser(async (_req, res, user) => {
      const body: MySourcesResponse = { slugs: await getMySources(user.id) };
      res.json(body);
    }),
  );
  r.put(
    "/me/sources",
    requireUser(async (req, res, user) => {
      const { slugs } = parse(z.object({ slugs: z.array(z.string().trim().min(1).max(80)).max(200) }), req.body);
      const body: MySourcesResponse = { slugs: await setMySources(user.id, slugs) };
      res.json(body);
    }),
  );

  // Alerts
  r.get(
    "/me/alerts",
    requireUser(async (_req, res, user) => {
      const body: AlertsResponse = { alerts: await listAlerts(user.id) };
      res.json(body);
    }),
  );
  r.post(
    "/me/alerts",
    requireUser(async (req, res, user) => {
      const b = parse(z.object({ query: z.string().trim().min(2).max(80), category: z.enum(CATEGORY_IDS).nullable().optional() }), req.body);
      const alert = await createAlert(user.id, b.query, b.category ?? null);
      if (alert === "limit") throw new HttpError(409, "limit", `You can have up to ${MAX_ALERTS} alerts.`);
      res.status(201).json({ alert });
    }),
  );
  r.patch(
    "/me/alerts/:id",
    requireUser(async (req, res, user) => {
      const b = parse(z.object({ enabled: z.boolean().optional() }), req.body);
      const alert = await updateAlert(user.id, parse(uuid, req.params.id), b);
      if (!alert) throw new HttpError(404, "not_found", "Alert not found");
      res.json({ alert });
    }),
  );
  r.delete(
    "/me/alerts/:id",
    requireUser(async (req, res, user) => {
      if (!(await deleteAlert(user.id, parse(uuid, req.params.id)))) throw new HttpError(404, "not_found", "Alert not found");
      res.json({ ok: true });
    }),
  );

  r.post(
    "/unsubscribe",
    authLimit,
    handler(async (req, res) => {
      const { token } = parse(z.object({ token: z.string().min(20).max(100) }), req.body);
      if (!(await unsubscribe(token))) throw new HttpError(400, "invalid_token", "This unsubscribe link is invalid.");
      res.json({ ok: true });
    }),
  );

  return r;
}
