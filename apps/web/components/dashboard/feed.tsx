"use client";

import { AnimatePresence, motion } from "framer-motion";
import Link from "next/link";
import { Hash, Loader2, Rss, X } from "lucide-react";
import { CATEGORIES, CATEGORY_LIST, type CategoryCount, type CategoryId, type RangeQuery, type StorySort } from "@interval/shared";
import { useStoryFeed } from "@/lib/queries";
import { useMe, useMySources } from "@/lib/account";
import { CATEGORY_ICONS, categoryStyle } from "@/lib/categories";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { SectionHeading } from "@/components/story/bits";
import { NewsCard, NewsCardSkeleton } from "@/components/story/news-card";
import { EmptyState, ErrorState } from "./states";

const SORTS: { id: StorySort; label: string; hint: string }[] = [
  { id: "top", label: "Top", hint: "Importance, engagement, coverage and recency" },
  { id: "latest", label: "Latest", hint: "Newest first" },
  { id: "coverage", label: "Most covered", hint: "Most sources reporting" },
];

interface FeedProps {
  range: RangeQuery;
  category?: CategoryId;
  topic?: string;
  sort: StorySort;
  mine?: boolean;
  counts: CategoryCount[] | undefined;
  onChange: (patch: { category?: CategoryId | undefined; topic?: string | undefined; sort?: StorySort; mine?: boolean }) => void;
}

function CategoryFilter({ category, counts, onSelect }: { category?: CategoryId; counts?: CategoryCount[]; onSelect: (c?: CategoryId) => void }) {
  const countOf = (id: CategoryId) => counts?.find((c) => c.category === id)?.count ?? 0;
  const total = counts?.reduce((s, c) => s + c.count, 0);
  const items: { id?: CategoryId; label: string; count?: number }[] = [
    { label: "All categories", count: total },
    ...CATEGORY_LIST.map((c) => ({ id: c.id, label: c.label, count: counts ? countOf(c.id) : undefined })),
  ];
  return (
    <nav aria-label="Filter by category">
      {/* Mobile/tablet: horizontal chips */}
      <ul className="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-1 scrollbar-none lg:hidden">
        {items.map((it) => {
          const on = category === it.id;
          return (
            <li key={it.label} className="shrink-0">
              <button
                onClick={() => onSelect(it.id)}
                aria-pressed={on}
                style={it.id ? categoryStyle(it.id) : undefined}
                className={cn(
                  "flex h-8 items-center gap-2 rounded-[var(--radius-sm)] border px-3 text-[13px] transition-colors",
                  on ? "border-[color:var(--c,var(--fg))] text-fg" : "border-line text-muted hover:text-fg",
                )}
              >
                {it.id ? CATEGORIES[it.id].short : "All"}
                {it.count !== undefined && <span className="font-mono text-[11px] text-faint tabular">{it.count}</span>}
              </button>
            </li>
          );
        })}
      </ul>
      {/* Desktop: sticky sidebar */}
      <ul className="hidden space-y-0.5 lg:block">
        {items.map((it) => {
          const on = category === it.id;
          const Icon = it.id ? CATEGORY_ICONS[it.id] : null;
          return (
            <li key={it.label}>
              <button
                onClick={() => onSelect(it.id)}
                aria-pressed={on}
                style={it.id ? categoryStyle(it.id) : undefined}
                className={cn(
                  "group relative flex w-full items-center gap-2.5 rounded-[var(--radius-sm)] px-3 py-2 text-left text-[14px] transition-colors",
                  on ? "bg-surface-2 text-fg" : "text-muted hover:bg-surface/70 hover:text-fg",
                )}
              >
                {on && <motion.span layoutId="cat-marker" className="absolute inset-y-1.5 left-0 w-[2px] bg-[color:var(--c,var(--accent))]" />}
                {Icon ? <Icon className="size-4 text-[color:var(--c)]" aria-hidden /> : <span className="size-4" aria-hidden />}
                <span className="flex-1">{it.label}</span>
                {it.count !== undefined && <span className="font-mono text-[12px] text-faint tabular">{it.count}</span>}
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/** "My sources" toggle for signed-in users; links to source setup when none are followed yet. */
function MySourcesToggle({ on, count, onToggle }: { on: boolean; count: number; onToggle: () => void }) {
  const cls = "flex h-10 items-center gap-2 rounded-[var(--radius-md)] border px-3 text-[13px] transition-colors";
  if (count === 0)
    return (
      <Link href="/account?tab=sources" className={cn(cls, "border-line text-muted hover:text-fg")} title="Choose sources to follow">
        <Rss className="size-4" aria-hidden /> Pick my sources
      </Link>
    );
  return (
    <button onClick={onToggle} aria-pressed={on} title={`Only stories from your ${count} followed sources`} className={cn(cls, on ? "border-accent/60 bg-accent/[0.08] text-fg" : "border-line text-muted hover:text-fg")}>
      <Rss className={cn("size-4", on && "text-accent")} aria-hidden /> My sources
    </button>
  );
}

export function Feed({ range, category, topic, sort, mine, counts, onChange }: FeedProps) {
  const { user } = useMe();
  const mySources = useMySources(Boolean(user));
  const slugs = mySources.data?.slugs ?? [];
  const sources = mine && user && slugs.length > 0 ? slugs : undefined;
  const query = useStoryFeed({ ...range, category, topic, sort, sources });
  const { data, isLoading, isError, error, refetch, fetchNextPage, hasNextPage, isFetchingNextPage, isPlaceholderData } = query;
  const items = data?.pages.flatMap((p) => p.items) ?? [];
  const total = data?.pages[0]?.total ?? 0;

  return (
    <section id="feed" aria-labelledby="feed-title" className="mx-auto max-w-[1440px] scroll-mt-32 px-4 pt-20 sm:px-6 lg:px-10 lg:pt-28">
      <SectionHeading index="04" kicker="Everything, ranked" title="The Feed" id="feed-title">
        <div className="flex flex-wrap items-center gap-2">
        {user && mySources.data && <MySourcesToggle on={Boolean(sources)} count={slugs.length} onToggle={() => onChange({ mine: !sources })} />}
        <div role="group" aria-label="Sort stories" className="flex items-center gap-1 rounded-[var(--radius-md)] border border-line p-1 light:border-line-strong light:bg-surface">
          {SORTS.map((s) => (
            <button
              key={s.id}
              onClick={() => onChange({ sort: s.id })}
              aria-pressed={sort === s.id}
              title={s.hint}
              className={cn(
                "h-8 rounded-[var(--radius-sm)] px-3 text-[13px] transition-colors",
                sort === s.id ? "bg-surface-2 text-fg" : "text-muted hover:text-fg",
              )}
            >
              {s.label}
            </button>
          ))}
        </div>
        </div>
      </SectionHeading>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[240px_1fr] lg:gap-10">
        <aside className="lg:sticky lg:top-36 lg:self-start">
          <CategoryFilter category={category} counts={counts} onSelect={(c) => onChange({ category: c })} />
        </aside>

        <div className="min-w-0">
          <div className="mb-3 flex min-h-8 flex-wrap items-center gap-2 text-[13px] text-muted" aria-live="polite">
            <span className="tabular">
              {isLoading ? "Loading…" : `${total.toLocaleString("en-US")} ${total === 1 ? "development" : "developments"}`}
            </span>
            <AnimatePresence>
              {sources && (
                <motion.button
                  key="mine"
                  initial={{ opacity: 0, scale: 0.9 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.9 }}
                  onClick={() => onChange({ mine: false })}
                  className="inline-flex items-center gap-1.5 rounded-[2px] border border-accent/50 px-2 py-1 text-[12px] text-fg"
                  aria-label="Show stories from all sources"
                >
                  <Rss className="size-3.5 text-accent" aria-hidden /> My sources <X className="size-3.5" aria-hidden />
                </motion.button>
              )}
              {category && (
                <motion.button
                  key="cat"
                  initial={{ opacity: 0, scale: 0.9 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.9 }}
                  onClick={() => onChange({ category: undefined })}
                  style={categoryStyle(category)}
                  className="inline-flex items-center gap-1.5 rounded-[2px] border border-[color:var(--c)]/50 px-2 py-1 text-[12px] text-fg"
                  aria-label={`Remove category filter ${CATEGORIES[category].label}`}
                >
                  {CATEGORIES[category].label} <X className="size-3.5" aria-hidden />
                </motion.button>
              )}
              {topic && (
                <motion.button
                  key="topic"
                  initial={{ opacity: 0, scale: 0.9 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.9 }}
                  onClick={() => onChange({ topic: undefined })}
                  className="inline-flex items-center gap-1.5 rounded-[2px] border border-accent/50 px-2 py-1 text-[12px] text-fg"
                  aria-label={`Remove topic filter ${topic}`}
                >
                  <Hash className="size-3.5 text-accent" aria-hidden /> {topic} <X className="size-3.5" aria-hidden />
                </motion.button>
              )}
            </AnimatePresence>
            {isPlaceholderData && <Loader2 className="size-4 animate-spin text-faint" aria-label="Updating" />}
          </div>

          {isLoading ? (
            <div className="ruled" aria-busy="true">
              {Array.from({ length: 5 }).map((_, i) => (
                <NewsCardSkeleton key={i} />
              ))}
            </div>
          ) : isError ? (
            <ErrorState error={error} onRetry={() => refetch()} />
          ) : items.length === 0 ? (
            <div className="ruled">
              <EmptyState
                title="No stories match these filters"
                description="Try another category, clear the topic filter, or widen the time range."
                action={
                  (category || topic || sources) && (
                    <Button variant="outline" size="sm" onClick={() => onChange({ category: undefined, topic: undefined, mine: false })}>
                      Clear filters
                    </Button>
                  )
                }
              />
            </div>
          ) : (
            <>
              <div className={cn("ruled transition-opacity", isPlaceholderData && "opacity-60")}>
                {items.map((s, i) => (
                  <NewsCard key={s.id} story={s} index={i % 12} onTopic={(name) => onChange({ topic: name })} />
                ))}
              </div>
              <div className="mt-6 flex flex-col items-center gap-2">
                {hasNextPage ? (
                  <Button variant="outline" onClick={() => fetchNextPage()} disabled={isFetchingNextPage} className="min-w-48">
                    {isFetchingNextPage ? <Loader2 className="animate-spin" /> : null}
                    {isFetchingNextPage ? "Loading" : `Load more · ${(total - items.length).toLocaleString("en-US")} remaining`}
                  </Button>
                ) : (
                  <p className="font-mono text-[11px] uppercase tracking-[0.1em] text-faint">You’re all caught up</p>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
