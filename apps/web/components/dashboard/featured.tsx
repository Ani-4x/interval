"use client";

import Link from "next/link";
import { motion } from "framer-motion";
import { ArrowUpRight, Lightbulb } from "lucide-react";
import type { Story } from "@interval/shared";
import { categoryStyle } from "@/lib/categories";
import { cn } from "@/lib/utils";
import { Skeleton } from "@/components/ui/skeleton";
import { CategoryChip, DemoBadge, SectionHeading, SourceCount, TimeStamp, useSpotlight } from "@/components/story/bits";
import { EmptyState } from "./states";

type Size = "lead" | "wide" | "compact";


/** Bento layout on a 12-column ruled grid; size follows editorial rank. */
const LAYOUT: { size: Size; className: string }[] = [
  { size: "lead", className: "lg:col-span-7 lg:row-span-2" },
  { size: "wide", className: "lg:col-span-5" },
  { size: "wide", className: "lg:col-span-5" },
  { size: "compact", className: "lg:col-span-3" },
  { size: "compact", className: "lg:col-span-3" },
  { size: "compact", className: "lg:col-span-3" },
  { size: "compact", className: "lg:col-span-3" },
];

function FeatureCard({ story, rank, size, className }: { story: Story; rank: number; size: Size; className: string }) {
  const onMove = useSpotlight<HTMLElement>();
  const lead = size === "lead";
  return (
    <motion.article
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.45, delay: rank * 0.05, ease: [0.22, 1, 0.36, 1] }}
      onPointerMove={onMove}
      style={categoryStyle(story.category)}
      className={cn("spotlight group relative flex flex-col p-5 sm:p-7", lead && "sm:p-9", className)}
    >
      <div className="flex items-center justify-between gap-3">
        <CategoryChip id={story.category} size={lead ? "sm" : "xs"} />
        <span
          className={cn(
            "font-mono leading-none tabular text-faint",
            lead ? "text-[13px]" : "text-[11px]",
          )}
          aria-label={`Rank ${rank + 1}`}
        >
          {String(rank + 1).padStart(2, "0")}
        </span>
      </div>

      <h3
        className={cn(
          "mt-4 text-fg",
          lead
            ? "font-display text-[32px] font-semibold leading-[1.02] tracking-[-0.03em] sm:text-[42px] xl:text-[48px]"
            : size === "wide"
              ? "font-display text-[21px] font-semibold leading-[1.15] tracking-[-0.02em] sm:text-[26px]"
              : "font-display text-[17px] font-semibold leading-[1.2] tracking-[-0.015em]",
        )}
      >
        <Link href={`/story/${story.id}`} className="outline-none after:absolute after:inset-0 after:content-['']">
          {story.title}
        </Link>
      </h3>

      {size !== "compact" && story.summary && (
        <p className={cn("mt-3 text-muted", lead ? "max-w-[58ch] text-[16px] leading-relaxed sm:mt-5" : "line-clamp-3 text-[14px] leading-relaxed")}>
          {story.summary}
        </p>
      )}

      {lead && story.whyItMatters && (
        <p className="mt-5 flex max-w-[58ch] gap-2.5 border-l-2 border-[color:var(--c)] pl-4 text-[15px] leading-relaxed text-fg">
          <Lightbulb className="mt-0.5 size-4 shrink-0 text-[color:var(--c)]" aria-hidden />
          {story.whyItMatters}
        </p>
      )}

      <div className="mt-auto flex flex-wrap items-center gap-x-3 gap-y-1 pt-6 text-[12px] text-faint">
        <span className="text-muted">{story.primarySource}</span>
        <span aria-hidden>·</span>
        <TimeStamp iso={story.publishedAt} />
        {story.sourceCount > 1 && (
          <>
            <span aria-hidden>·</span>
            <SourceCount count={story.sourceCount} />
          </>
        )}
        {story.isDemo && <DemoBadge />}
        <a
          href={story.primaryUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="relative z-10 ml-auto inline-flex items-center gap-1 text-muted transition-colors hover:text-fg"
          aria-label={`Open original on ${story.primarySource} (new tab)`}
        >
          Original <ArrowUpRight className="size-3.5" aria-hidden />
        </a>
      </div>
    </motion.article>
  );
}

export function Featured({ stories, isLoading }: { stories: Story[] | undefined; isLoading: boolean }) {
  return (
    <section aria-labelledby="featured-title" className="mx-auto max-w-[1440px] px-4 pt-20 sm:px-6 lg:px-10 lg:pt-28">
      <SectionHeading index="02" kicker="Ranked by impact" title="Featured" id="featured-title" />
      {isLoading && !stories ? (
        <div className="ruled md:grid-cols-2 lg:grid-cols-12 lg:grid-rows-[auto_auto_auto]" aria-busy="true">
          {LAYOUT.map((l, i) => (
            <div key={i} className={cn("space-y-3 p-7", l.className)}>
              <Skeleton className="h-3 w-24" />
              <Skeleton className={l.size === "lead" ? "h-12 w-11/12" : "h-6 w-10/12"} />
              <Skeleton className="h-4 w-8/12" />
            </div>
          ))}
        </div>
      ) : !stories || stories.length === 0 ? (
        <div className="ruled">
          <EmptyState title="No featured stories in this period" description="Try widening the time range." />
        </div>
      ) : (
        <div className="ruled md:grid-cols-2 lg:grid-cols-12">
          {stories.slice(0, LAYOUT.length).map((s, i) => (
            <FeatureCard
              key={s.id}
              story={s}
              rank={i}
              size={LAYOUT[i]!.size}
              className={cn(LAYOUT[i]!.className, i === 0 && "md:col-span-2")}
            />
          ))}
        </div>
      )}
    </section>
  );
}
