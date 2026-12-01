import Link from "next/link";
import { LogoMark } from "./logo";

export function SiteFooter() {
  return (
    <footer className="mt-24 border-t border-line">
      <div className="mx-auto grid max-w-[1440px] gap-10 px-4 py-12 sm:px-6 md:grid-cols-[1.4fr_1fr_1fr] lg:px-10">
        <div>
          <div className="flex items-center gap-2.5">
            <LogoMark className="size-6" />
            <span className="font-semibold tracking-[-0.03em]">Interval</span>
          </div>
          <p className="mt-4 max-w-sm text-sm leading-relaxed text-muted">
            What did you miss in tech? Interval collects public feeds and APIs, merges duplicate coverage into single developments, and ranks
            them so you can catch up in minutes.
          </p>
        </div>
        <div>
          <h2 className="eyebrow mb-3">Explore</h2>
          <ul className="space-y-2 text-sm text-muted">
            <li><Link className="hover:text-fg" href="/?range=24h">Past 24 hours</Link></li>
            <li><Link className="hover:text-fg" href="/?range=7d">This week</Link></li>
            <li><Link className="hover:text-fg" href="/search">Search</Link></li>
            <li><Link className="hover:text-fg" href="/sources">Sources &amp; data status</Link></li>
          </ul>
        </div>
        <div>
          <h2 className="eyebrow mb-3">Attribution</h2>
          <p className="text-sm leading-relaxed text-muted">
            Headlines and short excerpts belong to their publishers. Interval shows summaries with attribution and always links to the
            original source. Summaries marked “AI” are machine-generated from feed excerpts and may contain mistakes.
          </p>
        </div>
      </div>
    </footer>
  );
}
