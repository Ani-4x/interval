import Link from "next/link";
import { cn } from "@/lib/utils";

/** The Interval mark: an interval bracket [ • ] — a span of time with a live point inside. */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 28 28" className={cn("size-7", className)} aria-hidden>
      <path d="M9 5H5v18h4" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="square" />
      <path d="M19 5h4v18h-4" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="square" />
      <circle cx="14" cy="14" r="3.2" fill="var(--accent)" />
    </svg>
  );
}

export function Logo() {
  return (
    <Link href="/" className="group flex items-center gap-2.5 text-fg" aria-label="Interval — home">
      <LogoMark className="transition-opacity group-hover:opacity-85" />
      <span className="text-[18px] font-semibold tracking-[-0.025em]">interval</span>
    </Link>
  );
}
