#!/usr/bin/env node
// Smoke check for the production server build.
//
//   node scripts/smoke.mjs [serverDir]
//
// Starts `node <serverDir>/dist/index.js` (default: this package) with a throwaway in-memory database
// (or DATABASE_URL if set), waits for /api/ready (database reachable + every migration applied), checks
// /api/health and /api/status, then stops it with SIGTERM. Exits non-zero on any failure.
// Use it against a production-only install, e.g. the output of
//   pnpm --filter @interval/server deploy --prod --legacy <dir>
import { spawn } from "node:child_process";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const dir = path.resolve(process.argv[2] ?? path.join(here, ".."));
const entry = path.join(dir, "dist", "index.js");

const port = await new Promise((resolve) => {
  const s = net.createServer().listen(0, "127.0.0.1", () => {
    const p = s.address().port;
    s.close(() => resolve(p));
  });
});
const base = `http://127.0.0.1:${port}/api`;

const child = spawn(process.execPath, [entry], {
  cwd: dir,
  env: {
    ...process.env,
    NODE_ENV: "production",
    PORT: String(port),
    HOST: "127.0.0.1",
    PGLITE_SNAPSHOT: process.env.DATABASE_URL ? (process.env.PGLITE_SNAPSHOT ?? "memory") : "memory",
    INGEST_ENABLED: "false",
    DEMO_DATA: "never",
    LLM_PROVIDER: "none",
    EMBEDDING_PROVIDER: "hash",
  },
  stdio: ["ignore", "pipe", "pipe"],
});
let output = "";
child.stdout.on("data", (d) => (output += d));
child.stderr.on("data", (d) => (output += d));
let exited = null;
child.on("exit", (code, signal) => (exited = { code, signal }));

function fail(message) {
  console.error(`✗ ${message}\n--- server output ---\n${output}`);
  child.kill("SIGKILL");
  process.exit(1);
}

async function getJson(p) {
  const res = await fetch(`${base}${p}`);
  return { status: res.status, body: await res.json() };
}

const deadline = Date.now() + 60_000;
let ready = null;
while (Date.now() < deadline) {
  if (exited) fail(`server exited early (${JSON.stringify(exited)})`);
  try {
    ready = await getJson("/ready");
    if (ready.status === 200) break;
  } catch {
    /* not listening yet */
  }
  await new Promise((r) => setTimeout(r, 300));
}
if (!ready || ready.status !== 200) fail(`/api/ready never became ready: ${JSON.stringify(ready)}`);
console.log(`✓ /api/ready → ${JSON.stringify(ready.body)}`);

const health = await getJson("/health");
if (health.status !== 200 || health.body.ok !== true) fail(`/api/health → ${JSON.stringify(health)}`);
console.log("✓ /api/health → ok");

const status = await getJson("/status");
if (status.status !== 200 || !Array.isArray(status.body.sources) || !status.body.health) fail(`/api/status → ${status.status}`);
console.log(`✓ /api/status → ${status.body.sources.length} sources, ingestion ${status.body.health.ingestion}, data ${status.body.meta.dataMode}`);

child.kill("SIGTERM");
const stopBy = Date.now() + 15_000;
while (!exited && Date.now() < stopBy) await new Promise((r) => setTimeout(r, 100));
if (!exited) fail("server did not stop within 15s of SIGTERM");
// On Windows, kill() terminates immediately (no signal handlers), so only check the exit code elsewhere.
if (process.platform !== "win32" && exited.code !== 0) fail(`server exited with ${JSON.stringify(exited)} after SIGTERM`);
console.log(`✓ stopped cleanly (${exited.signal ?? `exit ${exited.code}`})`);
