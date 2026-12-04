"use client";

import Link from "next/link";
import { useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowRight, Bell, BellOff, Bookmark, Check, KeyRound, Loader2, Mail, MailWarning, Plus, Rss, Settings, Trash2, X } from "lucide-react";
import { CATEGORIES, CATEGORY_LIST, PASSWORD_MAX, PASSWORD_MIN, isCategoryId, type AccountUser, type CategoryId, type NewsletterFrequency } from "@interval/shared";
import {
  DEV_VERIFY_LINK_KEY,
  accountKeys,
  useAlertMutations,
  useAlerts,
  useMe,
  useMySources,
  useSaved,
  useSignOut,
  useToggleMySource,
  useUpdateMe,
} from "@/lib/account";
import { accountApi } from "@/lib/api";
import { useStatus } from "@/lib/queries";
import { fullDateTime, timeAgo } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState, ErrorState } from "@/components/dashboard/states";
import { NewsCard } from "@/components/story/news-card";
import { inputClass } from "./auth-view";

const TABS = [
  { id: "saved", label: "Saved", Icon: Bookmark },
  { id: "sources", label: "My sources", Icon: Rss },
  { id: "alerts", label: "Alerts", Icon: Bell },
  { id: "newsletter", label: "Newsletter", Icon: Mail },
  { id: "settings", label: "Settings", Icon: Settings },
] as const;
type TabId = (typeof TABS)[number]["id"];

export function AccountView() {
  const { user, isLoading } = useMe();
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const tabParam = params.get("tab");
  const tab: TabId = TABS.some((t) => t.id === tabParam) ? (tabParam as TabId) : "saved";
  const welcome = params.get("welcome") === "1";

  if (isLoading)
    return (
      <div className="mx-auto max-w-[1100px] space-y-4 px-4 pt-16 sm:px-6">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-64 w-full" />
      </div>
    );

  if (!user)
    return (
      <div className="mx-auto max-w-[1100px] px-4 pt-16 sm:px-6">
        <EmptyState
          title="Sign in to personalize Interval"
          description="Accounts are optional. Sign in to save stories, follow sources, set alerts and get the newsletter."
          action={
            <Link href={`/login?next=${encodeURIComponent(`/account?tab=${tab}`)}`} className="text-sm font-medium text-accent hover:underline">
              Sign in or create an account
            </Link>
          }
        />
      </div>
    );

  return (
    <div className="mx-auto max-w-[1100px] px-4 pb-16 pt-12 sm:px-6 lg:pt-16">
      <p className="eyebrow mb-4">Your Interval</p>
      <h1 className="text-[36px] font-semibold leading-none tracking-[-0.03em] sm:text-[46px]">{user.name ? `Hi, ${user.name}` : "Your account"}</h1>
      {welcome && (
        <div role="status" className="mt-6 flex items-start justify-between gap-4 border border-accent/40 bg-accent/[0.06] p-4 text-[14px]">
          <p>
            <span className="font-medium text-fg">Welcome to Interval.</span>{" "}
            <span className="text-muted">Start by following a few sources below, then set up alerts or the newsletter.</span>
          </p>
          <button aria-label="Dismiss" onClick={() => router.replace(`${pathname}?tab=${tab}`, { scroll: false })} className="text-faint hover:text-fg">
            <X className="size-4" />
          </button>
        </div>
      )}
      {!user.emailVerified && <VerifyEmailBanner email={user.email} />}

      <nav aria-label="Account sections" className="-mx-4 mt-8 overflow-x-auto px-4 scrollbar-none">
        <ul className="flex gap-1 border-b border-line">
          {TABS.map(({ id, label, Icon }) => (
            <li key={id}>
              <Link
                href={`/account?tab=${id}`}
                scroll={false}
                aria-current={tab === id ? "page" : undefined}
                className={cn(
                  "-mb-px flex h-11 items-center gap-2 border-b-2 px-3.5 text-[14px] whitespace-nowrap transition-colors",
                  tab === id ? "border-accent text-fg" : "border-transparent text-muted hover:text-fg",
                )}
              >
                <Icon className="size-4" aria-hidden />
                {label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      <div className="mt-8">
        {tab === "saved" && <SavedTab />}
        {tab === "sources" && <SourcesTab />}
        {tab === "alerts" && <AlertsTab />}
        {tab === "newsletter" && <NewsletterTab current={user.newsletter} />}
        {tab === "settings" && <SettingsTab user={user} />}
      </div>
    </div>
  );
}

function SavedTab() {
  const { data, isLoading, isError, error, refetch } = useSaved();
  if (isLoading) return <Skeleton className="h-48 w-full" />;
  if (isError || !data) return <ErrorState error={error} onRetry={() => refetch()} />;
  if (data.items.length === 0)
    return (
      <EmptyState
        title="No saved stories yet"
        description="Use the bookmark on any story to keep it here."
        action={
          <Link href="/#feed" className="text-sm font-medium text-accent hover:underline">
            Browse the feed
          </Link>
        }
      />
    );
  return (
    <>
      <p className="mb-3 text-[13px] text-muted tabular">
        {data.items.length} saved {data.items.length === 1 ? "story" : "stories"}
      </p>
      <div className="ruled">
        {data.items.map((s, i) => (
          <NewsCard key={s.story.id} story={s.story} index={i % 12} />
        ))}
      </div>
    </>
  );
}

function SourcesTab() {
  const status = useStatus();
  const mine = useMySources();
  const setSources = useToggleMySource();
  const selected = new Set(mine.data?.slugs ?? []);
  const available = (status.data?.sources ?? []).filter((s) => !s.isDemo && s.enabled).sort((a, b) => a.name.localeCompare(b.name));

  if (status.isLoading || mine.isLoading) return <Skeleton className="h-64 w-full" />;
  if (status.isError || mine.isError) return <ErrorState error={status.error ?? mine.error} onRetry={() => (status.refetch(), mine.refetch())} />;

  const toggle = setSources.toggle;

  return (
    <div>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-xl text-[14px] text-muted">
          Follow the sources you trust. Turn on <span className="text-fg">My sources</span> in the feed to see only stories they cover; they also get
          their own section in your newsletter.
        </p>
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="sm" onClick={() => setSources.setAll(available.map((s) => s.slug))}>
            Select all
          </Button>
          <Button variant="ghost" size="sm" onClick={() => setSources.setAll([])} disabled={selected.size === 0}>
            Clear
          </Button>
          <Link href="/?mine=1#feed" className={cn("inline-flex h-8 items-center rounded-[var(--radius-sm)] border border-line-strong px-3 text-[13px] text-fg hover:border-fg/40", selected.size === 0 && "pointer-events-none opacity-50")}>
            View my feed
          </Link>
        </div>
      </div>
      <ul className="grid gap-px border border-line bg-line sm:grid-cols-2 lg:grid-cols-3">
        {available.map((s) => {
          const on = selected.has(s.slug);
          return (
            <li key={s.slug} className="bg-bg">
              <button
                onClick={() => toggle(s.slug)}
                aria-pressed={on}
                className={cn("flex w-full items-center gap-3 px-4 py-3.5 text-left transition-colors hover:bg-surface/70", on && "bg-surface/60")}
              >
                <span
                  className={cn(
                    "grid size-5 shrink-0 place-items-center rounded-[4px] border transition-colors",
                    on ? "border-accent bg-accent text-accent-fg" : "border-line-strong",
                  )}
                  aria-hidden
                >
                  {on && <Check className="size-3.5" />}
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-[14px] text-fg">{s.name}</span>
                  {s.homepage && <span className="block truncate text-[12px] text-faint">{s.homepage.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "")}</span>}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      <p className="mt-3 text-[12px] text-faint tabular" aria-live="polite">
        Following {selected.size} of {available.length} sources {setSources.isPending && "· saving…"}
      </p>
    </div>
  );
}

function AlertsTab() {
  const { data, isLoading, isError, error, refetch } = useAlerts();
  const { create, toggle, remove } = useAlertMutations();
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<CategoryId | "">("");

  async function add(e: React.FormEvent) {
    e.preventDefault();
    if (query.trim().length < 2) return;
    create.mutate({ query: query.trim(), category: category || null }, { onSuccess: () => setQuery("") });
  }

  return (
    <div className="grid gap-10 lg:grid-cols-[360px_1fr]">
      <form onSubmit={add} className="self-start border border-line bg-surface/60 p-5">
        <h2 className="text-[17px] font-semibold">New alert</h2>
        <p className="mt-1 text-[13px] text-muted">We email you when newly collected stories match. Checked every collection run.</p>
        <label className="mt-5 block">
          <span className="mb-1.5 block text-[13px] font-medium text-muted">Keyword, company or technology</span>
          <input className={inputClass} value={query} onChange={(e) => setQuery(e.target.value)} placeholder="e.g. Kubernetes, OpenAI, passkeys" maxLength={80} required minLength={2} />
        </label>
        <label className="mt-4 block">
          <span className="mb-1.5 block text-[13px] font-medium text-muted">Category</span>
          <select className={inputClass} value={category} onChange={(e) => setCategory(isCategoryId(e.target.value) ? e.target.value : "")}>
            <option value="">Any category</option>
            {CATEGORY_LIST.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
        {create.isError && (
          <p role="alert" className="mt-3 text-[13px] text-danger">
            {create.error.message}
          </p>
        )}
        <Button type="submit" className="mt-5 w-full" disabled={create.isPending || query.trim().length < 2}>
          {create.isPending ? <Loader2 className="animate-spin" /> : <Plus />} Add alert
        </Button>
      </form>

      <div>
        {isLoading ? (
          <Skeleton className="h-40 w-full" />
        ) : isError || !data ? (
          <ErrorState error={error} onRetry={() => refetch()} />
        ) : data.alerts.length === 0 ? (
          <EmptyState title="No alerts yet" description="Add a keyword to get an email when it shows up in new stories." />
        ) : (
          <ul className="ruled border-y border-line">
            {data.alerts.map((a) => (
              <li key={a.id} className={cn("flex flex-wrap items-center gap-4 px-1 py-4", !a.enabled && "opacity-60")}>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[16px] font-medium text-fg">“{a.query}”</p>
                  <p className="mt-1 text-[12px] text-faint">
                    {a.category ? CATEGORIES[a.category].label : "Any category"} ·{" "}
                    {a.lastNotifiedAt ? (
                      <span title={fullDateTime(a.lastNotifiedAt)}>
                        last emailed {timeAgo(a.lastNotifiedAt)} ({a.lastMatchCount} {a.lastMatchCount === 1 ? "story" : "stories"})
                      </span>
                    ) : (
                      "no matches yet"
                    )}
                  </p>
                </div>
                <Link href={`/search?q=${encodeURIComponent(a.query)}`} className="text-[13px] text-muted hover:text-fg">
                  Recent matches
                </Link>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => toggle.mutate({ id: a.id, enabled: !a.enabled })}
                  aria-label={a.enabled ? `Pause alert ${a.query}` : `Resume alert ${a.query}`}
                >
                  {a.enabled ? <Bell /> : <BellOff />} {a.enabled ? "On" : "Paused"}
                </Button>
                <Button variant="ghost" size="icon" onClick={() => remove.mutate(a.id)} aria-label={`Delete alert ${a.query}`}>
                  <Trash2 />
                </Button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

const FREQUENCIES: { id: NewsletterFrequency; label: string; text: string }[] = [
  { id: "daily", label: "Daily", text: "The top stories of the past 24 hours, once a day." },
  { id: "weekly", label: "Weekly", text: "The week’s most important developments, once a week." },
  { id: "off", label: "Off", text: "No newsletter. Alerts are managed separately." },
];

function NewsletterTab({ current }: { current: NewsletterFrequency }) {
  const update = useUpdateMe();
  const value = update.isPending && update.variables?.newsletter ? update.variables.newsletter : current;
  return (
    <div className="max-w-2xl">
      <p className="text-[14px] text-muted">
        A briefing of what you missed: the AI overview, the top-ranked stories and a section from your followed sources.
      </p>
      <fieldset className="mt-6">
        <legend className="sr-only">Newsletter frequency</legend>
        <div className="grid gap-px border border-line bg-line">
          {FREQUENCIES.map((f) => (
            <label key={f.id} className={cn("flex cursor-pointer items-start gap-3 bg-bg p-4 transition-colors hover:bg-surface/70", value === f.id && "bg-surface/60")}>
              <input
                type="radio"
                name="newsletter"
                value={f.id}
                checked={value === f.id}
                onChange={() => update.mutate({ newsletter: f.id })}
                className="mt-1 accent-[var(--accent)]"
              />
              <span>
                <span className="block text-[15px] font-medium text-fg">{f.label}</span>
                <span className="block text-[13px] text-muted">{f.text}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      <p className="mt-3 text-[12px] text-faint" aria-live="polite">
        {update.isPending ? "Saving…" : update.isError ? <span className="text-danger">{update.error.message}</span> : current !== "off" ? "The first issue arrives one period after subscribing." : ""}
      </p>
    </div>
  );
}

/** Shown until the address is proven: password sign-ups can't receive alerts or newsletters before that. */
function VerifyEmailBanner({ email }: { email: string }) {
  const qc = useQueryClient();
  const signupDevLink = qc.getQueryData<string>(DEV_VERIFY_LINK_KEY);
  const [state, setState] = useState<{ kind: "idle" | "sending" } | { kind: "sent"; devLink?: string } | { kind: "error"; message: string }>(
    signupDevLink ? { kind: "sent", devLink: signupDevLink } : { kind: "idle" },
  );
  async function resend() {
    setState({ kind: "sending" });
    try {
      const res = await accountApi.resendVerification();
      setState({ kind: "sent", devLink: res.devLink });
    } catch (err) {
      setState({ kind: "error", message: err instanceof Error ? err.message : "Couldn’t send the link." });
    }
  }
  return (
    <div role="status" className="mt-6 flex flex-col gap-3 border border-warn/40 bg-warn/[0.06] p-4 text-[14px] sm:flex-row sm:items-start sm:justify-between">
      <div className="flex gap-3">
        <MailWarning className="mt-0.5 size-4 shrink-0 text-warn" aria-hidden />
        <p>
          <span className="font-medium text-fg">Confirm your email to get alerts and newsletters.</span>{" "}
          <span className="text-muted">
            We sent a link to <span className="text-fg">{email}</span>. Everything else works already.
          </span>
          {state.kind === "sent" && state.devLink && (
            <a href={state.devLink} className="mt-2 flex items-center gap-1.5 font-medium text-fg underline underline-offset-4">
              Development mode: open the confirmation link <ArrowRight className="size-3.5" aria-hidden />
            </a>
          )}
          {state.kind === "error" && <span className="mt-2 block text-[13px] text-danger">{state.message}</span>}
        </p>
      </div>
      <Button variant="outline" size="sm" className="shrink-0" onClick={resend} disabled={state.kind === "sending" || state.kind === "sent"}>
        {state.kind === "sending" && <Loader2 className="animate-spin" />}
        {state.kind === "sent" ? "Link sent" : "Resend link"}
      </Button>
    </div>
  );
}

function PasswordSection({ hasPassword }: { hasPassword: boolean }) {
  const qc = useQueryClient();
  const [password, setPassword] = useState("");
  const [state, setState] = useState<{ kind: "idle" | "saving" | "saved" } | { kind: "error"; message: string }>({ kind: "idle" });
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setState({ kind: "saving" });
    try {
      const res = await accountApi.setPassword(password);
      if (res.user) qc.setQueryData(accountKeys.me, { user: res.user });
      setPassword("");
      setState({ kind: "saved" });
    } catch (err) {
      setState({ kind: "error", message: err instanceof Error ? err.message : "Couldn’t save the password." });
    }
  }
  return (
    <form onSubmit={submit}>
      <h2 className="flex items-center gap-2 text-[17px] font-semibold">
        <KeyRound className="size-4 text-muted" aria-hidden /> Password
      </h2>
      <p className="mt-2 text-[13px] text-muted">
        {hasPassword
          ? "You can sign in with your password or with an emailed link. Changing it signs out your other devices."
          : "You sign in with emailed links. Add a password to sign in without opening your inbox."}
      </p>
      <label className="mt-4 block">
        <span className="mb-1.5 block text-[13px] font-medium text-muted">{hasPassword ? "New password" : "Password"}</span>
        <input
          className={inputClass}
          type="password"
          value={password}
          onChange={(e) => {
            setPassword(e.target.value);
            if (state.kind !== "saving") setState({ kind: "idle" });
          }}
          minLength={PASSWORD_MIN}
          maxLength={PASSWORD_MAX}
          required
          autoComplete="new-password"
          placeholder={`At least ${PASSWORD_MIN} characters`}
        />
      </label>
      <div className="mt-4 flex items-center gap-3" aria-live="polite">
        <Button type="submit" size="sm" disabled={state.kind === "saving" || password.length < PASSWORD_MIN}>
          {state.kind === "saving" && <Loader2 className="animate-spin" />}
          {hasPassword ? "Change password" : "Set password"}
        </Button>
        {state.kind === "saved" && <span className="text-[13px] text-live">Saved</span>}
        {state.kind === "error" && <span className="text-[13px] text-danger">{state.message}</span>}
      </div>
    </form>
  );
}

function SettingsTab({ user }: { user: AccountUser }) {
  const { name, email, createdAt } = user;
  const update = useUpdateMe();
  const signOut = useSignOut();
  const router = useRouter();
  const qc = useQueryClient();
  const [draft, setDraft] = useState(name ?? "");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  async function deleteAccount() {
    setDeleting(true);
    try {
      await accountApi.deleteMe();
      qc.removeQueries({ queryKey: ["me"] });
      qc.setQueryData(accountKeys.me, { user: null });
      router.push("/");
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="max-w-xl space-y-10">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          update.mutate({ name: draft.trim() || null });
        }}
      >
        <h2 className="text-[17px] font-semibold">Profile</h2>
        <label className="mt-4 block">
          <span className="mb-1.5 block text-[13px] font-medium text-muted">Name</span>
          <input className={inputClass} value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={80} autoComplete="name" />
        </label>
        <p className="mt-3 text-[13px] text-muted">
          Email: <span className="text-fg">{email}</span> · member since {new Date(createdAt).toLocaleDateString("en-US", { month: "long", year: "numeric" })}
        </p>
        <div className="mt-4 flex items-center gap-3">
          <Button type="submit" size="sm" disabled={update.isPending || draft.trim() === (name ?? "")}>
            {update.isPending && <Loader2 className="animate-spin" />} Save
          </Button>
          {update.isSuccess && <span className="text-[13px] text-live">Saved</span>}
        </div>
      </form>

      <PasswordSection hasPassword={user.hasPassword} />

      <div>
        <h2 className="text-[17px] font-semibold">Session</h2>
        <Button variant="outline" size="sm" className="mt-4" onClick={() => signOut.mutate(undefined, { onSettled: () => router.push("/") })}>
          Sign out
        </Button>
      </div>

      <div className="border border-danger/30 p-5">
        <h2 className="text-[17px] font-semibold text-danger">Delete account</h2>
        <p className="mt-2 text-[13px] text-muted">Permanently removes your account, saved stories, sources, alerts and newsletter subscription.</p>
        {confirmDelete ? (
          <div className="mt-4 flex items-center gap-2">
            <Button size="sm" className="bg-danger text-white hover:bg-danger/90" onClick={deleteAccount} disabled={deleting}>
              {deleting && <Loader2 className="animate-spin" />} Yes, delete everything
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setConfirmDelete(false)}>
              Cancel
            </Button>
          </div>
        ) : (
          <Button variant="outline" size="sm" className="mt-4 border-danger/40 text-danger hover:border-danger" onClick={() => setConfirmDelete(true)}>
            Delete account
          </Button>
        )}
      </div>
    </div>
  );
}
