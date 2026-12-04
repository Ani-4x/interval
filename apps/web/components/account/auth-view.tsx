"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowRight, Bell, Bookmark, Loader2, LogIn, Mail, MailCheck, Rss, UserPlus } from "lucide-react";
import { PASSWORD_MAX, PASSWORD_MIN } from "@interval/shared";
import { accountApi } from "@/lib/api";
import { DEV_VERIFY_LINK_KEY, setSignedIn } from "@/lib/account";
import { Button } from "@/components/ui/button";

const PERKS = [
  { Icon: Bookmark, title: "Saved stories", text: "Bookmark developments and come back to them any time." },
  { Icon: Rss, title: "My sources", text: "Follow the publishers you trust and filter the feed to them." },
  { Icon: Bell, title: "Alerts", text: "Get an email when a company, technology or keyword shows up." },
  { Icon: Mail, title: "Newsletter", text: "A daily or weekly briefing of what you missed, in your inbox." },
];

export const inputClass =
  "h-11 w-full rounded-[var(--radius-sm)] border border-line-strong bg-surface px-3.5 text-[15px] text-fg placeholder:text-faint outline-none transition-colors focus:border-fg/50 focus-visible:ring-2 focus-visible:ring-accent/40";

function safeNext(next: string | null): string | undefined {
  return next && next.startsWith("/") && !next.startsWith("//") && !next.startsWith("/\\") ? next : undefined;
}

type State =
  | { kind: "idle" }
  | { kind: "busy"; via: "password" | "link" }
  | { kind: "sent"; devLink?: string }
  | { kind: "error"; message: string };

/**
 * Login and signup: a password is the main path; an emailed one-time link works for both too (and is
 * the way back in after a forgotten password).
 */
export function AuthView({ mode }: { mode: "login" | "signup" }) {
  const params = useSearchParams();
  const next = safeNext(params.get("next"));
  const router = useRouter();
  const qc = useQueryClient();
  const emailRef = useRef<HTMLInputElement>(null);
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [state, setState] = useState<State>({ kind: "idle" });
  const isSignup = mode === "signup";
  const other = isSignup ? "/login" : "/signup";
  const otherHref = next ? `${other}?next=${encodeURIComponent(next)}` : other;
  const busy = state.kind === "busy";
  const trimmedName = isSignup && name.trim() ? name.trim() : undefined;

  async function withPassword(e: React.FormEvent) {
    e.preventDefault();
    setState({ kind: "busy", via: "password" });
    try {
      const res = isSignup ? await accountApi.signup({ email, password, name: trimmedName }) : await accountApi.login({ email, password });
      setSignedIn(qc, res.user);
      // Development without SMTP: keep the confirmation link so the account page can offer it.
      if (res.devLink) qc.setQueryData(DEV_VERIFY_LINK_KEY, res.devLink);
      router.replace(isSignup ? "/account?tab=sources&welcome=1" : (next ?? "/"));
    } catch (err) {
      setState({ kind: "error", message: err instanceof Error ? err.message : "Something went wrong." });
    }
  }

  async function withLink() {
    // The link only needs a valid email; the password field is ignored.
    if (!emailRef.current?.reportValidity()) return;
    setState({ kind: "busy", via: "link" });
    try {
      const res = await accountApi.requestLink({ email, name: trimmedName, next });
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
          Use a password, or skip it and sign in with a one-time link we email you. We only store your email address, a
          securely hashed password if you set one, and the preferences you choose.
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
            <form onSubmit={withPassword}>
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
                    ref={emailRef}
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
                <label className="block">
                  <span className="mb-1.5 block text-[13px] font-medium text-muted">Password</span>
                  <input
                    className={inputClass}
                    type="password"
                    required
                    minLength={isSignup ? PASSWORD_MIN : 1}
                    maxLength={PASSWORD_MAX}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    autoComplete={isSignup ? "new-password" : "current-password"}
                    placeholder={isSignup ? `At least ${PASSWORD_MIN} characters` : undefined}
                  />
                </label>
              </div>

              {state.kind === "error" && (
                <p role="alert" className="mt-4 text-[13px] text-danger">
                  {state.message}
                </p>
              )}

              <Button type="submit" size="lg" className="mt-6 w-full" disabled={busy}>
                {busy && state.via === "password" ? <Loader2 className="animate-spin" /> : isSignup ? <UserPlus /> : <LogIn />}
                {isSignup ? "Create account" : "Sign in"}
              </Button>

              <div className="my-5 flex items-center gap-3 text-[12px] uppercase tracking-[0.1em] text-faint" aria-hidden>
                <span className="h-px flex-1 bg-line" /> or <span className="h-px flex-1 bg-line" />
              </div>

              <Button type="button" variant="outline" size="lg" className="w-full" disabled={busy} onClick={withLink}>
                {busy && state.via === "link" ? <Loader2 className="animate-spin" /> : <Mail />}
                {isSignup ? "Sign up with an emailed link instead" : "Email me a sign-in link"}
              </Button>
              <p className="mt-2 text-center text-[12px] text-faint">
                {isSignup ? "No password needed: we email you a one-time link." : "Forgot your password? The emailed link signs you in."}
              </p>

              <p className="mt-6 text-center text-[13px] text-faint">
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
