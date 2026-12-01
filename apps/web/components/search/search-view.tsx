"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Hash, Loader2, Search } from "lucide-react";
import { RANGE_OPTIONS, isRangeKey, type PresetRangeKey } from "@interval/shared";
import { useSearch } from "@/lib/queries";
import { cn } from "@/lib/utils";
import { NewsCard, NewsCardSkeleton } from "@/components/story/news-card";
import { EmptyState, ErrorState } from "@/components/dashboard/states";

const PRESETS = RANGE_OPTIONS.filter((o) => o.key !== "custom");

export function SearchView() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const q = params.get("q")?.trim() ?? "";
  const rangeParam = params.get("range");
  const range: PresetRangeKey = isRangeKey(rangeParam) && rangeParam !== "custom" ? rangeParam : "90d";
  const [draft, setDraft] = useState(q);
  useEffect(() => setDraft(q), [q]);

  const { data, isLoading, isError, error, refetch, isFetching } = useSearch(q, { range });

  const navigate = (nextQ: string, nextRange: PresetRangeKey = range) => {
    const sp = new URLSearchParams();
    if (nextQ) sp.set("q", nextQ);
    if (nextRange !== "90d") sp.set("range", nextRange);
    router.replace(`${pathname}?${sp.toString()}`, { scroll: false });
  };

  return (
    <div className="mx-auto max-w-[1100px] px-4 pb-10 pt-12 sm:px-6 lg:pt-16">
      <p className="eyebrow mb-4">Search</p>
      <form
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          navigate(draft.trim());
        }}
        className="flex items-center gap-3 border-b-2 border-fg/80 pb-3 focus-within:border-accent"
      >
        <Search className="size-6 shrink-0 text-faint" aria-hidden />
        <label htmlFor="search-input" className="sr-only">
          Search stories, companies and technologies
        </label>
        <input
          id="search-input"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Search stories, companies, technologies…"
          autoFocus
          maxLength={120}
          className="w-full bg-transparent text-[26px] font-semibold tracking-[-0.02em] text-fg outline-none placeholder:text-faint sm:text-[34px]"
        />
        {isFetching && <Loader2 className="size-5 shrink-0 animate-spin text-faint" aria-label="Searching" />}
      </form>

      <div className="mt-4 flex flex-wrap items-center gap-1.5" role="group" aria-label="Time range">
        {PRESETS.map((o) => (
          <button
            key={o.key}
            onClick={() => navigate(q, o.key as PresetRangeKey)}
            aria-pressed={range === o.key}
            className={cn(
              "h-8 rounded-[var(--radius-sm)] border px-3 text-[13px] transition-colors",
              range === o.key ? "border-accent bg-accent/10 text-fg" : "border-line text-muted hover:text-fg",
            )}
          >
            {o.label}
          </button>
        ))}
      </div>

      {!q ? (
        <EmptyState
          className="mt-10"
          title="Search across every collected story"
          description="Find news by keyword, company (e.g. “Cloudflare”), technology (“Rust”, “Kubernetes”) or source name. Press / anywhere to open quick search."
        />
      ) : isError ? (
        <ErrorState className="mt-10" error={error} onRetry={() => refetch()} />
      ) : isLoading || !data ? (
        <div className="ruled mt-10">
          {Array.from({ length: 4 }).map((_, i) => (
            <NewsCardSkeleton key={i} />
          ))}
        </div>
      ) : (
        <div className="mt-10 space-y-10">
          {(data.topics.length > 0 || data.sources.length > 0) && (
            <div className="grid gap-8 md:grid-cols-2">
              {data.topics.length > 0 && (
                <section aria-labelledby="topics-h">
                  <h2 id="topics-h" className="eyebrow mb-3">Companies &amp; technologies</h2>
                  <ul className="flex flex-wrap gap-2">
                    {data.topics.map((t) => (
                      <li key={t.name}>
                        <Link
                          href={`/?range=${range}&topic=${encodeURIComponent(t.name)}#feed`}
                          className="inline-flex items-center gap-1.5 border border-line px-3 py-1.5 text-[14px] text-fg transition-colors hover:border-accent"
                        >
                          <Hash className="size-3.5 text-accent" aria-hidden /> {t.name}
                          <span className="font-mono text-[11px] text-faint tabular">{t.count}</span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
              {data.sources.length > 0 && (
                <section aria-labelledby="sources-h">
                  <h2 id="sources-h" className="eyebrow mb-3">Sources</h2>
                  <ul className="flex flex-wrap gap-2">
                    {data.sources.map((s) => (
                      <li key={s.slug} className="border border-line px-3 py-1.5 text-[14px] text-muted">
                        {s.name} <span className="font-mono text-[11px] text-faint tabular">{s.count}</span>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </div>
          )}

          <section aria-labelledby="results-h">
            <h2 id="results-h" className="eyebrow mb-3" aria-live="polite">
              {data.total.toLocaleString("en-US")} {data.total === 1 ? "story" : "stories"} for “{data.query}”
              {data.total > data.stories.length && ` · showing top ${data.stories.length}`}
            </h2>
            {data.stories.length === 0 ? (
              <div className="ruled">
                <EmptyState title={`No stories match “${data.query}”`} description="Try a broader term or a longer time range." />
              </div>
            ) : (
              <div className="ruled">
                {data.stories.map((s, i) => (
                  <NewsCard key={s.id} story={s} index={i} />
                ))}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
