"use client";

import Link from "next/link";
import { FlaskConical } from "lucide-react";
import { useStatus } from "@/lib/queries";

/** Site-wide notice whenever demonstration data is visible. */
export function DemoBanner() {
  const { data } = useStatus();
  if (!data || (data.meta.dataMode !== "demo" && data.meta.dataMode !== "mixed")) return null;
  const mixed = data.meta.dataMode === "mixed";
  return (
    <div role="note" className="border-b border-warn/25 bg-warn/[0.07]">
      <div className="mx-auto flex max-w-[1440px] flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2 text-[13px] sm:px-6 lg:px-10">
        <FlaskConical className="size-4 shrink-0 text-warn" aria-hidden />
        <span className="font-mono text-[11px] uppercase tracking-[0.1em] text-warn">Demonstration data</span>
        <span className="text-muted">
          {mixed
            ? "Some stories shown are fictional sample data and are marked “Demo”."
            : "You're viewing fictional sample stories. Real news appears automatically once collection runs."}
        </span>
        <Link href="/sources" className="text-fg underline-offset-4 hover:underline">
          Data status
        </Link>
      </div>
    </div>
  );
}
