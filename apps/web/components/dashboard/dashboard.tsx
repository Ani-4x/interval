"use client";

import { useCallback } from "react";
import type { CategoryId } from "@interval/shared";
import { useDashboardState } from "@/lib/dashboard-state";
import { useOverview } from "@/lib/queries";
import { Hero } from "./hero";
import { RangeSelector, describeRange } from "./range-selector";
import { Briefing } from "./briefing";
import { Featured } from "./featured";
import { Trending } from "./trending";
import { Feed } from "./feed";
import { Timeline } from "./timeline";
import { ErrorState } from "./states";
import { CoverageNote } from "./coverage-note";

function scrollToFeed() {
  requestAnimationFrame(() => {
    const el = document.getElementById("feed");
    if (!el) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
  });
}

export function Dashboard() {
  const { state, update } = useDashboardState();
  const overview = useOverview(state.range);

  const filterCategory = useCallback(
    (id: CategoryId) => {
      update({ category: id });
      scrollToFeed();
    },
    [update],
  );
  const filterTopic = useCallback(
    (name: string) => {
      update({ topic: state.topic?.toLowerCase() === name.toLowerCase() ? undefined : name });
      scrollToFeed();
    },
    [update, state.topic],
  );

  return (
    <>
      <Hero data={overview.data} isLoading={overview.isLoading} rangeLabel={describeRange(state.range)} onCategory={filterCategory} />
      <RangeSelector value={state.range} onChange={(range) => update({ range })} />
      <CoverageNote coverage={overview.data?.meta.coverage} />
      {overview.isError && !overview.data && (
        <div className="mx-auto max-w-[1440px] px-4 pt-10 sm:px-6 lg:px-10">
          <ErrorState error={overview.error} onRetry={() => overview.refetch()} />
        </div>
      )}
      <Briefing range={state.range} />
      <Featured stories={overview.data?.featured} isLoading={overview.isLoading} />
      <Trending range={state.range} activeTopic={state.topic} onTopic={filterTopic} />
      <Feed
        range={state.range}
        category={state.category}
        topic={state.topic}
        sort={state.sort}
        mine={state.mine}
        counts={overview.data?.categories}
        onChange={(patch) => update(patch)}
      />
      <Timeline range={state.range} />
    </>
  );
}
