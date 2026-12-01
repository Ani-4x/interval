"use client";

import Link from "next/link";
import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowUpRight, ChevronDown } from "lucide-react";
import type { RangeQuery, Story } from "@interval/shared";
import { useTimeline } from "@/lib/queries";
import { categoryStyle } from "@/lib/categories";
import { dayHeading } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { CategoryChip, DemoBadge, SectionHeading, SourceCount } from "@/components/story/bits";
import { EmptyState, ErrorState } from "./states";

function TimelineItem({ story }: { story: Story }) {
  const [open, setOpen] = useState(false);
  const time = new Date(story.publishedAt).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  return (
    <li style={categoryStyle(story.category)} className="relative pl-8">
      <span
        aria-hidden
        className={cn(
          "absolute left-[3px] top-[9px] size-[9px] rounded-full border-2 border-[color:var(--c)] bg-bg transition-colors",
          open && "bg-[color:var(--c)]",
        )}
      />
      <button
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="group flex w-full items-start gap-3 py-1.5 text-left"
      >
        <span className="w-16 shrink-0 pt-[3px] font-mono text-[11px] text-faint tabular">{time}</span>
        <span className="min-w-0 flex-1">
          <span className="text-[15px] font-medium leading-snug text-fg transition-colors group-hover:text-[color:var(--c)]">{story.title}</span>
          <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-faint">
            <CategoryChip id={story.category} size="xs" short />
            <span>{story.primarySource}</span>
            {story.sourceCount > 1 && <SourceCount count={story.sourceCount} />}
            {story.isDemo && <DemoBadge />}
          </span>
        </span>
        <ChevronDown className={cn("mt-1 size-4 shrink-0 text-faint transition-transform", open && "rotate-180")} aria-hidden />
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
            className="overflow-hidden"
          >
            <div className="ml-[76px] border-l border-line pb-3 pl-4">
              <p className="text-[14px] leading-relaxed text-muted">{story.summary || story.signal}</p>
              <div className="mt-2 flex gap-4 text-[12px]">
                <Link href={`/story/${story.id}`} className="text-fg hover:underline">
                  Full coverage
                </Link>
                <a href={story.primaryUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-muted hover:text-fg">
                  Original <ArrowUpRight className="size-3.5" aria-hidden />
                </a>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </li>
  );
}

export function Timeline({ range }: { range: RangeQuery }) {
  const { data, isLoading, isError, error, refetch, isPlaceholderData } = useTimeline(range);
  const days = data?.days ?? [];
  const chrono = [...days].reverse();
  const max = Math.max(1, ...days.map((d) => d.total));

  const jump = (date: string) => {
    const el = document.getElementById(`day-${date}`);
    if (!el) return;
    el.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
    el.focus({ preventScroll: true });
  };

  return (
    <section aria-labelledby="timeline-title" className="mx-auto max-w-[1440px] px-4 pt-20 sm:px-6 lg:px-10 lg:pt-28">
      <SectionHeading index="05" kicker="Chronological" title="Timeline" id="timeline-title" />

      {isLoading ? (
        <div className="space-y-6" aria-busy="true">
          <Skeleton className="h-16 w-full" />
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="grid gap-4 md:grid-cols-[200px_1fr]">
              <Skeleton className="h-6 w-32" />
              <div className="space-y-3">
                <Skeleton className="h-5 w-10/12" />
                <Skeleton className="h-5 w-8/12" />
              </div>
            </div>
          ))}
        </div>
      ) : isError ? (
        <ErrorState error={error} onRetry={() => refetch()} />
      ) : days.length === 0 ? (
        <div className="ruled">
          <EmptyState title="Nothing on the timeline" description="No developments in this period." />
        </div>
      ) : (
        <div className={cn("transition-opacity", isPlaceholderData && "opacity-60")}>
          {/* Day scrubber: activity per day, click to jump */}
          <div className="mb-10 border border-line p-4">
            <div className="eyebrow mb-3 flex justify-between">
              <span>Activity by day</span>
              <span>Click a day to jump</span>
            </div>
            <div className="flex h-14 items-end gap-[3px]">
              {chrono.map((d) => {
                const h = dayHeading(d.date);
                return (
                  <Tooltip key={d.date}>
                    <TooltipTrigger asChild>
                      <button
                        onClick={() => jump(d.date)}
                        className="group flex h-full min-w-[6px] flex-1 items-end"
                        aria-label={`${h.weekday} ${h.date}: ${d.total} developments`}
                      >
                        <span
                          className="w-full bg-fg/25 transition-colors group-hover:bg-accent group-focus-visible:bg-accent"
                          style={{ height: `${10 + (d.total / max) * 90}%` }}
                        />
                      </button>
                    </TooltipTrigger>
                    <TooltipContent>
                      {h.date} · {d.total} developments
                    </TooltipContent>
                  </Tooltip>
                );
              })}
            </div>
          </div>

          <ol className="space-y-12">
            {days.map((d) => {
              const h = dayHeading(d.date);
              return (
                <li key={d.date} className="grid gap-4 md:grid-cols-[200px_1fr] md:gap-10">
                  <div id={`day-${d.date}`} tabIndex={-1} className="scroll-mt-36 outline-none md:sticky md:top-36 md:self-start">
                    <div className="text-[22px] font-semibold tracking-[-0.02em]">{h.date}</div>
                    <div className="mt-1 font-mono text-[11px] uppercase tracking-[0.1em] text-faint">
                      {h.weekday} · {d.total} {d.total === 1 ? "story" : "stories"}
                    </div>
                  </div>
                  <div className="relative">
                    <span aria-hidden className="absolute bottom-2 left-[7px] top-3 w-px bg-line-strong" />
                    <ul className="space-y-2">
                      {d.stories.map((s) => (
                        <TimelineItem key={s.id} story={s} />
                      ))}
                    </ul>
                    {d.total > d.stories.length && (
                      <p className="mt-3 pl-8 font-mono text-[11px] text-faint">
                        + {d.total - d.stories.length} more that day in the feed
                      </p>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
        </div>
      )}
    </section>
  );
}
