"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Bookmark, BookmarkCheck } from "lucide-react";
import type { Story } from "@interval/shared";
import { loginHref, useMe, useSavedIds, useToggleSave } from "@/lib/account";
import { cn } from "@/lib/utils";

/** Bookmark toggle. Anonymous visitors are sent to sign in (and brought back here afterwards). */
export function SaveButton({ story, className, withLabel = false }: { story: Story; className?: string; withLabel?: boolean }) {
  const { user } = useMe();
  const savedIds = useSavedIds();
  const toggle = useToggleSave();
  const pathname = usePathname();
  const saved = savedIds.has(story.id);
  const label = saved ? "Saved" : "Save";
  const base = cn(
    "relative z-10 inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] border px-2.5 py-1.5 text-[12px] transition-colors",
    saved ? "border-accent/60 text-accent" : "border-line-strong text-muted hover:border-fg/50 hover:text-fg",
    className,
  );
  const Icon = saved ? BookmarkCheck : Bookmark;

  if (!user)
    return (
      <Link href={loginHref(pathname)} className={base} title="Sign in to save stories" aria-label={`Save “${story.title}” (sign in required)`}>
        <Icon className="size-3.5" aria-hidden />
        {withLabel && <span>{label}</span>}
      </Link>
    );

  return (
    <button
      type="button"
      onClick={() => toggle.mutate({ story, saved })}
      aria-pressed={saved}
      aria-label={saved ? `Remove “${story.title}” from saved stories` : `Save “${story.title}”`}
      title={saved ? "Remove from saved" : "Save for later"}
      className={base}
    >
      <Icon className="size-3.5" aria-hidden />
      {withLabel && <span>{label}</span>}
    </button>
  );
}
