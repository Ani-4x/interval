import { NextResponse, type NextRequest } from "next/server";

/**
 * Same-origin proxy for the Express API: the browser calls /api/* on the web app and this forwards it.
 *
 * Done here (per request, Node.js runtime) rather than with `rewrites()` in next.config, because config
 * rewrites are compiled into the build: a build made with one API_URL would keep using it in every
 * environment. Here API_URL is read at runtime, so one build can be deployed anywhere.
 *
 * Client IPs (for the API's rate limits): self-hosted, Next.js forwards X-Forwarded-For and the API trusts it
 * from loopback (TRUST_PROXY). On hosts with an unknown chain of proxies (Vercel → Render), set the same
 * PROXY_SECRET on both apps: the visitor IP is then sent in a header the API accepts only with that secret.
 */
export function proxy(request: NextRequest) {
  const api = process.env.API_URL ?? "http://localhost:4000";
  const target = new URL(`${request.nextUrl.pathname}${request.nextUrl.search}`, api);
  const secret = process.env.PROXY_SECRET?.trim();
  if (!secret) return NextResponse.rewrite(target);

  const headers = new Headers(request.headers);
  // Vercel and Caddy overwrite these with the real client address, so the visitor cannot spoof them.
  const ip = request.headers.get("x-real-ip")?.trim() || request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  headers.set("x-interval-proxy-secret", secret);
  if (ip) headers.set("x-interval-client-ip", ip);
  else headers.delete("x-interval-client-ip");
  return NextResponse.rewrite(target, { request: { headers } });
}

export const config = {
  matcher: "/api/:path*",
};
