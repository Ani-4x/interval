import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { and, eq, gt, lte } from "drizzle-orm";
import { Router, type Request } from "express";
import { z } from "zod";
import { env } from "../config/env";
import { getDb, persistDb } from "../db/client";
import { accounts, sessions } from "../db/schema";
import { rateLimit } from "./rate-limit";
import { HttpError } from "./routes";

const cookieName = "interval_session";
const sessionLifetime = 30 * 24 * 60 * 60 * 1000;
const dummySalt = randomBytes(16).toString("hex");
const publicAccount = { id: accounts.id, email: accounts.email };
const credentialsSchema = z.object({
  email: z.string().trim().toLowerCase().max(254).pipe(z.email()),
  password: z.string().min(12).max(128),
});

function hashPassword(password: string, salt: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, 64, { N: 65536, maxmem: 96 * 1024 * 1024 }, (error, key) => {
      if (error) reject(error);
      else resolve(key);
    });
  });
}

function tokenHash(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function sessionToken(req: Request): string | undefined {
  return req.headers.cookie?.match(/(?:^|;\s*)interval_session=([a-f0-9]{64})(?:;|$)/)?.[1];
}

function cookieOptions(req: Request) {
  return { httpOnly: true, sameSite: "lax" as const, secure: req.secure || env.NODE_ENV === "production", path: "/" };
}

export function authRouter(): Router {
  const router = Router();
  const limit = rateLimit({ name: "auth", limit: 15, windowMs: 15 * 60_000 });

  router.use((req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    // Require a same-origin fetch for browser mutations. HTML forms cannot send this header.
    if (req.method === "POST" &&
        (req.get("X-Interval-Auth") !== "1" || ![undefined, "same-origin"].includes(req.get("Sec-Fetch-Site")))) {
      throw new HttpError(403, "forbidden", "This account request must come from Interval.");
    }
    next();
  });

  router.post(["/signup", "/login"], limit, async (req, res) => {
    const signup = req.path === "/signup";
    const parsed = credentialsSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new HttpError(400, "invalid_credentials", "Enter a valid email and a password between 12 and 128 characters.");
    }
    const { email, password } = parsed.data;
    const db = await getDb();
    const token = randomBytes(32).toString("hex");
    const previousToken = sessionToken(req);
    const now = new Date();
    const newSession = { tokenHash: tokenHash(token), expiresAt: new Date(now.getTime() + sessionLifetime) };

    const salt = signup ? randomBytes(16).toString("hex") : dummySalt;
    const [existing] = signup ? [] : await db.select().from(accounts).where(eq(accounts.email, email));
    const [storedSalt, storedHash] = existing?.passwordHash.split(".") ?? [];
    const hash = await hashPassword(password, storedSalt ?? salt);
    if (!signup && (!storedHash || !timingSafeEqual(hash, Buffer.from(storedHash, "hex")))) {
      throw new HttpError(401, "invalid_credentials", "Email or password is incorrect.");
    }

    const user = await db.transaction(async (tx) => {
      let user = existing && { id: existing.id, email: existing.email };
      if (signup) {
        [user] = await tx.insert(accounts)
          .values({ email, passwordHash: `${salt}.${hash.toString("hex")}` })
          .onConflictDoNothing({ target: accounts.email })
          .returning(publicAccount);
      }
      if (!user) throw new HttpError(409, "email_in_use", "This email already has an account. Sign in instead.");
      await tx.delete(sessions).where(lte(sessions.expiresAt, now));
      if (previousToken) await tx.delete(sessions).where(eq(sessions.tokenHash, tokenHash(previousToken)));
      await tx.insert(sessions).values({ ...newSession, accountId: user.id });
      return user;
    });
    await persistDb();
    res.cookie(cookieName, token, { ...cookieOptions(req), maxAge: sessionLifetime });
    res.status(signup ? 201 : 200).json({ user });
  });

  router.get("/session", async (req, res) => {
    const token = sessionToken(req);
    if (!token) {
      res.json({ user: null });
      return;
    }
    const db = await getDb();
    const [user] = await db.select(publicAccount).from(sessions)
      .innerJoin(accounts, eq(sessions.accountId, accounts.id))
      .where(and(eq(sessions.tokenHash, tokenHash(token)), gt(sessions.expiresAt, new Date())));
    res.json({ user: user ?? null });
  });

  router.post("/logout", async (req, res) => {
    const token = sessionToken(req);
    if (token) {
      const db = await getDb();
      await db.delete(sessions).where(eq(sessions.tokenHash, tokenHash(token)));
      await persistDb();
    }
    res.clearCookie(cookieName, cookieOptions(req)).json({ user: null });
  });

  return router;
}
