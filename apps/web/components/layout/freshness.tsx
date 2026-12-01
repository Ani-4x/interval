"use client";

import Link from "next/link";
import type { Freshness } from "@interval/shared";
import { ArrowRight, Loader2 } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useStatus } from "@/lib/queries";
import { fullDateTime, timeAgo } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useNow } from "@/components/story/bits";

export const FRESHNESS_META: Record<Freshness | "unknown", { label: string; color: string; pulse: boolean; description: string }> = {
  live: { label: "Live", color: "text-live", pulse: true, description: "Sources are being collected on schedule." },
  stale: { label: "Delayed", color: "text-warn", pulse: false, description: "The last successful collection is older than expected." },
  offline: { label: "Offline", color: "text-faint", pulse: false, description: "No recent collection. News may be out of date." },
  demo: { label: "Demo data", color: "text-warn", pulse: false, description: "Showing demonstration data until real news has been collected." },
  unknown: { label: "Connecting", color: "text-faint", pulse: false, description: "Checking data freshness…" },
};

export function StatusDot({ freshness, className }: { freshness: Freshness | "unknown"; className?: string }) {
  const meta = FRESHNESS_META[freshness];
  return (
    <span
      aria-hidden
      className={cn("inline-block size-2 shrink-0 rounded-full bg-current", meta.color, meta.pulse && "animate-pulse-dot", className)}
    />
  );
}

export function FreshnessIndicator() {
  const { data, isError } = useStatus();
  const now = useNow(30_000);
  const freshness: Freshness | "unknown" = isError ? "offline" : (data?.freshness ?? "unknown");
  const meta = FRESHNESS_META[freshness];
  const updated = data?.lastSuccessAt ? timeAgo(data.lastSuccessAt, now) : null;
  const okSources = data?.sources.filter((s) => !s.isDemo && s.status !== "error" && s.status !== "pending").length ?? 0;
  const errSources = data?.sources.filter((s) => !s.isDemo && s.status === "error").length ?? 0;

  return (
    <Popover>
      <PopoverTrigger
        className="flex h-9 items-center gap-2 rounded-[var(--radius-sm)] px-2.5 font-mono text-[11px] uppercase tracking-[0.08em] text-muted transition-colors hover:bg-surface-2 hover:text-fg"
        aria-label={`Data freshness: ${meta.label}${updated ? `, updated ${updated}` : ""}`}
      >
        <StatusDot freshness={freshness} />
        <span className={cn("hidden sm:inline", meta.color)}>{meta.label}</span>
        {updated && freshness !== "demo" && <span className="hidden text-faint md:inline">· {updated}</span>}
        {data?.running && <Loader2 className="size-3 animate-spin text-faint" aria-label="Collecting now" />}
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80">
        <div className="mb-3 flex items-center gap-2">
          <StatusDot freshness={freshness} />
          <span className={cn("font-mono text-xs uppercase tracking-[0.1em]", meta.color)}>{meta.label}</span>
        </div>
        <p className="text-sm text-muted">{isError ? "The Interval API isn't reachable." : meta.description}</p>
        {data && (
          <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 border-t border-line pt-4 text-xs">
            <div>
              <dt className="eyebrow mb-1">Last collected</dt>
              <dd className="text-fg" title={data.lastSuccessAt ? fullDateTime(data.lastSuccessAt) : undefined}>
                {data.lastSuccessAt ? timeAgo(data.lastSuccessAt, now) : "Never"}
              </dd>
            </div>
            <div>
              <dt className="eyebrow mb-1">Next run</dt>
              <dd className="text-fg">{data.running ? "Running now" : data.nextRunAt ? timeAgo(data.nextRunAt, now) : "Not scheduled"}</dd>
            </div>
            <div>
              <dt className="eyebrow mb-1">Sources</dt>
              <dd className="text-fg tabular">
                {okSources} healthy{errSources > 0 && <span className="text-danger"> · {errSources} failing</span>}
              </dd>
            </div>
            <div>
              <dt className="eyebrow mb-1">AI</dt>
              <dd className="truncate text-fg" title={data.ai.model ?? undefined}>
                {data.ai.provider === "none" ? "Heuristic" : data.ai.model}
              </dd>
            </div>
          </dl>
        )}
        <Link href="/sources" className="mt-4 inline-flex items-center gap-1.5 text-xs text-accent hover:underline">
          Sources &amp; data status <ArrowRight className="size-3.5" />
        </Link>
      </PopoverContent>
    </Popover>
  );
}
