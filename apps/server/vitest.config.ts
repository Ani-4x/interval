import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["test/**/*.test.ts"],
    setupFiles: ["./test/setup.ts"],
    // Each test file gets its own process and its own in-memory PGlite database.
    pool: "forks",
    maxWorkers: 2,
    // A shared PostgreSQL database (TEST_DATABASE_URL) can't be truncated by two files at once.
    fileParallelism: !process.env.TEST_DATABASE_URL,
    testTimeout: 60_000,
    hookTimeout: 60_000,
  },
});
