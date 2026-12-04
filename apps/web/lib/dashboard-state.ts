"use client";

import { useCallback, useMemo, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { isCategoryId, isRangeKey, type CategoryId, type RangeQuery, type StorySort } from "@interval/shared";

export interface DashboardState {
  range: RangeQuery;
  category?: CategoryId;
  topic?: string;
  sort: StorySort;
  /** Restrict the feed to the signed-in user's followed sources. */
  mine?: boolean;
}

const SORTS: StorySort[] = ["top", "latest", "coverage"];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Dashboard filters live in the URL (shareable, back-button friendly). Updates use
 * router.replace without scrolling, so the dashboard re-queries without a page reload.
 */
export function useDashboardState() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const [isPending, startTransition] = useTransition();

  const state = useMemo<DashboardState>(() => {
    const r = params.get("range");
    const from = params.get("from") ?? undefined;
    const to = params.get("to") ?? undefined;
    let range: RangeQuery = { range: "7d" };
    if (isRangeKey(r)) {
      range = r === "custom" ? (from && to && DATE_RE.test(from) && DATE_RE.test(to) ? { range: r, from, to } : { range: "7d" }) : { range: r };
    }
    const category = params.get("category");
    const sort = params.get("sort") as StorySort | null;
    return {
      range,
      category: isCategoryId(category) ? category : undefined,
      topic: params.get("topic")?.slice(0, 80) || undefined,
      sort: sort && SORTS.includes(sort) ? sort : "top",
      mine: params.get("mine") === "1" || undefined,
    };
  }, [params]);

  const update = useCallback(
    (patch: Partial<DashboardState>) => {
      const next = { ...state, ...patch };
      const sp = new URLSearchParams();
      if (next.range.range !== "7d") sp.set("range", next.range.range);
      if (next.range.range === "custom" && next.range.from && next.range.to) {
        sp.set("from", next.range.from);
        sp.set("to", next.range.to);
      }
      if (next.category) sp.set("category", next.category);
      if (next.topic) sp.set("topic", next.topic);
      if (next.sort !== "top") sp.set("sort", next.sort);
      if (next.mine) sp.set("mine", "1");
      const qs = sp.toString();
      startTransition(() => router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false }));
    },
    [state, router, pathname],
  );

  return { state, update, isPending };
}

export function rangeHref(range: RangeQuery, extra: Record<string, string | undefined> = {}): string {
  const sp = new URLSearchParams();
  if (range.range !== "7d") sp.set("range", range.range);
  if (range.range === "custom" && range.from && range.to) {
    sp.set("from", range.from);
    sp.set("to", range.to);
  }
  for (const [k, v] of Object.entries(extra)) if (v) sp.set(k, v);
  const qs = sp.toString();
  return qs ? `/?${qs}` : "/";
}
