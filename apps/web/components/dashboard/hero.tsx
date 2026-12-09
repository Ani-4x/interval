"use client";

import { useEffect, useMemo, useState } from "react";
import { animate, motion, useMotionValue, useTransform } from "framer-motion";
import { CATEGORIES, type CategoryId, type OverviewResponse } from "@interval/shared";
import { categoryStyle } from "@/lib/categories";
import { compactNumber } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

function AnimatedNumber({ value, className }: { value: number; className?: string }) {
  const mv = useMotionValue(0);
  const rounded = useTransform(mv, (v) => Math.round(v).toLocaleString("en-US"));
  useEffect(() => {
    const controls = animate(mv, value, { duration: 0.9, ease: [0.22, 1, 0.36, 1] });
    return () => controls.stop();
  }, [value, mv]);
  return <motion.span className={cn("tabular", className)}>{rounded}</motion.span>;
}

function useToday() {
  const [label, setLabel] = useState<string | null>(null);
  useEffect(() => {
    setLabel(new Date().toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" }));
  }, []);
  return label;
}

/** Developments over time inside the selected range — the hero's animated visual is real data. */
function SignalHistogram({ data }: { data: OverviewResponse["histogram"] }) {
  const max = Math.max(1, ...data.buckets.map((b) => b.count));
  const [hover, setHover] = useState<number | null>(null);
  const hourly = data.bucketMs <= 3_600_000;
  const fmt = (iso: string) =>
    new Date(iso).toLocaleString("en-US", hourly ? { weekday: "short", hour: "numeric" } : { month: "short", day: "numeric", ...(data.bucketMs < 86_400_000 ? { hour: "numeric" } : {}) });
  const active = hover !== null ? data.buckets[hover] : null;
  const total = data.buckets.reduce((s, b) => s + b.count, 0);

  return (
    <div className="relative">
      <div className="mb-4 flex items-baseline justify-between font-mono text-[11px] font-medium uppercase tracking-[0.08em] text-faint">
        <span>Signal · developments per {hourly ? "hour" : data.bucketMs < 86_400_000 ? "6 hours" : "day"}</span>
        <span className="tabular text-muted" aria-live="polite">
          {active ? `${fmt(active.t)} — ${active.count}` : `${total} total`}
        </span>
      </div>
      <div
        className="flex h-36 items-end gap-[3px] border-b border-line-strong sm:h-48"
        role="img"
        aria-label={`Histogram of ${total} developments across the selected period`}
        onPointerLeave={() => setHover(null)}
      >
        {data.buckets.map((b, i) => {
          const h = b.count === 0 ? 2 : 6 + (b.count / max) * 94;
          return (
            <div key={b.t} className="relative flex h-full flex-1 items-end" onPointerEnter={() => setHover(i)}>
              <motion.div
                initial={{ scaleY: 0 }}
                animate={{ scaleY: 1 }}
                transition={{ duration: 0.6, delay: Math.min(i * 0.008, 0.5), ease: [0.22, 1, 0.36, 1] }}
                style={{ height: `${h}%`, transformOrigin: "bottom" }}
                className={cn(
                  "w-full rounded-t-[2px] transition-colors duration-150",
                  b.count === 0 ? "bg-line" : hover === i ? "bg-fg" : "bg-accent/80",
                )}
              />
            </div>
          );
        })}
      </div>
      <div className="mt-2 flex justify-between font-mono text-[10px] text-faint">
        <span>{data.buckets[0] ? fmt(data.buckets[0].t) : ""}</span>
        <span>Now</span>
      </div>
    </div>
  );
}

function CategoryBar({ categories, onSelect }: { categories: OverviewResponse["categories"]; onSelect: (id: CategoryId) => void }) {
  const total = categories.reduce((s, c) => s + c.count, 0);
  if (total === 0) return null;
  return (
    <div className="mt-6">
      <div className="eyebrow mb-2">Mix by category</div>
      <div className="flex h-2 w-full gap-[3px]">
        {categories.map((c) => (
          <Tooltip key={c.category}>
            <TooltipTrigger asChild>
              <button
                onClick={() => onSelect(c.category)}
                style={{ ...categoryStyle(c.category), width: `${(c.count / total) * 100}%` }}
                className="h-full min-w-[8px] rounded-full bg-[color:var(--c)] opacity-85 transition-opacity hover:opacity-100"
                aria-label={`${CATEGORIES[c.category].label}: ${c.count} developments. Filter feed.`}
              />
            </TooltipTrigger>
            <TooltipContent>
              {CATEGORIES[c.category].label} · {c.count}
            </TooltipContent>
          </Tooltip>
        ))}
      </div>
    </div>
  );
}

export function Hero({
  data,
  isLoading,
  rangeLabel,
  onCategory,
}: {
  data: OverviewResponse | undefined;
  isLoading: boolean;
  rangeLabel: string;
  onCategory: (id: CategoryId) => void;
}) {
  const today = useToday();
  const stats = data?.stats;
  const statItems = useMemo(
    () =>
      stats
        ? [
            { label: "Developments", value: stats.developments, primary: true },
            { label: "Articles merged", value: stats.articles },
            { label: "Sources", value: stats.sources },
            { label: "High impact", value: stats.highImpact },
          ]
        : [],
    [stats],
  );

  return (
    <section aria-labelledby="hero-title" className="relative overflow-hidden border-b border-line light:border-line-strong">
      <div className="relative mx-auto grid max-w-[1440px] gap-12 px-4 pb-14 pt-12 sm:px-6 sm:pt-16 lg:grid-cols-[1.25fr_1fr] lg:gap-16 lg:px-10 lg:pb-20 lg:pt-20">
        <div>
          <div className="eyebrow flex flex-wrap items-center gap-3">
            <span className="text-fg/80" suppressHydrationWarning>
              {today ?? " "}
            </span>
            <span className="h-px w-8 bg-line-strong" aria-hidden />
            <span>Your catch-up, {rangeLabel.toLowerCase()}</span>
          </div>
          <h1
            id="hero-title"
            className="font-display mt-7 text-[44px] font-semibold leading-[0.98] tracking-[-0.04em] sm:text-[64px] lg:text-[76px] xl:text-[84px]"
          >
            The tech
            <br />
            world
            <br />
            <span className="text-accent light:bg-pop light:px-2 light:text-pop-fg">
              doesn’t wait.
            </span>
          </h1>
          <p className="mt-8 max-w-xl text-[17px] leading-relaxed text-muted sm:text-[18px]">
            Interval reads the feeds, changelogs and research so you don’t have to. It squashes duplicate coverage into single
            stories, ranks <span className="font-semibold text-fg underline decoration-accent/60 decoration-1 underline-offset-[5px]">what actually matters</span>,
            and tells you what you missed.
          </p>

          <dl className="mt-10 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {isLoading && !stats
              ? Array.from({ length: 4 }).map((_, i) => (
                  <div key={i} className="sticker bg-surface p-4">
                    <Skeleton className="mb-3 h-3 w-20" />
                    <Skeleton className="h-8 w-14" />
                  </div>
                ))
              : statItems.map((s) => (
                  <div
                    key={s.label}
                    className={cn("sticker bg-surface p-4", s.primary && "light:bg-pop")}
                  >
                    <dt className={cn("font-mono text-[10px] font-medium uppercase tracking-[0.08em]", "text-faint")}>
                      {s.label}
                    </dt>
                    <dd className={cn("font-display mt-2 text-[34px] font-semibold leading-none tracking-[-0.03em]", s.primary && "text-accent light:text-pop-fg")}>
                      {s.value >= 10_000 ? compactNumber(s.value) : <AnimatedNumber value={s.value} />}
                    </dd>
                  </div>
                ))}
          </dl>
        </div>

        <div className="flex flex-col justify-end">
          <div className="sticker bg-surface p-5 sm:p-6 light:bg-surface-2 light:shadow-[4px_4px_0_var(--line-strong)]">
            {data ? (
              <>
                <SignalHistogram data={data.histogram} />
                <CategoryBar categories={data.categories} onSelect={onCategory} />
              </>
            ) : (
              <div aria-hidden>
                <Skeleton className="mb-3 h-3 w-48" />
                <div className="flex h-48 items-end gap-[3px]">
                  {Array.from({ length: 28 }).map((_, i) => (
                    <Skeleton key={i} className="flex-1" style={{ height: `${20 + ((i * 37) % 70)}%` }} />
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
