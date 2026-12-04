"use client";

import { useMemo } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { AccountUser, CategoryId, MySourcesResponse, NewsletterFrequency, SavedStoriesResponse, Story } from "@interval/shared";
import { accountApi } from "./api";

export const accountKeys = {
  me: ["me"] as const,
  saved: ["me", "saved"] as const,
  sources: ["me", "sources"] as const,
  alerts: ["me", "alerts"] as const,
};

/** The signed-in user, or null for anonymous visitors (accounts are optional). */
export function useMe() {
  const q = useQuery({
    queryKey: accountKeys.me,
    queryFn: ({ signal }) => accountApi.me(signal),
    staleTime: 5 * 60_000,
  });
  return { user: q.data?.user ?? null, isLoading: q.isLoading, isError: q.isError };
}

export function useSaved(enabled = true) {
  return useQuery({ queryKey: accountKeys.saved, queryFn: ({ signal }) => accountApi.saved(signal), enabled });
}

/** Saved-story IDs for bookmark toggles; empty for anonymous visitors. */
export function useSavedIds(): Set<string> {
  const { user } = useMe();
  const { data } = useSaved(Boolean(user));
  return useMemo(() => new Set(data?.items.map((i) => i.story.id) ?? []), [data]);
}

export function useToggleSave() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ story, saved }: { story: Story; saved: boolean }) => (saved ? accountApi.unsave(story.id) : accountApi.save(story.id)),
    // Optimistic: the bookmark flips instantly; rolled back on error.
    onMutate: async ({ story, saved }) => {
      await qc.cancelQueries({ queryKey: accountKeys.saved });
      const prev = qc.getQueryData<SavedStoriesResponse>(accountKeys.saved);
      qc.setQueryData<SavedStoriesResponse>(accountKeys.saved, (old) => {
        const items = old?.items ?? [];
        return {
          items: saved ? items.filter((i) => i.story.id !== story.id) : [{ story, savedAt: new Date().toISOString() }, ...items],
        };
      });
      return { prev };
    },
    onError: (_err, _v, ctx) => {
      if (ctx?.prev) qc.setQueryData(accountKeys.saved, ctx.prev);
    },
    onSettled: () => qc.invalidateQueries({ queryKey: accountKeys.saved }),
  });
}

export function useMySources(enabled = true) {
  return useQuery({ queryKey: accountKeys.sources, queryFn: ({ signal }) => accountApi.sources(signal), enabled });
}

export function useSetMySources() {
  const qc = useQueryClient();
  return useMutation({
    // Serialised so rapid toggles reach the server in order (last click wins).
    scope: { id: "my-sources" },
    mutationFn: (slugs: string[]) => accountApi.setSources(slugs),
    onError: () => qc.invalidateQueries({ queryKey: accountKeys.sources }),
    onSuccess: (data, slugs) => {
      // Only adopt the server's answer if no newer change was made meanwhile.
      const cur = qc.getQueryData<MySourcesResponse>(accountKeys.sources);
      if (cur && [...cur.slugs].sort().join() === [...slugs].sort().join()) qc.setQueryData(accountKeys.sources, data);
    },
  });
}

/** Toggles one followed source, updating the cache synchronously so quick successive clicks compose. */
export function useToggleMySource() {
  const qc = useQueryClient();
  const set = useSetMySources();
  const apply = (slugs: string[]) => {
    void qc.cancelQueries({ queryKey: accountKeys.sources });
    qc.setQueryData<MySourcesResponse>(accountKeys.sources, { slugs });
    set.mutate(slugs);
  };
  return {
    toggle: (slug: string) => {
      const cur = new Set(qc.getQueryData<MySourcesResponse>(accountKeys.sources)?.slugs ?? []);
      if (cur.has(slug)) cur.delete(slug);
      else cur.add(slug);
      apply([...cur]);
    },
    setAll: apply,
    isPending: set.isPending,
  };
}

export function useAlerts(enabled = true) {
  return useQuery({ queryKey: accountKeys.alerts, queryFn: ({ signal }) => accountApi.alerts(signal), enabled });
}

export function useAlertMutations() {
  const qc = useQueryClient();
  const invalidate = () => qc.invalidateQueries({ queryKey: accountKeys.alerts });
  return {
    create: useMutation({ mutationFn: (b: { query: string; category?: CategoryId | null }) => accountApi.createAlert(b), onSuccess: invalidate }),
    toggle: useMutation({ mutationFn: ({ id, enabled }: { id: string; enabled: boolean }) => accountApi.updateAlert(id, { enabled }), onSuccess: invalidate }),
    remove: useMutation({ mutationFn: (id: string) => accountApi.deleteAlert(id), onSuccess: invalidate }),
  };
}

export function useUpdateMe() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (b: { name?: string | null; newsletter?: NewsletterFrequency }) => accountApi.updateMe(b),
    onSuccess: (data) => qc.setQueryData(accountKeys.me, data),
  });
}

/** Clears every personal query after sign-out or account deletion. */
export function useSignOut() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => accountApi.logout(),
    onSettled: () => {
      qc.removeQueries({ queryKey: ["me"] });
      qc.setQueryData(accountKeys.me, { user: null });
    },
  });
}

/** Development only: the email-confirmation link returned by a password sign-up (no SMTP configured). */
export const DEV_VERIFY_LINK_KEY = ["dev-verify-link"] as const;

export function setSignedIn(qc: ReturnType<typeof useQueryClient>, user: AccountUser) {
  qc.removeQueries({ queryKey: ["me"] });
  qc.setQueryData(accountKeys.me, { user });
}

export function initials(user: Pick<AccountUser, "name" | "email">): string {
  const src = user.name?.trim() || user.email;
  const parts = src.split(/[\s@._-]+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "?") + (user.name && parts[1] ? parts[1][0] : "")).toUpperCase();
}

/** Login URL that returns to the current page afterwards. */
export function loginHref(next?: string): string {
  return next && next !== "/" ? `/login?next=${encodeURIComponent(next)}` : "/login";
}
