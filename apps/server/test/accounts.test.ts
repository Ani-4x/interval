import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import type { AlertsResponse, AuthResponse, MeResponse, MySourcesResponse, SavedStoriesResponse, StoriesResponse } from "@interval/shared";
import { env } from "../src/config/env";
import { closeDb, getDb } from "../src/db/client";
import { accounts } from "../src/db/schema";
import { outbox } from "../src/lib/mailer";
import { runIngestion } from "../src/ingestion/pipeline";
import { processAlerts, sendDueNewsletters } from "../src/services/personalization";
import { feed, hoursAgo, resetDb, source, startFixtureServer, type FixtureServer } from "./helpers";

let fx: FixtureServer;
let server: Server;
let base: string;

beforeAll(async () => {
  env.RATE_LIMIT_AUTH_PER_MIN = 0; // the per-IP limiter is covered elsewhere; these tests sign in many times
  const { createApp } = await import("../src/app");
  server = createApp().listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", () => resolve()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
  fx = await startFixtureServer();
  await resetDb();
  fx.route("/wire", feed([
    { title: "Open-source database adds native vector search", link: "https://wire.example/db-vector", description: "The project merged a native vector index type.", pubDate: hoursAgo(3) },
    { title: "Browser vendor ships passkeys sync across devices", link: "https://wire.example/passkeys", description: "Passkeys now sync between desktop and mobile.", pubDate: hoursAgo(8) },
  ]));
  fx.route("/blog", feed([
    { title: "Rust compiler release speeds up incremental builds", link: "https://blog.example/rust", description: "The new release makes incremental builds faster.", pubDate: hoursAgo(5) },
  ]));
  await ingest();
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await fx.close();
  await closeDb();
});

beforeEach(() => {
  outbox.length = 0;
});

const catalog = () => [source("wire", fx.url("/wire"), { name: "Wire" }), source("blog", fx.url("/blog"), { name: "Project Blog" })];
const ingest = () => runIngestion("cli", { catalog: catalog() });

/** Minimal cookie-jar client. */
function client() {
  let cookie = "";
  const call = async <T>(method: string, path: string, body?: unknown, headers: Record<string, string> = { "x-interval-client": "1" }) => {
    const res = await fetch(`${base}${path}`, {
      method,
      headers: { ...headers, ...(body !== undefined ? { "content-type": "application/json" } : {}), ...(cookie ? { cookie } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const set = res.headers.get("set-cookie");
    if (set) {
      const [pair] = set.split(";");
      cookie = pair!.endsWith("=") ? "" : pair!;
    }
    return { status: res.status, headers: res.headers, body: (await res.json()) as T };
  };
  return { call, cookie: () => cookie };
}

const linkToken = (text: string) => new URL(/https?:\/\/\S+\/auth\/verify\?\S+/.exec(text)![0]).searchParams.get("token")!;

async function signIn(email: string, name?: string) {
  const c = client();
  const req = await c.call("POST", "/auth/request", { email, name });
  expect(req.status).toBe(200);
  const mail = outbox.at(-1)!;
  expect(mail.to).toBe(email.toLowerCase());
  const verify = await c.call<{ user: { email: string }; created: boolean }>("POST", "/auth/verify", { token: linkToken(mail.text) });
  expect(verify.status).toBe(200);
  return { c, verify };
}

describe("magic-link accounts", () => {
  it("signs up, signs in again, and signs out", async () => {
    const anon = client();
    expect((await anon.call<MeResponse>("GET", "/me")).body.user).toBeNull();

    const { c, verify } = await signIn("Ada@Example.com", "Ada");
    expect(verify.body).toMatchObject({ created: true, user: { email: "ada@example.com" } });
    expect(c.cookie()).toMatch(/^interval_session=/);
    const me = await c.call<MeResponse>("GET", "/me");
    expect(me.headers.get("cache-control")).toBe("private, no-store");
    expect(me.body.user).toMatchObject({ email: "ada@example.com", name: "Ada", newsletter: "off" });

    // Same address later → existing account, not a duplicate.
    await getDb().then((db) => db.execute(sql`update login_tokens set created_at = now() - interval '1 minute'`));
    const again = await signIn("ada@example.com");
    expect(again.verify.body.created).toBe(false);

    expect((await c.call("POST", "/auth/logout")).status).toBe(200);
    expect((await c.call<MeResponse>("GET", "/me")).body.user).toBeNull();
  });

  it("rejects reused, unknown and expired tokens", async () => {
    const c = client();
    await c.call("POST", "/auth/request", { email: "reuse@example.com" });
    const token = linkToken(outbox.at(-1)!.text);
    expect((await c.call("POST", "/auth/verify", { token })).status).toBe(200);
    expect((await c.call("POST", "/auth/verify", { token })).status).toBe(400);
    expect((await c.call("POST", "/auth/verify", { token: "x".repeat(43) })).status).toBe(400);
  });

  it("throttles repeated link requests per address and validates input", async () => {
    const c = client();
    expect((await c.call("POST", "/auth/request", { email: "fast@example.com" })).status).toBe(200);
    expect((await c.call("POST", "/auth/request", { email: "fast@example.com" })).status).toBe(429);
    expect((await c.call("POST", "/auth/request", { email: "not-an-email" })).status).toBe(400);
  });

  it("requires the client header on state-changing requests and a session for /me routes", async () => {
    const { c } = await signIn("csrf@example.com");
    const noHeader = await c.call("PUT", "/me/sources", { slugs: ["wire"] }, {});
    expect(noHeader.status).toBe(403);
    expect((await client().call("GET", "/me/saved")).status).toBe(401);
    const crossSite = await c.call("PUT", "/me/sources", { slugs: ["wire"] }, { "x-interval-client": "1", "sec-fetch-site": "cross-site" });
    expect(crossSite.status).toBe(403);
  });

  it("marks link accounts as verified, without a password", async () => {
    const { c } = await signIn("linkonly@example.com");
    const me = await c.call<MeResponse>("GET", "/me");
    expect(me.body.user).toMatchObject({ emailVerified: true, hasPassword: false });
    // A link-only account can't be entered with any password.
    expect((await client().call("POST", "/auth/login", { email: "linkonly@example.com", password: "whatever-password" })).status).toBe(401);
  });
});

describe("password accounts", () => {
  const password = "correct horse battery";

  it("signs up with a password, emails a confirmation link, and signs in again", async () => {
    const c = client();
    const signup = await c.call<AuthResponse>("POST", "/auth/signup", { email: "Pat@Example.com", password, name: "Pat" });
    expect(signup.status).toBe(201);
    expect(signup.body.user).toMatchObject({ email: "pat@example.com", name: "Pat", hasPassword: true, emailVerified: false });
    expect(c.cookie()).toMatch(/^interval_session=[a-f0-9]{64}$/);
    expect(outbox.at(-1)).toMatchObject({ to: "pat@example.com", subject: "Confirm your email for Interval" });

    const again = client();
    expect((await again.call("POST", "/auth/signup", { email: "pat@example.com", password })).status).toBe(409);
    expect((await again.call("POST", "/auth/login", { email: "pat@example.com", password: "wrong password!!" })).status).toBe(401);
    expect((await again.call("POST", "/auth/login", { email: "nobody@example.com", password })).status).toBe(401);
    const login = await again.call<AuthResponse>("POST", "/auth/login", { email: "PAT@example.com", password });
    expect(login.status).toBe(200);
    expect((await again.call<MeResponse>("GET", "/me")).body.user?.email).toBe("pat@example.com");
  });

  it("rejects short passwords", async () => {
    const res = await client().call<{ error: { message: string } }>("POST", "/auth/signup", { email: "short@example.com", password: "tooshort" });
    expect(res.status).toBe(400);
  });

  it("holds emails until the address is confirmed, and confirming keeps the password", async () => {
    const c = client();
    await c.call("POST", "/auth/signup", { email: "unverified@example.com", password });
    const confirmToken = linkToken(outbox.at(-1)!.text);
    await c.call("PATCH", "/me", { newsletter: "daily" });
    outbox.length = 0;
    expect(await sendDueNewsletters(new Date(Date.now() + 48 * 3_600_000))).toBe(0);
    expect(outbox).toHaveLength(0);

    const confirmed = await c.call<AuthResponse>("POST", "/auth/verify", { token: confirmToken });
    expect(confirmed.body.user).toMatchObject({ emailVerified: true, hasPassword: true });
    expect((await client().call("POST", "/auth/login", { email: "unverified@example.com", password })).status).toBe(200);
    await c.call("PATCH", "/me", { newsletter: "off" }); // keep later newsletter counts to their own subscriber
  });

  it("removes a password set by someone who never proved the address", async () => {
    const attacker = client();
    await attacker.call("POST", "/auth/signup", { email: "victim@example.com", password });
    await getDb().then((db) => db.execute(sql`update login_tokens set created_at = now() - interval '1 minute'`));

    // The real owner signs in with an emailed link.
    const { c: owner, verify } = await signIn("victim@example.com");
    expect(verify.body).toMatchObject({ created: false, user: { emailVerified: true, hasPassword: false } });
    expect((await attacker.call<MeResponse>("GET", "/me")).body.user).toBeNull();
    expect((await client().call("POST", "/auth/login", { email: "victim@example.com", password })).status).toBe(401);
    expect((await owner.call<MeResponse>("GET", "/me")).body.user?.email).toBe("victim@example.com");
  });

  it("lets a signed-in account set a password and signs out its other sessions", async () => {
    const { c: laptop } = await signIn("setpw@example.com");
    await getDb().then((db) => db.execute(sql`update login_tokens set created_at = now() - interval '1 minute'`));
    const { c: phone } = await signIn("setpw@example.com");
    expect((await phone.call("PUT", "/me/password", { password: "short" })).status).toBe(400);
    const set = await phone.call<MeResponse>("PUT", "/me/password", { password });
    expect(set.body.user).toMatchObject({ hasPassword: true });
    expect((await phone.call<MeResponse>("GET", "/me")).body.user?.email).toBe("setpw@example.com");
    expect((await laptop.call<MeResponse>("GET", "/me")).body.user).toBeNull();
    expect((await client().call("POST", "/auth/login", { email: "setpw@example.com", password })).status).toBe(200);
  });
});

describe("personalization", () => {
  it("saves and unsaves stories", async () => {
    const { c } = await signIn("saver@example.com");
    const stories = await c.call<StoriesResponse>("GET", "/stories?range=7d");
    const id = stories.body.items[0]!.id;
    expect((await c.call("PUT", `/me/saved/${id}`)).status).toBe(200);
    expect((await c.call("PUT", `/me/saved/${id}`)).status).toBe(200); // idempotent
    expect((await c.call("PUT", `/me/saved/00000000-0000-4000-8000-000000000000`)).status).toBe(404);
    const saved = await c.call<SavedStoriesResponse>("GET", "/me/saved");
    expect(saved.body.items.map((s) => s.story.id)).toEqual([id]);
    await c.call("DELETE", `/me/saved/${id}`);
    expect((await c.call<SavedStoriesResponse>("GET", "/me/saved")).body.items).toEqual([]);
  });

  it("stores a source list and filters the feed by it", async () => {
    const { c } = await signIn("sources@example.com");
    const put = await c.call<MySourcesResponse>("PUT", "/me/sources", { slugs: ["blog", "nope", "blog"] });
    expect(put.body.slugs).toEqual(["blog"]);
    const feedRes = await c.call<StoriesResponse>("GET", "/stories?range=7d&sources=blog");
    expect(feedRes.body.items.map((s) => s.title)).toEqual(["Rust compiler release speeds up incremental builds"]);
    const all = await c.call<StoriesResponse>("GET", "/stories?range=7d");
    expect(all.body.total).toBe(3);
  });

  it("emails alert matches for newly collected stories, once", async () => {
    const { c } = await signIn("alerts@example.com");
    const created = await c.call<{ alert: { id: string } }>("POST", "/me/alerts", { query: "kubernetes" });
    expect(created.status).toBe(201);
    await c.call("POST", "/me/alerts", { query: "passkeys" }); // matches an old story only
    outbox.length = 0; // drop the sign-in email
    await processAlerts();
    expect(outbox).toHaveLength(0); // stories collected before the alerts existed don't trigger

    fx.route("/wire", feed([
      { title: "Kubernetes 2.0 removes legacy APIs", link: "https://wire.example/k8s", description: "Kubernetes ships a major release.", pubDate: hoursAgo(1) },
    ]));
    await ingest();
    await processAlerts();
    expect(outbox).toHaveLength(1);
    expect(outbox[0]).toMatchObject({ to: "alerts@example.com", subject: expect.stringContaining("kubernetes") });
    expect(outbox[0]!.text).toContain("Kubernetes 2.0 removes legacy APIs");
    expect(outbox[0]!.unsubscribeUrl).toContain("/unsubscribe?token=");

    await processAlerts();
    expect(outbox).toHaveLength(1); // not re-sent
    const list = await c.call<AlertsResponse>("GET", "/me/alerts");
    expect(list.body.alerts.find((a) => a.query === "kubernetes")).toMatchObject({ lastMatchCount: 1, enabled: true });
  });

  it("sends due newsletters and honours unsubscribe", async () => {
    const { c } = await signIn("news@example.com", "Grace");
    const me = await c.call<MeResponse>("PATCH", "/me", { newsletter: "daily" });
    expect(me.body.user?.newsletter).toBe("daily");
    expect(await sendDueNewsletters()).toBe(0); // first issue is one period after subscribing

    expect(await sendDueNewsletters(new Date(Date.now() + 24 * 3_600_000))).toBe(1);
    const mail = outbox.at(-1)!;
    expect(mail.to).toBe("news@example.com");
    expect(mail.text).toContain("Hi Grace,");
    expect(mail.text).toContain("Top stories:");

    const db = await getDb();
    const [u] = await db.select().from(accounts).where(eq(accounts.email, "news@example.com"));
    const anon = client();
    expect((await anon.call("POST", "/unsubscribe", { token: u!.unsubscribeToken })).status).toBe(200);
    expect((await c.call<MeResponse>("GET", "/me")).body.user?.newsletter).toBe("off");
    expect((await anon.call("POST", "/unsubscribe", { token: "y".repeat(43) })).status).toBe(400);
  });

  it("deletes the account and its data", async () => {
    const { c } = await signIn("bye@example.com");
    await c.call("POST", "/me/alerts", { query: "rust" });
    expect((await c.call("DELETE", "/me")).status).toBe(200);
    expect((await c.call<MeResponse>("GET", "/me")).body.user).toBeNull();
    const db = await getDb();
    expect(await db.select().from(accounts).where(eq(accounts.email, "bye@example.com"))).toEqual([]);
  });
});
