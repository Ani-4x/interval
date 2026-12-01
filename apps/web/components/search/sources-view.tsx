"use client";

import { AlertCircle, CheckCircle2, CircleDashed, ExternalLink, RefreshCw } from "lucide-react";
import type { SourceStatus } from "@interval/shared";
import { useStatus } from "@/lib/queries";
import { fullDateTime, timeAgo } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/dashboard/states";
import { FRESHNESS_META, StatusDot } from "@/components/layout/freshness";
import { DemoBadge, useNow } from "@/components/story/bits";

const KIND_LABEL: Record<string, string> = {
  rss: "RSS / Atom",
  hackernews: "Public API",
  "github-search": "Public API",
  demo: "Demo",
};

function StatusIcon({ s }: { s: SourceStatus }) {
  if (s.status === "error") return <AlertCircle className="size-4 text-danger" aria-label="Error" />;
  if (s.status === "pending") return <CircleDashed className="size-4 text-faint" aria-label="Not fetched yet" />;
  if (s.status === "not_modified") return <RefreshCw className="size-4 text-live" aria-label="Unchanged since last check" />;
  return <CheckCircle2 className="size-4 text-live" aria-label="Healthy" />;
}

export function SourcesView() {
  const { data, isLoading, isError, error, refetch } = useStatus();
  const now = useNow(30_000);

  return (
    <div className="mx-auto max-w-[1100px] px-4 pb-10 pt-12 sm:px-6 lg:pt-16">
      <p className="eyebrow mb-4">Transparency</p>
      <h1 className="text-[40px] font-semibold leading-none tracking-[-0.03em] sm:text-[52px]">Sources &amp; data status</h1>
      <p className="mt-5 max-w-2xl text-[16px] leading-relaxed text-muted">
        Interval collects public RSS/Atom feeds and documented public APIs on a schedule, never on page load. Only headlines, short
        excerpts and links are stored; every story links back to its publisher.
      </p>

      {isLoading ? (
        <div className="mt-10 space-y-3">
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-64 w-full" />
        </div>
      ) : isError || !data ? (
        <ErrorState className="mt-10" error={error} onRetry={() => refetch()} />
      ) : (
        <>
          <dl className="mt-10 grid grid-cols-2 gap-px border border-line bg-line md:grid-cols-4">
            <div className="bg-bg p-5">
              <dt className="eyebrow">Freshness</dt>
              <dd className={cn("mt-2 flex items-center gap-2 text-[18px] font-semibold", FRESHNESS_META[data.freshness].color)}>
                <StatusDot freshness={data.freshness} /> {FRESHNESS_META[data.freshness].label}
              </dd>
            </div>
            <div className="bg-bg p-5">
              <dt className="eyebrow">Last collected</dt>
              <dd className="mt-2 text-[18px] font-semibold" title={data.lastSuccessAt ? fullDateTime(data.lastSuccessAt) : undefined}>
                {data.lastSuccessAt ? timeAgo(data.lastSuccessAt, now) : "Never"}
              </dd>
            </div>
            <div className="bg-bg p-5">
              <dt className="eyebrow">Stories stored</dt>
              <dd className="mt-2 text-[18px] font-semibold tabular">
                {data.totals.liveStories.toLocaleString("en-US")}
                {data.totals.demoStories > 0 && (
                  <span className="ml-2 text-[13px] font-normal text-warn">+{data.totals.demoStories} demo</span>
                )}
              </dd>
            </div>
            <div className="bg-bg p-5">
              <dt className="eyebrow">AI processing</dt>
              <dd className="mt-2 truncate text-[18px] font-semibold" title={data.ai.model ?? undefined}>
                {data.ai.provider === "none" ? "Heuristic only" : data.ai.model}
              </dd>
              <dd className="mt-1 text-[12px] text-faint">Embeddings: {data.ai.embeddings}</dd>
            </div>
          </dl>
          <p className="mt-3 text-[13px] text-faint">
            Collection runs every {data.intervalMinutes} minutes
            {data.nextRunAt ? ` · next run ${timeAgo(data.nextRunAt, now)}` : ""}
            {data.running ? " · running now" : ""}.
          </p>

          <section aria-labelledby="coverage-title" className="mt-10 rounded-[var(--radius-md)] border border-line p-5">
            <h2 id="coverage-title" className="eyebrow">Historical coverage</h2>
            <p className="mt-2 max-w-3xl text-[14px] leading-relaxed text-muted">
              {data.coverage.collectingSince ? (
                <>
                  Continuous collection since <strong className="font-medium text-fg">{fullDateTime(data.coverage.collectingSince)}</strong>. Windows
                  that start earlier are incomplete: RSS/Atom feeds only list their most recent entries, so older days include only what feeds
                  still showed on the first run
                  {data.coverage.backfilled.length > 0 ? ", plus backfilled history listed below." : ". No historical backfill has been run."}
                </>
              ) : (
                "Nothing has been collected yet."
              )}
            </p>
            {data.coverage.backfilled.length > 0 && (
              <ul className="mt-3 space-y-1 text-[13px] text-muted">
                {data.coverage.backfilled.map((b) => (
                  <li key={b.source}>
                    <span className="text-fg">{b.name}</span>: {b.from.slice(0, 10)} → {b.to.slice(0, 10)}
                    {b.status !== "complete" && <span className={b.status === "error" ? " text-danger" : " text-warn"}> ({b.status === "error" ? "stopped, resumable" : "in progress"})</span>}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <div className="mt-10 overflow-x-auto border border-line">
            <table className="w-full min-w-[640px] text-left text-[14px]">
              <caption className="sr-only">News sources and their collection status</caption>
              <thead className="border-b border-line bg-surface/50">
                <tr className="eyebrow">
                  <th scope="col" className="px-4 py-3 font-normal">Source</th>
                  <th scope="col" className="px-4 py-3 font-normal">Type</th>
                  <th scope="col" className="px-4 py-3 font-normal">Status</th>
                  <th scope="col" className="px-4 py-3 font-normal">Last fetched</th>
                  <th scope="col" className="px-4 py-3 text-right font-normal">Items</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {data.sources.map((s) => (
                  <tr key={s.slug} className="align-top">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        {s.homepage && !s.isDemo ? (
                          <a href={s.homepage} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 text-fg hover:underline">
                            {s.name} <ExternalLink className="size-3 text-faint" aria-hidden />
                          </a>
                        ) : (
                          <span className="text-fg">{s.name}</span>
                        )}
                        {s.isDemo && <DemoBadge />}
                      </div>
                      {s.error && <p className="mt-1 text-[12px] text-danger">{s.error}</p>}
                      {s.consecutiveFailures > 1 && (
                        <p className="mt-1 text-[12px] text-danger">Failed {s.consecutiveFailures} runs in a row</p>
                      )}
                      {s.status !== "error" && (s.lastAttempts ?? 1) > 1 && (
                        <p className="mt-1 text-[12px] text-faint">Recovered after {s.lastAttempts} attempts</p>
                      )}
                    </td>
                    <td className="px-4 py-3 text-muted">
                      {KIND_LABEL[s.kind] ?? s.kind}
                      {!s.isDemo && (
                        <span className="block text-[12px] text-faint">{s.supportsBackfill ? "History: backfillable" : "History: recent entries only"}</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <span className="inline-flex items-center gap-2 text-muted">
                        <StatusIcon s={s} />
                        {s.isDemo ? "Sample" : s.status === "not_modified" ? "Unchanged" : s.status === "ok" ? "Healthy" : s.status === "error" ? "Failing" : "Waiting"}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-muted tabular" title={s.lastFetchedAt ? fullDateTime(s.lastFetchedAt) : undefined}>
                      {s.isDemo ? "—" : s.lastFetchedAt ? timeAgo(s.lastFetchedAt, now) : "Never"}
                    </td>
                    <td className="px-4 py-3 text-right text-muted tabular">{s.isDemo ? "—" : (s.lastItemCount ?? "—")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
