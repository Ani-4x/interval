"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Loader2, LogIn } from "lucide-react";
import { accountApi } from "@/lib/api";
import { setSignedIn } from "@/lib/account";
import { Button } from "@/components/ui/button";

function safeNext(next: string | null): string {
  return next && next.startsWith("/") && !next.startsWith("//") && !next.startsWith("/\\") ? next : "/";
}

/**
 * Lands from the emailed link. Signing in needs an explicit click, so link scanners that open URLs
 * in mail never consume the single-use token.
 */
export function VerifyView() {
  const params = useSearchParams();
  const token = params.get("token");
  const next = safeNext(params.get("next"));
  const router = useRouter();
  const qc = useQueryClient();
  const [state, setState] = useState<{ kind: "idle" | "working" } | { kind: "error"; message: string }>({ kind: "idle" });

  async function confirm() {
    if (!token) return;
    setState({ kind: "working" });
    try {
      const res = await accountApi.verify(token);
      if (res.user) setSignedIn(qc, res.user);
      router.replace(res.created ? "/account?tab=sources&welcome=1" : next);
    } catch (err) {
      setState({ kind: "error", message: err instanceof Error ? err.message : "Sign-in failed." });
    }
  }

  return (
    <div className="mx-auto max-w-md px-4 py-20 sm:px-6">
      <div className="border border-line bg-surface/60 p-6 sm:p-8">
        {!token || state.kind === "error" ? (
          <div role="alert">
            <AlertTriangle className="size-7 text-danger" aria-hidden />
            <h1 className="mt-4 text-[24px] font-semibold tracking-[-0.02em]">This link didn’t work</h1>
            <p className="mt-3 text-[15px] text-muted">
              {state.kind === "error" ? state.message : "The sign-in link is incomplete. Request a new one."}
            </p>
            <Link href="/login" className="mt-6 inline-flex text-[14px] font-medium text-fg underline underline-offset-4">
              Get a new sign-in link
            </Link>
          </div>
        ) : (
          <>
            <LogIn className="size-7 text-accent" aria-hidden />
            <h1 className="mt-4 text-[24px] font-semibold tracking-[-0.02em]">Continue to Interval</h1>
            <p className="mt-3 text-[15px] text-muted">Confirm to finish signing in on this device.</p>
            <Button size="lg" className="mt-6 w-full" onClick={confirm} disabled={state.kind === "working"} autoFocus>
              {state.kind === "working" && <Loader2 className="animate-spin" />}
              Sign in
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
