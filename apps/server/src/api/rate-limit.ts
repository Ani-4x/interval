import { timingSafeEqual } from "node:crypto";
import { isIP } from "node:net";
import type { NextFunction, Request, Response } from "express";
import type { ApiErrorBody } from "@interval/shared";

export interface RateLimitOptions {
  /** Requests allowed per window per client IP; 0 disables the limiter. */
  limit: number;
  windowMs?: number;
  /** Separate buckets per limiter. */
  name: string;
}

/**
 * Small fixed-window, per-client-IP rate limiter (in memory, per process). Client IPs come from
 * `req.ip`, which honours the TRUST_PROXY setting, so it limits real visitors behind the reverse proxy
 * and Next.js rewrites rather than the proxy itself.
 */
export function rateLimit({ limit, windowMs = 60_000, name }: RateLimitOptions) {
  const hits = new Map<string, { count: number; reset: number }>();
  const sweep = setInterval(() => {
    const now = Date.now();
    for (const [key, v] of hits) if (v.reset <= now) hits.delete(key);
  }, windowMs);
  sweep.unref();

  return (req: Request, res: Response, next: NextFunction) => {
    if (limit <= 0) return next();
    const now = Date.now();
    const key = req.ip ?? req.socket.remoteAddress ?? "unknown";
    let entry = hits.get(key);
    if (!entry || entry.reset <= now) {
      entry = { count: 0, reset: now + windowMs };
      hits.set(key, entry);
    }
    entry.count++;
    const remaining = Math.max(0, limit - entry.count);
    const resetSec = Math.ceil((entry.reset - now) / 1000);
    res.setHeader("RateLimit-Policy", `${limit};w=${Math.round(windowMs / 1000)};name="${name}"`);
    res.setHeader("RateLimit", `limit=${limit}, remaining=${remaining}, reset=${resetSec}`);
    if (entry.count > limit) {
      res.setHeader("Retry-After", String(resetSec));
      const body: ApiErrorBody = { error: { code: "rate_limited", message: "Too many requests, please slow down." } };
      res.status(429).json(body);
      return;
    }
    next();
  };
}

/** Parses TRUST_PROXY into the value Express expects. */
export function parseTrustProxy(value: string): boolean | number | string {
  const v = value.trim();
  if (v === "" || v === "false" || v === "0") return false;
  if (v === "true") return true;
  if (/^\d+$/.test(v)) return Number(v);
  return v;
}

export const PROXY_SECRET_HEADER = "x-interval-proxy-secret";
export const CLIENT_IP_HEADER = "x-interval-client-ip";

/**
 * Takes the client IP from the web app's /api proxy when the request carries the shared PROXY_SECRET.
 * For hosts where the number of proxies in front of the API is unknown (Vercel → Render), so TRUST_PROXY
 * cannot be set reliably. Without the secret (or with a wrong one) the headers are ignored and `req.ip`
 * keeps following TRUST_PROXY.
 */
export function proxyClientIp(secret: string | undefined) {
  const expected = secret ? Buffer.from(secret) : null;
  return (req: Request, _res: Response, next: NextFunction) => {
    if (expected) {
      const given = Buffer.from(req.get(PROXY_SECRET_HEADER) ?? "");
      const ip = req.get(CLIENT_IP_HEADER)?.trim();
      if (given.length === expected.length && timingSafeEqual(given, expected) && ip && isIP(ip)) {
        Object.defineProperty(req, "ip", { value: ip, configurable: true, enumerable: true });
      }
    }
    next();
  };
}
