"use client";

import { useCallback, useEffect, useState } from "react";
import { CATEGORIES, type CategoryId } from "@interval/shared";
import { FlaskConical } from "lucide-react";
import { CATEGORY_ICONS, categoryStyle } from "@/lib/categories";
import { fullDateTime, timeAgo } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

export function CategoryChip({
  id,
  size = "sm",
  className,
  short = false,
}: {
  id: CategoryId;
  size?: "xs" | "sm";
  className?: string;
  short?: boolean;
}) {
  const Icon = CATEGORY_ICONS[id];
  return (
    <span
      style={categoryStyle(id)}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-[4px] bg-[color:color-mix(in_oklab,var(--c)_12%,transparent)] px-1.5 py-0.5 font-mono font-medium uppercase tracking-[0.05em] text-[color:var(--c)] light:ring-1 light:ring-inset light:ring-current/35",
        size === "xs" ? "text-[10px]" : "text-[11px]",
        className,
      )}
    >
      <Icon className={size === "xs" ? "size-3" : "size-3.5"} aria-hidden />
      {short ? CATEGORIES[id].short : CATEGORIES[id].label}
    </span>
  );
}

export function DemoBadge({ className }: { className?: string }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span
          tabIndex={0}
          className={cn(
            "inline-flex items-center gap-1 rounded-[2px] border border-warn/40 bg-warn/10 px-1.5 py-px font-mono text-[10px] uppercase tracking-[0.1em] text-warn",
            className,
          )}
        >
          <FlaskConical className="size-3" aria-hidden />
          Demo
        </span>
      </TooltipTrigger>
      <TooltipContent>Demonstration data — not a real news story.</TooltipContent>
    </Tooltip>
  );
}

/** Re-renders periodically so relative timestamps stay accurate. */
export function useNow(intervalMs = 60_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}

export function TimeStamp({ iso, className, prefix }: { iso: string; className?: string; prefix?: string }) {
  const now = useNow();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  return (
    <time dateTime={iso} title={fullDateTime(iso)} className={cn("tabular", className)} suppressHydrationWarning>
      {prefix}
      {mounted ? timeAgo(iso, now) : new Date(iso).toISOString().slice(0, 10)}
    </time>
  );
}

/** Pointer-tracking spotlight: sets --mx/--my on the element for the `.spotlight` CSS effect. */
export function useSpotlight<T extends HTMLElement>() {
  return useCallback((e: React.PointerEvent<T>) => {
    const el = e.currentTarget;
    const r = el.getBoundingClientRect();
    el.style.setProperty("--mx", `${e.clientX - r.left}px`);
    el.style.setProperty("--my", `${e.clientY - r.top}px`);
  }, []);
}

export function SourceCount({ count, className }: { count: number; className?: string }) {
  if (count <= 1) return <span className={cn("text-faint", className)}>1 source</span>;
  return (
    <span className={cn("inline-flex items-center gap-1.5", className)}>
      <span className="flex -space-x-1" aria-hidden>
        {Array.from({ length: Math.min(count, 4) }).map((_, i) => (
          <span key={i} className="size-2 rounded-full border border-bg bg-[color:var(--c,var(--accent))]" style={{ opacity: 1 - i * 0.18 }} />
        ))}
      </span>
      {count} sources
    </span>
  );
}

export function SectionHeading({
  index,
  title,
  kicker,
  children,
  id,
}: {
  index: string;
  title: string;
  kicker?: string;
  children?: React.ReactNode;
  id?: string;
}) {
  return (
    <div className="mb-6 flex flex-col gap-4 sm:mb-8 sm:flex-row sm:items-end sm:justify-between">
      <div className="flex items-end gap-4">
        <span aria-hidden className="pb-1 font-mono text-[13px] text-accent">
          {index}
        </span>
        <div>
          {kicker && <div className="eyebrow mb-1.5">{kicker}</div>}
          <h2 id={id} className="font-display text-[30px] font-semibold leading-none tracking-[-0.03em] sm:text-[38px]">
            {title}
          </h2>
        </div>
      </div>
      {children}
    </div>
  );
}
