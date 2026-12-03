"use client";

import Link from "next/link";
import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { CheckCircle2, Loader2, MailX } from "lucide-react";
import { accountApi } from "@/lib/api";
import { Button } from "@/components/ui/button";

export function UnsubscribeView() {
  const token = useSearchParams().get("token");
  const [state, setState] = useState<"idle" | "working" | "done" | { error: string }>("idle");

  async function confirm() {
    if (!token) return;
    setState("working");
    try {
      await accountApi.unsubscribe(token);
      setState("done");
    } catch (err) {
      setState({ error: err instanceof Error ? err.message : "Something went wrong." });
    }
  }

  return (
    <div className="mx-auto max-w-md px-4 py-20 sm:px-6">
      <div className="border border-line bg-surface/60 p-6 sm:p-8">
        {state === "done" ? (
          <div role="status">
            <CheckCircle2 className="size-7 text-live" aria-hidden />
            <h1 className="mt-4 text-[24px] font-semibold tracking-[-0.02em]">You’re unsubscribed</h1>
            <p className="mt-3 text-[15px] text-muted">The newsletter and all alerts are turned off. Your saved stories and sources are untouched.</p>
            <Link href="/account?tab=newsletter" className="mt-6 inline-flex text-[14px] font-medium text-fg underline underline-offset-4">
              Manage email preferences
            </Link>
          </div>
        ) : (
          <>
            <MailX className="size-7 text-accent" aria-hidden />
            <h1 className="mt-4 text-[24px] font-semibold tracking-[-0.02em]">Unsubscribe from Interval emails</h1>
            <p className="mt-3 text-[15px] text-muted">This turns off your newsletter and every alert.</p>
            {typeof state === "object" && (
              <p role="alert" className="mt-4 text-[13px] text-danger">
                {state.error}
              </p>
            )}
            {!token && (
              <p role="alert" className="mt-4 text-[13px] text-danger">
                This unsubscribe link is incomplete.
              </p>
            )}
            <Button size="lg" className="mt-6 w-full" onClick={confirm} disabled={!token || state === "working"}>
              {state === "working" && <Loader2 className="animate-spin" />}
              Unsubscribe
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
