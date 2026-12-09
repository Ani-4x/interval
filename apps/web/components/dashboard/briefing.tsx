"use client";

import Link from "next/link";
import { motion } from "framer-motion";
import { ArrowRight, Cpu, Sparkles } from "lucide-react";
import type { RangeQuery } from "@interval/shared";
import { useBriefing } from "@/lib/queries";
import { categoryStyle } from "@/lib/categories";
import { Skeleton } from "@/components/ui/skeleton";
import { CategoryChip, SectionHeading, TimeStamp } from "@/components/story/bits";
import { EmptyState, ErrorState } from "./states";

function BriefingSkeleton() {
  return (
    <div className="ruled lg:grid-cols-[1.1fr_1fr]" aria-busy="true" aria-label="Composing briefing">
      <div className="space-y-4 p-6 sm:p-8">
        <Skeleton className="h-3 w-40" />
        <Skeleton className="h-10 w-11/12" />
        <Skeleton className="h-10 w-8/12" />
        <Skeleton className="mt-6 h-4 w-full" />
        <Skeleton className="h-4 w-10/12" />
        <p className="pt-4 font-mono text-[11px] uppercase tracking-[0.1em] text-faint">Composing your briefing…</p>
      </div>
      <div className="divide-y divide-line">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="flex gap-5 p-6">
            <Skeleton className="h-6 w-8" />
            <div className="flex-1 space-y-2">
              <Skeleton className="h-3 w-24" />
              <Skeleton className="h-5 w-10/12" />
              <Skeleton className="h-4 w-9/12" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function Briefing({ range }: { range: RangeQuery }) {
  const { data, isLoading, isError, error, refetch, isPlaceholderData } = useBriefing(range);
  const b = data?.briefing;

  return (
    <section aria-labelledby="briefing-title" className="mx-auto max-w-[1440px] px-4 pt-16 sm:px-6 lg:px-10 lg:pt-24">
      <SectionHeading index="01" kicker="Overview" title="The Tech Briefing" id="briefing-title">
        {b && (
          <p className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.08em] text-faint">
            {b.generatedBy === "llm" ? (
              <>
                <Sparkles className="size-3.5 text-accent" aria-hidden /> AI-generated · {b.model}
              </>
            ) : (
              <>
                <Cpu className="size-3.5" aria-hidden /> Auto-compiled from top stories
              </>
            )}
            <span aria-hidden>·</span>
            <TimeStamp iso={b.generatedAt} />
          </p>
        )}
      </SectionHeading>

      {isLoading ? (
        <BriefingSkeleton />
      ) : isError ? (
        <ErrorState error={error} onRetry={() => refetch()} />
      ) : !b ? (
        <div className="ruled">
          <EmptyState title="Nothing to brief yet" description="No developments were collected in this period. Try a longer time range." />
        </div>
      ) : (
        <motion.div
          key={b.generatedAt + b.headline}
          initial={{ opacity: 0 }}
          animate={{ opacity: isPlaceholderData ? 0.55 : 1 }}
          transition={{ duration: 0.3 }}
          className="ruled lg:grid-cols-[1.1fr_1fr]"
        >
          <div className="relative overflow-hidden p-6 sm:p-10 lg:sticky lg:top-36 lg:self-start light:bg-surface-2">
            <div className="eyebrow mb-5 text-accent">
              The big picture
            </div>
            <p className="font-display text-[30px] font-semibold leading-[1.05] tracking-[-0.03em] text-fg sm:text-[40px]">{b.headline}</p>
            <p className="mt-6 max-w-[60ch] text-[16px] leading-relaxed text-muted">{b.overview}</p>
            <p className="mt-8 font-mono text-[11px] uppercase tracking-[0.06em] text-faint">
              Distilled from {b.storyCount.toLocaleString("en-US")} developments
            </p>
          </div>
          <ol className="divide-y divide-line">
            {b.takeaways.map((t, i) => (
              <motion.li
                key={t.title}
                initial={{ opacity: 0, x: 12 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ delay: 0.05 * i, duration: 0.35 }}
                style={categoryStyle(t.category)}
                className="group relative flex gap-5 p-5 sm:p-6"
              >
                <span className="font-display pt-0.5 font-mono text-[13px] leading-none text-[color:var(--c)] tabular">{i + 1}</span>
                <div className="min-w-0 flex-1">
                  <CategoryChip id={t.category} size="xs" />
                  <h3 className="font-display mt-2 text-[18px] font-semibold leading-tight tracking-[-0.025em] text-fg">{t.title}</h3>
                  <p className="mt-1.5 text-[14px] leading-relaxed text-muted">{t.detail}</p>
                  {t.storyIds[0] && (
                    <Link
                      href={`/story/${t.storyIds[0]}`}
                      className="mt-2 inline-flex items-center gap-1 text-[12px] text-faint transition-colors hover:text-fg"
                    >
                      Read the story <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden />
                    </Link>
                  )}
                </div>
              </motion.li>
            ))}
          </ol>
        </motion.div>
      )}
    </section>
  );
}
