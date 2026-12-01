"use client";

import Link from "next/link";
import { Info } from "lucide-react";
import type { CoverageMeta } from "@interval/shared";

function formatDay(iso: string) {
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

/**
 * Shown when the selected window starts before Interval began collecting continuously, so a 30/90-day
 * view never implies complete history that the database doesn't have.
 */
export function CoverageNote({ coverage }: { coverage: CoverageMeta | undefined }) {
  if (!coverage?.partial || !coverage.completeFrom) return null;
  const backfilled = coverage.backfilledSources;
  return (
    <div className="mx-auto max-w-[1440px] px-4 pt-4 sm:px-6 lg:px-10">
      <p role="note" className="flex items-start gap-2 text-[13px] leading-relaxed text-muted">
        <Info className="mt-0.5 size-4 shrink-0 text-faint" aria-hidden />
        <span>
          Partial history: Interval has collected continuously since {formatDay(coverage.completeFrom)}. Earlier days include only entries feeds
          still listed
          {backfilled.length > 0 ? `, plus backfilled history from ${backfilled.join(", ")}` : ""}.{" "}
          <Link href="/sources" className="text-fg underline-offset-4 hover:underline">
            Coverage details
          </Link>
        </span>
      </p>
    </div>
  );
}
