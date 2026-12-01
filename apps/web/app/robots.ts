import type { MetadataRoute } from "next";
import { indexingAllowed, siteUrl } from "@/lib/server-api";

/**
 * Crawling is allowed only on a public deployment (SITE_URL set, ALLOW_INDEXING not "false"). Local,
 * preview and staging environments disallow everything. The JSON API and search result pages are never
 * crawled.
 */
export default function robots(): MetadataRoute.Robots {
  if (!indexingAllowed()) return { rules: { userAgent: "*", disallow: "/" } };
  return {
    rules: { userAgent: "*", allow: "/", disallow: ["/api/", "/search"] },
    sitemap: new URL("/sitemap.xml", siteUrl()).toString(),
  };
}
