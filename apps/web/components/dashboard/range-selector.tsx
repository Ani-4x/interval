"use client";

import { useEffect, useRef, useState } from "react";
import { useIsFetching } from "@tanstack/react-query";
import { AnimatePresence, motion } from "framer-motion";
import { CalendarRange, Check } from "lucide-react";
import { MAX_CUSTOM_RANGE_DAYS, RANGE_OPTIONS, type RangeKey, type RangeQuery } from "@interval/shared";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { toDateInput } from "@/lib/format";
import { cn } from "@/lib/utils";

export function describeRange(r: RangeQuery): string {
  if (r.range === "custom" && r.from && r.to) {
    const f = (s: string) => new Date(`${s}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
    return `${f(r.from)} – ${f(r.to)}`;
  }
  return RANGE_OPTIONS.find((o) => o.key === r.range)?.label ?? "Past 7 days";
}

function CustomRange({ value, onApply }: { value: RangeQuery; onApply: (from: string, to: string) => void }) {
  const today = toDateInput(new Date());
  const weekAgo = toDateInput(new Date(Date.now() - 7 * 86_400_000));
  const [from, setFrom] = useState(value.from ?? weekAgo);
  const [to, setTo] = useState(value.to ?? today);
  const span = (new Date(to).getTime() - new Date(from).getTime()) / 86_400_000;
  const error =
    !from || !to
      ? "Choose both dates."
      : from > to
        ? "Start date must be before end date."
        : to > today
          ? "End date can’t be in the future."
          : span > MAX_CUSTOM_RANGE_DAYS
            ? `Ranges are limited to ${MAX_CUSTOM_RANGE_DAYS} days.`
            : null;

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (!error) onApply(from, to);
      }}
      className="space-y-4"
    >
      <div className="eyebrow">Custom range</div>
      <div className="grid grid-cols-2 gap-3">
        <label className="space-y-1.5 text-xs text-muted">
          <span>From</span>
          <input
            type="date"
            value={from}
            max={today}
            onChange={(e) => setFrom(e.target.value)}
            className="h-9 w-full rounded-[var(--radius-sm)] border border-line-strong bg-bg px-2.5 font-mono text-[13px] text-fg [color-scheme:inherit]"
          />
        </label>
        <label className="space-y-1.5 text-xs text-muted">
          <span>To</span>
          <input
            type="date"
            value={to}
            max={today}
            onChange={(e) => setTo(e.target.value)}
            className="h-9 w-full rounded-[var(--radius-sm)] border border-line-strong bg-bg px-2.5 font-mono text-[13px] text-fg [color-scheme:inherit]"
          />
        </label>
      </div>
      <p className={cn("min-h-4 text-xs", error ? "text-danger" : "text-faint")} role={error ? "alert" : undefined}>
        {error ?? `${Math.round(span) + 1} days selected`}
      </p>
      <Button type="submit" variant="accent" size="sm" className="w-full" disabled={Boolean(error)}>
        <Check /> Apply range
      </Button>
    </form>
  );
}

/**
 * The primary control of the page. Sticky under the header; changing it re-queries every section
 * in place (URL state + React Query), with a progress line while data loads.
 */
export function RangeSelector({ value, onChange }: { value: RangeQuery; onChange: (r: RangeQuery) => void }) {
  // Only dashboard data counts; background polling (status, ticker) shouldn't flash the progress bar.
  const fetching = useIsFetching({ predicate: (q) => !["status", "latest", "search", "story", "me"].includes(String(q.queryKey[0])) }) > 0;
  const [customOpen, setCustomOpen] = useState(false);
  const groupRef = useRef<HTMLDivElement>(null);
  const presets = RANGE_OPTIONS.filter((o) => o.key !== "custom");

  // Roving arrow-key navigation across the radio group.
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!["ArrowRight", "ArrowLeft", "Home", "End"].includes(e.key)) return;
    e.preventDefault();
    const keys: RangeKey[] = presets.map((p) => p.key);
    const idx = Math.max(0, keys.indexOf(value.range));
    const next =
      e.key === "Home" ? 0 : e.key === "End" ? keys.length - 1 : (idx + (e.key === "ArrowRight" ? 1 : -1) + keys.length) % keys.length;
    onChange({ range: keys[next]! });
    requestAnimationFrame(() => groupRef.current?.querySelector<HTMLButtonElement>(`[data-key="${keys[next]}"]`)?.focus());
  };

  const [stuck, setStuck] = useState(false);
  const sentinel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = sentinel.current;
    if (!el) return;
    const io = new IntersectionObserver(([entry]) => setStuck(!entry!.isIntersecting), { rootMargin: "-57px 0px 0px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  return (
    <>
      <div ref={sentinel} aria-hidden />
      <div
        className={cn(
          "sticky top-16 z-30 border-b border-line transition-colors duration-300",
          stuck ? "bg-bg/85 backdrop-blur-md supports-[backdrop-filter]:bg-bg/70" : "bg-transparent",
        )}
      >
        <div className="mx-auto flex max-w-[1440px] flex-col gap-3 px-4 py-3 sm:px-6 md:flex-row md:items-center md:justify-between lg:px-10">
          <div className="flex items-center gap-4">
            <span className="eyebrow hidden shrink-0 sm:inline">What did I miss in the</span>
            <div className="-mx-1 overflow-x-auto px-1 scrollbar-none">
              <div
                ref={groupRef}
                role="radiogroup"
                aria-label="Time range"
                onKeyDown={onKeyDown}
                className="relative flex w-max items-center rounded-[var(--radius-md)] border border-line-strong bg-surface p-1"
              >
                {presets.map((o) => {
                  const on = value.range === o.key;
                  return (
                    <button
                      key={o.key}
                      data-key={o.key}
                      role="radio"
                      aria-checked={on}
                      tabIndex={on || (value.range === "custom" && o.key === "7d") ? 0 : -1}
                      onClick={() => onChange({ range: o.key })}
                      className={cn(
                        "relative z-10 h-9 rounded-[var(--radius-sm)] px-3.5 text-[13px] font-medium transition-colors sm:px-4 sm:text-sm",
                        on ? "text-pop-fg" : "text-muted hover:text-fg",
                      )}
                    >
                      {on && (
                        <motion.span
                          layoutId="range-pill"
                          className="absolute inset-0 -z-10 rounded-[var(--radius-sm)] bg-pop"
                          transition={{ type: "spring", stiffness: 420, damping: 34 }}
                        />
                      )}
                      <span className="hidden sm:inline">{o.label.replace("Past ", "")}</span>
                      <span className="sm:hidden">{o.short}</span>
                    </button>
                  );
                })}
                <Popover open={customOpen} onOpenChange={setCustomOpen}>
                  <PopoverTrigger
                    className={cn(
                      "relative z-10 flex h-9 items-center gap-2 rounded-[var(--radius-sm)] px-3.5 text-[13px] font-medium transition-colors sm:text-sm",
                      value.range === "custom" ? "text-pop-fg" : "text-muted hover:text-fg",
                    )}
                    aria-label="Custom date range"
                  >
                    {value.range === "custom" && (
                      <motion.span
                        layoutId="range-pill"
                        className="absolute inset-0 -z-10 rounded-[var(--radius-sm)] bg-pop"
                        transition={{ type: "spring", stiffness: 420, damping: 34 }}
                      />
                    )}
                    <CalendarRange className="size-4" aria-hidden />
                    <span className="hidden sm:inline">Custom</span>
                  </PopoverTrigger>
                  <PopoverContent className="w-72" align="end">
                    <CustomRange
                      value={value}
                      onApply={(from, to) => {
                        onChange({ range: "custom", from, to });
                        setCustomOpen(false);
                      }}
                    />
                  </PopoverContent>
                </Popover>
              </div>
            </div>
          </div>
          <div className="flex items-center gap-3 font-mono text-[12px] text-muted" aria-live="polite">
            <AnimatePresence mode="wait" initial={false}>
              <motion.span
                key={describeRange(value)}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.18 }}
              >
                {describeRange(value)}
              </motion.span>
            </AnimatePresence>
            <span className={cn("text-faint transition-opacity", fetching ? "opacity-100" : "opacity-0")}>· updating</span>
          </div>
        </div>
        <div className="relative h-[3px] overflow-hidden" aria-hidden>
          <AnimatePresence>
            {fetching && (
              <motion.div
                key="bar"
                className="absolute inset-y-0 w-1/3 rounded-full bg-accent"
                initial={{ x: "-100%", opacity: 0 }}
                animate={{ x: "300%", opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ x: { repeat: Infinity, duration: 1.1, ease: "easeInOut" }, opacity: { duration: 0.2 } }}
              />
            )}
          </AnimatePresence>
        </div>
      </div>
    </>
  );
}
