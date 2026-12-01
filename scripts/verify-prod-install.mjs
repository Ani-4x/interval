#!/usr/bin/env node
// Verifies that the built apps run from a production-only install (no devDependencies: no tsx,
// TypeScript, tsup or vitest).
//
//   pnpm build && node scripts/verify-prod-install.mjs [workDir]
//
// 1. Copies only manifests + build outputs (apps/server/dist + drizzle, apps/web/.next) to workDir.
// 2. Runs `pnpm install --prod --frozen-lockfile` there.
// 3. Starts the API (in-memory database, seeded demo data so a story exists) and the web app, then checks:
//    readiness (migrations applied), the /api proxy, a server-rendered story page with metadata,
//    404s for unknown stories, robots.txt and sitemap.xml.
// No external network calls are made (ingestion is disabled).
import { execSync, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const work = path.resolve(process.argv[2] ?? path.join(os.tmpdir(), "interval-prod-check"));

// ── 1. Production-only copy ──
fs.rmSync(work, { recursive: true, force: true });
const copy = (rel, filter) => fs.cpSync(path.join(repo, rel), path.join(work, rel), { recursive: true, filter });
for (const f of ["package.json", "pnpm-lock.yaml", "pnpm-workspace.yaml", "packages/shared/package.json", "packages/shared/src"]) copy(f);
for (const f of ["package.json", "dist", "drizzle", "scripts"]) copy(`apps/server/${f}`);
for (const f of ["package.json", "next.config.ts", "public"]) copy(`apps/web/${f}`);
if (!fs.existsSync(path.join(repo, "apps/server/dist/index.js")) || !fs.existsSync(path.join(repo, "apps/web/.next/BUILD_ID"))) {
  console.error("✗ Build outputs missing — run `pnpm build` first.");
  process.exit(1);
}
const skip = new Set([path.join(repo, "apps/web/.next/dev"), path.join(repo, "apps/web/.next/cache")]);
copy("apps/web/.next", (src) => ![...skip].some((s) => src === s || src.startsWith(s + path.sep)));
console.log(`• production copy at ${work}`);

// ── 2. Production-only install ──
execSync("pnpm install --prod --frozen-lockfile", { cwd: work, stdio: "inherit" });
for (const dev of ["tsx", "typescript", "tsup", "vitest"]) {
  if (fs.existsSync(path.join(work, "apps/server/node_modules", dev))) {
    console.error(`✗ devDependency ${dev} present in a production install`);
    process.exit(1);
  }
}
console.log("✓ production install has no devDependencies");

// ── 3. Run both apps and check ──
const API_PORT = 4500 + Math.floor(Math.random() * 400);
const WEB_PORT = API_PORT + 1000;
const procs = [];
const logs = { api: "", web: "" };
function start(name, cwd, args, env) {
  const p = spawn(process.execPath, args, { cwd, env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"] });
  p.stdout.on("data", (d) => (logs[name] += d));
  p.stderr.on("data", (d) => (logs[name] += d));
  procs.push(p);
}
async function waitFor(url, ms = 90_000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try {
      if ((await fetch(url)).status < 500) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`timed out waiting for ${url}`);
}
let failed = false;
const check = (name, ok, detail = "") => {
  if (!ok) failed = true;
  console.log(`${ok ? "✓" : "✗"} ${name}${detail ? ` — ${detail}` : ""}`);
};

try {
  start("api", path.join(work, "apps/server"), ["dist/index.js"], {
    NODE_ENV: "production", PORT: String(API_PORT), HOST: "127.0.0.1", DATABASE_URL: "", PGLITE_SNAPSHOT: "memory",
    INGEST_ENABLED: "false", DEMO_DATA: "auto", SEED_DEMO_ON_EMPTY: "true", LLM_PROVIDER: "none", EMBEDDING_PROVIDER: "hash",
  });
  await waitFor(`http://127.0.0.1:${API_PORT}/api/ready`);
  const ready = await (await fetch(`http://127.0.0.1:${API_PORT}/api/ready`)).json();
  check("API ready (database + migrations)", ready.ok === true, JSON.stringify(ready.checks));

  start("web", path.join(work, "apps/web"), ["node_modules/next/dist/bin/next", "start", "--port", String(WEB_PORT)], {
    NODE_ENV: "production", API_URL: `http://127.0.0.1:${API_PORT}`,
  });
  const web = `http://127.0.0.1:${WEB_PORT}`;
  await waitFor(web);
  check("web: GET /", (await fetch(web)).status === 200);
  const stories = await fetch(`${web}/api/stories?range=90d&limit=1`);
  const list = stories.ok ? await stories.json() : { items: [] };
  check("web: /api proxy reaches the API (runtime API_URL)", stories.status === 200 && list.items.length === 1);
  const story = list.items[0];
  if (story) {
    const res = await fetch(`${web}/story/${story.id}`);
    const html = await res.text();
    check("web: story page server-rendered with metadata", res.status === 200 && html.includes('property="og:title"') && html.includes('rel="canonical"'));
    check("web: demo story is noindex", /<meta name="robots" content="noindex, nofollow"/.test(html));
  }
  check("web: unknown story → 404", (await fetch(`${web}/story/00000000-0000-4000-8000-000000000000`)).status === 404);
  check("web: robots.txt", (await fetch(`${web}/robots.txt`)).status === 200);
  check("web: sitemap.xml", (await fetch(`${web}/sitemap.xml`)).status === 200);
} catch (err) {
  failed = true;
  console.error(`✗ ${err.message}\n--- api ---\n${logs.api.slice(-3000)}\n--- web ---\n${logs.web.slice(-3000)}`);
} finally {
  for (const p of procs) p.kill("SIGKILL");
}
process.exit(failed ? 1 : 0);
