"use client";

import Link from "next/link";
import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { ArrowRight, Bell, Bookmark, Loader2, Mail, MailCheck, Rss } from "lucide-react";
import { accountApi } from "@/lib/api";
import { Button } from "@/components/ui/button";

const PERKS = [
  { Icon: Bookmark, title: "Saved stories", text: "Bookmark developments and come back to them any time." },
  { Icon: Rss, title: "My sources", text: "Follow the publishers you trust and filter the feed to them." },
  { Icon: Bell, title: "Alerts", text: "Get an email when a company, technology or keyword shows up." },
  { Icon: Mail, title: "Newsletter", text: "A daily or weekly briefing of what you missed, in your inbox." },
];

export const inputClass =
  "h-11 w-full rounded-[var(--radius-sm)] border border-line-strong bg-surface px-3.5 text-[15px] text-fg placeholder:text-faint outline-none transition-colors focus:border-fg/50 focus-visible:ring-2 focus-visible:ring-accent/40";

/** Login and signup share one passwordless flow: both send a magic link; signup also asks for a name. */
export function AuthView({ mode }: { mode: "login" | "signup" }) {
  const params = useSearchParams();
  const next = params.get("next") ?? undefined;
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [state, setState] = useState<{ kind: "idle" | "sending" } | { kind: "sent"; devLink?: string } | { kind: "error"; message: string }>({
    kind: "idle",
  });
  const isSignup = mode === "signup";
  const other = isSignup ? "/login" : "/signup";
  const otherHref = next ? `${other}?next=${encodeURIComponent(next)}` : other;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setState({ kind: "sending" });
    try {
      const res = await accountApi.requestLink({ email, name: isSignup && name.trim() ? name.trim() : undefined, next });
      setState({ kind: "sent", devLink: res.devLink });
    } catch (err) {
      setState({ kind: "error", message: err instanceof Error ? err.message : "Something went wrong." });
    }
  }

  return (
    <div className="mx-auto grid max-w-[1100px] gap-12 px-4 pb-16 pt-12 sm:px-6 lg:grid-cols-[1fr_440px] lg:gap-20 lg:pt-20">
      <div className="order-2 lg:order-1">
        <p className="eyebrow mb-4">Optional · Free</p>
        <h2 className="max-w-md text-[30px] font-semibold leading-[1.1] tracking-[-0.02em] sm:text-[36px]">
          Interval works without an account. An account makes it yours.
        </h2>
        <ul className="mt-8 grid gap-px border border-line bg-line sm:grid-cols-2">
          {PERKS.map(({ Icon, title, text }) => (
            <li key={title} className="bg-bg p-5">
              <Icon className="size-5 text-accent" aria-hidden />
              <p className="mt-3 text-[15px] font-medium text-fg">{title}</p>
              <p className="mt-1 text-[13px] leading-relaxed text-muted">{text}</p>
            </li>
          ))}
        </ul>
        <p className="mt-5 text-[13px] text-faint">
          No passwords: we email you a one-time sign-in link. We only store your email address and the preferences you choose.
        </p>
      </div>

      <div className="order-1 lg:order-2">
        <div className="border border-line bg-surface/60 p-6 sm:p-8">
          {state.kind === "sent" ? (
            <div role="status">
              <MailCheck className="size-7 text-live" aria-hidden />
              <h1 className="mt-4 text-[26px] font-semibold tracking-[-0.02em]">Check your inbox</h1>
              <p className="mt-3 text-[15px] leading-relaxed text-muted">
                We sent a sign-in link to <span className="font-medium text-fg">{email}</span>. It works once and expires soon.
              </p>
              {state.devLink && (
                <div className="mt-5 border border-warn/40 bg-warn/[0.06] p-4 text-[13px]">
                  <p className="font-mono text-[11px] uppercase tracking-[0.1em] text-warn">Development mode · no SMTP configured</p>
                  <a href={state.devLink} className="mt-2 inline-flex items-center gap-1.5 font-medium text-fg underline underline-offset-4">
                    Open the sign-in link <ArrowRight className="size-3.5" aria-hidden />
                  </a>
                </div>
              )}
              <button onClick={() => setState({ kind: "idle" })} className="mt-6 text-[13px] text-muted underline-offset-4 hover:text-fg hover:underline">
                Use a different email
              </button>
            </div>
          ) : (
            <form onSubmit={submit} noValidate={false}>
              <h1 className="text-[28px] font-semibold tracking-[-0.02em]">{isSignup ? "Create your account" : "Sign in to Interval"}</h1>
              <p className="mt-2 text-[14px] text-muted">
                {isSignup ? "Already have an account? " : "New to Interval? "}
                <Link href={otherHref} className="text-fg underline underline-offset-4 hover:text-accent">
                  {isSignup ? "Sign in" : "Create an account"}
                </Link>
              </p>

              <div className="mt-7 space-y-4">
                {isSignup && (
                  <label className="block">
                    <span className="mb-1.5 block text-[13px] font-medium text-muted">
                      Name <span className="font-normal text-faint">(optional)</span>
                    </span>
                    <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoComplete="name" placeholder="Ada Lovelace" />
                  </label>
                )}
                <label className="block">
                  <span className="mb-1.5 block text-[13px] font-medium text-muted">Email</span>
                  <input
                    className={inputClass}
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    autoComplete="email"
                    placeholder="you@example.com"
                    autoFocus
                  />
                </label>
              </div>

              {state.kind === "error" && (
                <p role="alert" className="mt-4 text-[13px] text-danger">
                  {state.message}
                </p>
              )}

              <Button type="submit" variant="default" size="lg" className="mt-6 w-full" disabled={state.kind === "sending"}>
                {state.kind === "sending" ? <Loader2 className="animate-spin" /> : <Mail />}
                {isSignup ? "Email me a sign-up link" : "Email me a sign-in link"}
              </Button>
              <p className="mt-5 text-center text-[13px] text-faint">
                <Link href={next ?? "/"} className="hover:text-fg">
                  Continue without an account
                </Link>
              </p>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
