import type { NextConfig } from "next";

// Share the monorepo-root .env with the API (existing env vars take precedence).
try {
  process.loadEnvFile("../../.env");
} catch {
  /* no root .env — defaults apply */
}

// The /api/* proxy to the Express API lives in proxy.ts so API_URL is read at runtime, not baked into the build.
const nextConfig: NextConfig = {
  reactStrictMode: true,
  transpilePackages: ["@interval/shared"],
  poweredByHeader: false,
};

export default nextConfig;
