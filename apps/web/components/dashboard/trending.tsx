"use client";

import { useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowDownRight, ArrowUpRight, Sparkle } from "lucide-react";
import type { EntityType, RangeQuery, TrendingTopic } from "@interval/shared";
import { useTrending } from "@/lib/queries";
import { cn } from "@/lib/utils";
import { Skeleton } from "@/components/ui/skeleton";
import { SectionHeading } from "@/components/story/bits";
import { EmptyState, ErrorState } from "./states";

const FILTERS: { id: string; label: string; types: EntityType[] | null }[] = [
  { id: "all", label: "All", types: null },
  { id: "company", label: "Companies", types: ["company"] },
  { id: "tech", label: "Technologies", types: ["technology", "framework", "product"] },
  { id: "topic", label: "Topics", types: ["topic", "person"] },
];

function Sparkline({ values, className }: { values: number[]; className?: string }) {
  const max = Math.max(1, ...values);
  const w = 96;
  const h = 28;
  const step = w / Math.max(1, values.length - 1);
  const pts = values.map((v, i) => [i * step, h - 2 - (v / max) * (h - 4)] as const);
  const line = pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className={cn("h-7 w-24 overflow-visible", className)} aria-hidden>
      <path d={`${line} L${w},${h} L0,${h} Z`} className="fill-accent/10" />
      <motion.path
        d={line}
        fill="none"
        strokeWidth={1.5}
        className="stroke-accent"
        initial={{ pathLength: 0 }}
        animate={{ pathLength: 1 }}
        transition={{ duration: 0.8, ease: "easeOut" }}
      />
      {pts.length > 0 && <circle cx={pts[pts.length - 1]![0]} cy={pts[pts.length - 1]![1]} r={2} className="fill-accent-2" />}
    </svg>
  );
}

function Change({ topic }: { topic: TrendingTopic }) {
  if (topic.change === null)
    return (
      <span className="inline-flex items-center gap-1 font-mono text-[11px] uppercase text-accent">
        <Sparkle className="size-3" aria-hidden /> New
      </span>
    );
  const up = topic.change >= 0;
  return (
    <span className={cn("inline-flex items-center gap-0.5 font-mono text-[12px] tabular", up ? "text-live" : "text-faint")}>
      {up ? <ArrowUpRight className="size-3.5" aria-hidden /> : <ArrowDownRight className="size-3.5" aria-hidden />}
      {up ? "+" : ""}
      {topic.change}%<span className="sr-only"> versus the previous period</span>
    </span>
  );
}

export function Trending({ range, activeTopic, onTopic }: { range: RangeQuery; activeTopic?: string; onTopic: (name: string) => void }) {
  const { data, isLoading, isError, error, refetch, isPlaceholderData } = useTrending(range);
  const [filter, setFilter] = useState("all");
  const topics = useMemo(() => {
    const f = FILTERS.find((x) => x.id === filter);
    return (data?.topics ?? []).filter((t) => !f?.types || f.types.includes(t.type)).slice(0, 12);
  }, [data, filter]);
  const maxCount = Math.max(1, ...topics.map((t) => t.count));

  return (
    <section aria-labelledby="trending-title" className="mx-auto max-w-[1440px] px-4 pt-20 sm:px-6 lg:px-10 lg:pt-28">
      <SectionHeading index="03" kicker="vs. previous period" title="Trending" id="trending-title">
        <div role="group" aria-label="Filter trending topics" className="flex flex-wrap gap-1">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              aria-pressed={filter === f.id}
              onClick={() => setFilter(f.id)}
              className={cn(
                "h-8 rounded-[var(--radius-sm)] border px-3 text-[13px] transition-colors",
                filter === f.id ? "border-line-strong bg-surface-2 text-fg" : "border-transparent text-muted hover:text-fg",
              )}
            >
              {f.label}
            </button>
          ))}
        </div>
      </SectionHeading>

      {isLoading ? (
        <div className="ruled sm:grid-cols-2 xl:grid-cols-3" aria-busy="true">
          {Array.from({ length: 9 }).map((_, i) => (
            <div key={i} className="flex items-center gap-4 p-5">
              <Skeleton className="h-4 w-6" />
              <Skeleton className="h-5 flex-1" />
              <Skeleton className="h-7 w-24" />
            </div>
          ))}
        </div>
      ) : isError ? (
        <ErrorState error={error} onRetry={() => refetch()} />
      ) : topics.length === 0 ? (
        <div className="ruled">
          <EmptyState
            title="No trends detected"
            description={filter === "all" ? "Trends need at least two stories mentioning the same subject." : "Nothing in this group — try another filter."}
          />
        </div>
      ) : (
        <motion.ol layout className={cn("ruled sm:grid-cols-2 xl:grid-cols-3", isPlaceholderData && "opacity-60")}>
          <AnimatePresence initial={false} mode="popLayout">
            {topics.map((t, i) => {
              const active = activeTopic?.toLowerCase() === t.name.toLowerCase();
              return (
                <motion.li
                  key={t.name}
                  layout
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.25 }}
                >
                  <button
                    onClick={() => onTopic(t.name)}
                    aria-pressed={active}
                    className={cn(
                      "group relative flex w-full items-center gap-4 p-5 text-left transition-colors hover:bg-surface/60",
                      active && "bg-accent/[0.07]",
                    )}
                  >
                    <span className="w-6 font-mono text-[12px] text-faint tabular">{String(i + 1).padStart(2, "0")}</span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-baseline gap-2">
                        <span className={cn("truncate text-[16px] font-medium text-fg", active && "text-accent")}>{t.name}</span>
                        <span className="font-mono text-[10px] uppercase tracking-[0.08em] text-faint">{t.type}</span>
                      </span>
                      <span className="mt-2 flex items-center gap-3">
                        <span className="h-[3px] flex-1 overflow-hidden bg-line">
                          <motion.span
                            className="block h-full bg-fg/70 group-hover:bg-accent"
                            initial={{ width: 0 }}
                            animate={{ width: `${(t.count / maxCount) * 100}%` }}
                            transition={{ duration: 0.6, ease: "easeOut" }}
                          />
                        </span>
                        <span className="font-mono text-[11px] text-muted tabular">{t.count} stories</span>
                      </span>
                    </span>
                    <span className="flex flex-col items-end gap-1">
                      <Sparkline values={t.spark} />
                      <Change topic={t} />
                    </span>
                    <span className="sr-only">{active ? "Currently filtering the feed by this topic" : "Filter the feed by this topic"}</span>
                  </button>
                </motion.li>
              );
            })}
          </AnimatePresence>
        </motion.ol>
      )}
    </section>
  );
}
