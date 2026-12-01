import { defineConfig } from "tsup";

/**
 * Production build: plain JavaScript in dist/, runnable with `node` after a production-only install
 * (no tsx/TypeScript needed). The workspace package @interval/shared ships TypeScript sources, so it is
 * bundled in; real npm dependencies stay external and are loaded from node_modules.
 * Migrations are read at runtime from ../drizzle (located by walking up from dist/).
 */
export default defineConfig({
  entry: {
    index: "src/index.ts",
    "scripts/migrate": "src/scripts/migrate.ts",
    "scripts/ingest": "src/scripts/ingest.ts",
    "scripts/backfill": "src/scripts/backfill.ts",
    "scripts/seed": "src/scripts/seed.ts",
    "scripts/clear-demo": "src/scripts/clear-demo.ts",
    "scripts/reprocess": "src/scripts/reprocess.ts",
  },
  format: ["esm"],
  platform: "node",
  target: "node20",
  outDir: "dist",
  clean: true,
  splitting: true,
  sourcemap: true,
  noExternal: ["@interval/shared"],
});
