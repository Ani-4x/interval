"use client";

import { keepPreviousData, useInfiniteQuery, useQuery } from "@tanstack/react-query";
import type { RangeQuery, StoryResponse } from "@interval/shared";
import { api, type StoryListParams } from "./api";

const rangeKey = (r: RangeQuery) => [r.range, r.from ?? "", r.to ?? ""] as const;

export function useOverview(r: RangeQuery) {
  return useQuery({
    queryKey: ["overview", ...rangeKey(r)],
    queryFn: ({ signal }) => api.overview(r, signal),
    placeholderData: keepPreviousData,
  });
}

export function useBriefing(r: RangeQuery) {
  return useQuery({
    queryKey: ["briefing", ...rangeKey(r)],
    queryFn: ({ signal }) => api.briefing(r, signal),
    placeholderData: keepPreviousData,
    staleTime: 5 * 60_000,
  });
}

export function useTrending(r: RangeQuery) {
  return useQuery({
    queryKey: ["trending", ...rangeKey(r)],
    queryFn: ({ signal }) => api.trending(r, signal),
    placeholderData: keepPreviousData,
  });
}

export function useTimeline(r: RangeQuery) {
  return useQuery({
    queryKey: ["timeline", ...rangeKey(r)],
    queryFn: ({ signal }) => api.timeline(r, signal),
    placeholderData: keepPreviousData,
  });
}

const PAGE = 12;

export function useStoryFeed(p: Omit<StoryListParams, "offset" | "limit">) {
  return useInfiniteQuery({
    queryKey: ["stories", ...rangeKey(p), p.category ?? "", p.topic ?? "", p.q ?? "", p.sort ?? "top", p.sources?.join(",") ?? ""],
    queryFn: ({ pageParam, signal }) => api.stories({ ...p, limit: PAGE, offset: pageParam }, signal),
    initialPageParam: 0,
    getNextPageParam: (last) => last.nextOffset ?? undefined,
    placeholderData: keepPreviousData,
  });
}

export function useStory(id: string, initialData?: StoryResponse) {
  return useQuery({
    queryKey: ["story", id],
    queryFn: ({ signal }) => api.story(id, signal),
    // Server-rendered story data (from the page) hydrates the view without a second request.
    initialData,
    staleTime: initialData ? 60_000 : 0,
  });
}

export function useSearch(q: string, r: RangeQuery, enabled = true) {
  return useQuery({
    queryKey: ["search", q, ...rangeKey(r)],
    queryFn: ({ signal }) => api.search(q, r, signal),
    enabled: enabled && q.trim().length > 0,
    placeholderData: keepPreviousData,
  });
}

/** Ingestion status drives the live indicator; polled so freshness stays honest. */
export function useStatus() {
  return useQuery({
    queryKey: ["status"],
    queryFn: ({ signal }) => api.status(signal),
    refetchInterval: 60_000,
    staleTime: 30_000,
  });
}

/** Latest headlines for the ticker (range-independent). */
export function useLatest() {
  return useQuery({
    queryKey: ["latest"],
    queryFn: ({ signal }) => api.stories({ range: "7d", sort: "latest", limit: 16 }, signal),
    refetchInterval: 5 * 60_000,
  });
}
