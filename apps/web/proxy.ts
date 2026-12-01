import { NextResponse, type NextRequest } from "next/server";

/**
 * Same-origin proxy for the Express API: the browser calls /api/* on the web app and this forwards it.
 *
 * Done here (per request, Node.js runtime) rather than with `rewrites()` in next.config, because config
 * rewrites are compiled into the build: a build made with one API_URL would keep using it in every
 * environment. Here API_URL is read at runtime, so one build can be deployed anywhere.
 * Next.js forwards the client address in X-Forwarded-For, which the API uses (via TRUST_PROXY) for rate limits.
 */
export function proxy(request: NextRequest) {
  const api = process.env.API_URL ?? "http://localhost:4000";
  const target = new URL(`${request.nextUrl.pathname}${request.nextUrl.search}`, api);
  return NextResponse.rewrite(target);
}

export const config = {
  matcher: "/api/:path*",
};
