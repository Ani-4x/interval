// Runs before every test file (before any app module is imported), so config/env sees these values.
// Tests never touch the network or a developer's database: an in-memory PGlite database per file,
// local fixture HTTP servers for sources, and a fake LLM.
Object.assign(process.env, {
  NODE_ENV: "test",
  // TEST_DATABASE_URL runs the suite against a real PostgreSQL + pgvector (CI); tables are truncated, so
  // point it at a dedicated, disposable database. Default: in-memory PGlite per test file.
  DATABASE_URL: process.env.TEST_DATABASE_URL ?? "",
  PGLITE_SNAPSHOT: "memory",
  DEMO_DATA: "never",
  SEED_DEMO_ON_EMPTY: "false",
  LLM_PROVIDER: "none",
  ANTHROPIC_API_KEY: "",
  OPENAI_API_KEY: "",
  EMBEDDING_PROVIDER: "hash",
  INGEST_ENABLED: "false",
  INGEST_RETRIES: "2",
  INGEST_RETRY_BASE_MS: "5",
  INGEST_RETRY_MAX_WAIT_MS: "2000",
  GITHUB_TOKEN: "",
  ADMIN_TOKEN: "",
  LOG_LEVEL: process.env.TEST_LOG_LEVEL ?? "error",
});
