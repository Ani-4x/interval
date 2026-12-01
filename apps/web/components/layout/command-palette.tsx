"use client";

import { createContext, useCallback, useContext, useDeferredValue, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { CATEGORY_LIST } from "@interval/shared";
import { ArrowRight, CornerDownLeft, Hash, Loader2, Newspaper, Search } from "lucide-react";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useSearch } from "@/lib/queries";
import { CATEGORY_ICONS, categoryStyle } from "@/lib/categories";
import { shortDate } from "@/lib/format";

const SearchContext = createContext<{ open: () => void }>({ open: () => {} });
export const useCommandPalette = () => useContext(SearchContext);

export function CommandPaletteProvider({ children }: { children: React.ReactNode }) {
  const [isOpen, setOpen] = useState(false);
  const open = useCallback(() => setOpen(true), []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const typing = target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable);
      if ((e.key === "k" && (e.metaKey || e.ctrlKey)) || (e.key === "/" && !typing)) {
        e.preventDefault();
        setOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <SearchContext.Provider value={{ open }}>
      {children}
      <Dialog open={isOpen} onOpenChange={setOpen}>
        <DialogContent>
          <DialogTitle className="sr-only">Search Interval</DialogTitle>
          <DialogDescription className="sr-only">Search stories, companies and technologies from the past 90 days.</DialogDescription>
          {isOpen && <PaletteBody onDone={() => setOpen(false)} />}
        </DialogContent>
      </Dialog>
    </SearchContext.Provider>
  );
}

function PaletteBody({ onDone }: { onDone: () => void }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const deferred = useDeferredValue(q.trim());
  const { data, isFetching, isError } = useSearch(deferred, { range: "90d" }, deferred.length >= 2);
  const go = (href: string) => {
    onDone();
    router.push(href);
  };
  const hasQuery = deferred.length >= 2;

  return (
    <Command shouldFilter={false} label="Search">
      <CommandInput value={q} onValueChange={setQ} placeholder="Search stories, companies, technologies…" autoFocus />
      <CommandList>
        {!hasQuery && (
          <>
            <CommandGroup heading="Jump to category">
              {CATEGORY_LIST.map((c) => {
                const Icon = CATEGORY_ICONS[c.id];
                return (
                  <CommandItem key={c.id} value={`cat-${c.id}`} onSelect={() => go(`/?category=${c.id}#feed`)}>
                    <Icon className="size-4 text-[color:var(--c)]" style={categoryStyle(c.id)} aria-hidden />
                    <span className="text-fg">{c.label}</span>
                    <span className="ml-auto text-xs text-faint">{c.description}</span>
                  </CommandItem>
                );
              })}
            </CommandGroup>
            <p className="px-2 pb-2 pt-3 text-xs text-faint">Type at least two characters to search the past 90 days.</p>
          </>
        )}

        {hasQuery && (
          <>
            {isError && <p className="px-3 py-6 text-center text-sm text-danger">Search is unavailable right now.</p>}
            {!isError && data && data.query === deferred && data.topics.length === 0 && data.stories.length === 0 && (
              <CommandEmpty className="px-3 py-10 text-center text-sm text-muted">No results for “{deferred}”.</CommandEmpty>
            )}
            {data && data.topics.length > 0 && (
              <CommandGroup heading="Companies & technologies">
                {data.topics.map((t) => (
                  <CommandItem key={t.name} value={`topic-${t.name}`} onSelect={() => go(`/?range=30d&topic=${encodeURIComponent(t.name)}#feed`)}>
                    <Hash className="size-4 text-accent" aria-hidden />
                    <span className="text-fg">{t.name}</span>
                    <span className="font-mono text-[11px] uppercase text-faint">{t.type}</span>
                    <span className="ml-auto text-xs text-faint tabular">{t.count} stories</span>
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
            {data && data.stories.length > 0 && (
              <CommandGroup heading="Stories">
                {data.stories.slice(0, 7).map((s) => (
                  <CommandItem key={s.id} value={`story-${s.id}`} onSelect={() => go(`/story/${s.id}`)} style={categoryStyle(s.category)}>
                    <Newspaper className="size-4 shrink-0 text-[color:var(--c)]" aria-hidden />
                    <span className="line-clamp-1 text-fg">{s.title}</span>
                    <span className="ml-auto shrink-0 text-xs text-faint">
                      {s.primarySource} · {shortDate(s.publishedAt)}
                    </span>
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
            <CommandGroup>
              <CommandItem value="all-results" onSelect={() => go(`/search?q=${encodeURIComponent(deferred)}`)}>
                {isFetching ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Search className="size-4" aria-hidden />}
                <span>
                  See all results for <span className="text-fg">“{deferred}”</span>
                  {data && data.query === deferred ? <span className="text-faint"> · {data.total} stories</span> : null}
                </span>
                <ArrowRight className="ml-auto size-4" aria-hidden />
              </CommandItem>
            </CommandGroup>
          </>
        )}
      </CommandList>
      <div className="flex items-center justify-between border-t border-line px-4 py-2.5 font-mono text-[11px] text-faint">
        <span className="flex items-center gap-1.5">
          <CornerDownLeft className="size-3" aria-hidden /> to open
        </span>
        <span>esc to close</span>
      </div>
    </Command>
  );
}
