"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Bell, Bookmark, LogOut, Mail, Rss, Settings } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { initials, useMe, useSignOut } from "@/lib/account";

const LINKS = [
  { tab: "saved", label: "Saved stories", Icon: Bookmark },
  { tab: "sources", label: "My sources", Icon: Rss },
  { tab: "alerts", label: "Alerts", Icon: Bell },
  { tab: "newsletter", label: "Newsletter", Icon: Mail },
  { tab: "settings", label: "Account settings", Icon: Settings },
] as const;

/** Header entry point: "Sign in" for visitors, an avatar menu for signed-in users. */
export function AccountMenu() {
  const { user, isLoading } = useMe();
  const signOut = useSignOut();
  const router = useRouter();

  if (isLoading) return <span className="size-9" aria-hidden />;

  if (!user)
    return (
      <Link
        href="/login"
        className="ml-1 inline-flex h-9 items-center rounded-[var(--radius-sm)] px-3 text-[13px] font-medium text-muted transition-colors hover:bg-surface-2 hover:text-fg"
      >
        Sign in
      </Link>
    );

  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          className="ml-1 grid size-9 place-items-center rounded-full border border-line-strong bg-surface-2 font-mono text-[12px] font-semibold text-fg transition-colors hover:border-fg/40"
          aria-label={`Account menu for ${user.name ?? user.email}`}
        >
          {initials(user)}
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-64 p-1.5">
        <div className="border-b border-line px-3 pb-2.5 pt-1.5">
          {user.name && <p className="truncate text-sm font-medium text-fg">{user.name}</p>}
          <p className="truncate text-[12px] text-faint">{user.email}</p>
        </div>
        <ul className="py-1">
          {LINKS.map(({ tab, label, Icon }) => (
            <li key={tab}>
              <Link
                href={`/account?tab=${tab}`}
                className="flex items-center gap-2.5 rounded-[var(--radius-sm)] px-3 py-2 text-sm text-muted hover:bg-surface-2 hover:text-fg"
              >
                <Icon className="size-4" aria-hidden />
                {label}
              </Link>
            </li>
          ))}
        </ul>
        <button
          onClick={() => signOut.mutate(undefined, { onSettled: () => router.push("/") })}
          className="flex w-full items-center gap-2.5 rounded-[var(--radius-sm)] border-t border-line px-3 py-2 text-left text-sm text-muted hover:bg-surface-2 hover:text-fg"
        >
          <LogOut className="size-4" aria-hidden />
          Sign out
        </button>
      </PopoverContent>
    </Popover>
  );
}
