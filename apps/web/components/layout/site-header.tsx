"use client";

import Link from "next/link";
import { Suspense } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { CATEGORY_LIST, isCategoryId } from "@interval/shared";
import { LayoutGrid, Search } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { CATEGORY_ICONS, categoryStyle } from "@/lib/categories";
import { cn } from "@/lib/utils";
import { Logo } from "./logo";
import { ThemeToggle } from "./theme-toggle";
import { FreshnessIndicator } from "./freshness";
import { useCommandPalette } from "./command-palette";
import { AccountMenu } from "@/components/account/account-menu";

/** Category links keep the active time range so switching sections never loses context. */
function useCategoryHref() {
  const params = useSearchParams();
  return (id?: string) => {
    const sp = new URLSearchParams();
    for (const k of ["range", "from", "to", "sort"]) {
      const v = params.get(k);
      if (v) sp.set(k, v);
    }
    if (id) sp.set("category", id);
    const qs = sp.toString();
    return `/${qs ? `?${qs}` : ""}#feed`;
  };
}

function CategoryNav() {
  const params = useSearchParams();
  const pathname = usePathname();
  const href = useCategoryHref();
  const active = pathname === "/" ? params.get("category") : null;
  return (
    <nav aria-label="Categories" className="hidden xl:block">
      <ul className="flex items-center gap-0.5">
        {CATEGORY_LIST.map((c) => {
          const on = active === c.id;
          return (
            <li key={c.id}>
              <Link
                href={href(on ? undefined : c.id)}
                scroll={false}
                aria-current={on ? "page" : undefined}
                style={categoryStyle(c.id)}
                className={cn(
                  "relative rounded-[var(--radius-sm)] px-2.5 py-1.5 text-[13px] font-medium text-muted transition-colors hover:bg-surface-2 hover:text-fg",
                  on && "bg-surface-2 text-fg",
                )}
              >
                {c.short}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

function CategoryMenu() {
  const href = useCategoryHref();
  const params = useSearchParams();
  const active = params.get("category");
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon" className="xl:hidden" aria-label="Browse categories">
          <LayoutGrid />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-64 p-1.5">
        <ul>
          <li>
            <Link href={href()} className="block rounded-[var(--radius-sm)] px-3 py-2 text-sm text-muted hover:bg-surface-2 hover:text-fg">
              All categories
            </Link>
          </li>
          {CATEGORY_LIST.map((c) => {
            const Icon = CATEGORY_ICONS[c.id];
            return (
              <li key={c.id}>
                <Link
                  href={href(c.id)}
                  style={categoryStyle(c.id)}
                  aria-current={isCategoryId(active) && active === c.id ? "page" : undefined}
                  className="flex items-center gap-2.5 rounded-[var(--radius-sm)] px-3 py-2 text-sm text-muted hover:bg-surface-2 hover:text-fg aria-[current=page]:text-fg"
                >
                  <Icon className="size-4 text-[color:var(--c)]" aria-hidden />
                  {c.label}
                </Link>
              </li>
            );
          })}
        </ul>
      </PopoverContent>
    </Popover>
  );
}

export function SiteHeader() {
  const { open } = useCommandPalette();
  return (
    <header className="sticky top-0 z-40 border-b border-line bg-bg/90 backdrop-blur-md light:border-line-strong light:bg-surface/95">
      <div className="mx-auto flex h-16 max-w-[1440px] items-center gap-4 px-4 sm:px-6 lg:px-10">
        <Logo />
        <div className="mx-auto">
          <Suspense fallback={null}>
            <CategoryNav />
          </Suspense>
        </div>
        <div className="flex items-center gap-1">
          <button
            onClick={open}
            className="group flex h-9 items-center gap-2.5 rounded-[var(--radius-sm)] border border-line-strong bg-surface px-3.5 text-[13px] text-muted transition-colors hover:border-fg/40 hover:text-fg"
            aria-label="Search (Ctrl+K)"
          >
            <Search className="size-4" aria-hidden />
            <span className="hidden md:inline">Search news, companies…</span>
            <kbd className="ml-3 hidden rounded-[4px] border border-line-strong px-1.5 font-mono text-[10px] text-faint lg:inline">⌘K</kbd>
          </button>
          <FreshnessIndicator />
          <Suspense fallback={null}>
            <CategoryMenu />
          </Suspense>
          <ThemeToggle />
          <AccountMenu />
        </div>
      </div>
    </header>
  );
}
