"use client";

import Link from "next/link";
import { useLatest, useStatus } from "@/lib/queries";
import { timeAgo } from "@/lib/format";
import { FRESHNESS_META, StatusDot } from "./freshness";
import { useNow } from "@/components/story/bits";

/**
 * Scrolling headline ticker. The label and dot reflect real data freshness from /api/status;
 * items are the most recently published stories. Pauses on hover/focus; static under reduced motion.
 */
export function Ticker() {
  const { data } = useLatest();
  const { data: status, isError } = useStatus();
  const now = useNow();
  const items = data?.items ?? [];
  const freshness = isError ? "offline" : (status?.freshness ?? "unknown");

  if (!data && !isError) return <div className="h-10 border-b border-line bg-bg-elev" aria-hidden />;
  if (items.length === 0) return null;

  const duration = Math.max(40, items.length * 7);
  const row = (hidden: boolean) =>
    items.map((s) => (
      <li key={`${hidden ? "b" : "a"}-${s.id}`} className={`flex shrink-0 items-center gap-2.5 pr-10 ${hidden ? "motion-reduce:hidden" : ""}`} aria-hidden={hidden || undefined}>
        <span className="size-1 rounded-full bg-faint" aria-hidden />
        <span className="font-mono text-[11px] tabular text-faint">{timeAgo(s.publishedAt, now)}</span>
        <Link href={`/story/${s.id}`} tabIndex={hidden ? -1 : undefined} className="text-[13px] text-fg/85 underline-offset-4 transition-colors hover:text-fg hover:underline">
          {s.title}
        </Link>
        {s.isDemo && <span className="font-mono text-[10px] uppercase text-warn">demo</span>}
      </li>
    ));

  return (
    <div className="relative flex h-10 items-center overflow-hidden border-b border-line bg-bg-elev text-muted" role="region" aria-label="Latest headlines">
      <div className="z-10 flex h-full shrink-0 items-center gap-2 border-r border-line bg-bg-elev px-4 text-fg">
        <StatusDot freshness={freshness} />
        <span className="font-mono text-[12px] font-bold uppercase tracking-[0.1em]">
          {freshness === "live" ? "Live" : freshness === "demo" ? "Demo" : "Latest"}
        </span>
        <span className="sr-only">{FRESHNESS_META[freshness].description}</span>
      </div>
      <div className="group relative flex-1 overflow-hidden [mask-image:linear-gradient(to_right,black_92%,transparent)]">
        <ul
          className="flex w-max animate-marquee items-center pl-6 group-hover:[animation-play-state:paused] group-focus-within:[animation-play-state:paused] motion-reduce:w-auto motion-reduce:animate-none motion-reduce:overflow-x-auto"
          style={{ ["--marquee-duration" as string]: `${duration}s` }}
        >
          {row(false)}
          {row(true)}
        </ul>
      </div>
    </div>
  );
}
