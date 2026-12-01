import type { SourceRow } from "../db/schema";
import type { SourceDefinition } from "../sources/catalog";
import type { RawItem } from "../sources/adapters";
import { asText, canonicalizeUrl, cleanText, truncate } from "../processing/text";

export interface CleanItem extends Omit<RawItem, "publishedAt" | "excerpt" | "url"> {
  url: string;
  canonicalUrl: string;
  excerpt: string | null;
  publishedAt: Date;
  /** True when the feed gave no usable timestamp and ingestion time was used instead. */
  publishedAtEstimated: boolean;
}

const MAX_EXCERPT = 500;

/**
 * Normalises raw feed items: strips HTML, canonicalises URLs, validates dates, applies per-source filters.
 * Canonical URLs of items rejected by the source's editorial filters (include/exclude/excludeCategories)
 * are pushed to `rejected`, so items stored before a filter was added can be removed.
 */
export function cleanItems(source: SourceRow, raw: RawItem[], maxAgeDays: number, now = new Date(), rejected?: string[]): CleanItem[] {
  const cfg = (source.config ?? {}) as NonNullable<SourceDefinition["config"]>;
  const include = cfg.include ? new RegExp(cfg.include, "i") : null;
  const exclude = cfg.exclude ? new RegExp(cfg.exclude, "i") : null;
  const excludedCategories = new Set((cfg.excludeCategories ?? []).map((c) => c.toLowerCase()));
  const oldest = now.getTime() - maxAgeDays * 86_400_000;
  const seen = new Set<string>();
  const out: CleanItem[] = [];

  for (const item of raw) {
    const title = truncate(cleanText(item.title), 300);
    if (title.length < 6) continue;
    const filtered =
      (include && !include.test(title)) ||
      (exclude && exclude.test(title)) ||
      (excludedCategories.size > 0 && item.feedCategories?.some((c) => excludedCategories.has(c.toLowerCase())));
    if (filtered) {
      const url = canonicalizeUrl(asText(item.url).trim());
      if (url && rejected) rejected.push(url);
      continue;
    }
    const rawUrl = asText(item.url).trim();
    const canonicalUrl = rawUrl ? canonicalizeUrl(rawUrl) : null;
    if (!canonicalUrl || seen.has(canonicalUrl)) continue;
    seen.add(canonicalUrl);

    let publishedAt = item.publishedAt && !Number.isNaN(item.publishedAt.getTime()) ? item.publishedAt : null;
    const estimated = publishedAt === null;
    if (!publishedAt || publishedAt.getTime() > now.getTime() + 3_600_000) publishedAt = now;
    if (publishedAt.getTime() < oldest) continue;

    // Bare links ("See also https://…") carry no summary value and break sentence extraction.
    let excerpt = cleanText(item.excerpt).replace(/\bhttps?:\/\/\S+/gi, " ").replace(/\s{2,}/g, " ").trim();
    if (excerpt.toLowerCase().startsWith(title.toLowerCase())) excerpt = excerpt.slice(title.length).replace(/^[\s:.\-–—]+/, "");
    excerpt = truncate(excerpt, MAX_EXCERPT);

    out.push({
      ...item,
      title,
      url: rawUrl,
      canonicalUrl,
      excerpt: excerpt.length >= 20 ? excerpt : null,
      author: item.author ? truncate(cleanText(item.author), 120) : undefined,
      publishedAt,
      publishedAtEstimated: estimated,
    });
  }

  out.sort((a, b) => b.publishedAt.getTime() - a.publishedAt.getTime());
  return cfg.maxItems ? out.slice(0, cfg.maxItems) : out;
}
