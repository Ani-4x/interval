import type { MetadataRoute } from "next";
import { fetchSitemapStories, indexingAllowed, siteUrl } from "@/lib/server-api";

// Regenerated at most hourly; story URLs come from the API (live stories from the past 90 days only).
export const revalidate = 3600;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = siteUrl();
  const pages: MetadataRoute.Sitemap = [
    { url: new URL("/", base).toString(), changeFrequency: "hourly", priority: 1 },
    { url: new URL("/sources", base).toString(), changeFrequency: "daily", priority: 0.3 },
  ];
  if (!indexingAllowed()) return pages;
  try {
    const stories = await fetchSitemapStories();
    return [
      ...pages,
      ...stories.map((s) => ({
        url: new URL(`/story/${s.id}`, base).toString(),
        lastModified: new Date(s.updatedAt),
        changeFrequency: "daily" as const,
        priority: 0.6,
      })),
    ];
  } catch {
    // API unreachable (e.g. during `next build`): serve the static pages; the next revalidation adds stories.
    return pages;
  }
}
