"use client";

import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { useT } from "@/components/i18n/LocaleProvider";
import { useRouter } from "next/navigation";
import { Loader2, Search } from "lucide-react";
import type { SearchResultGroup } from "@/app/api/search/route";
import { usePhrase } from "@/components/i18n/LocaleProvider";

const DEBOUNCE_MS = 220;

/** Tebalkan bagian judul yang cocok dengan kata yang diketik. */
function Highlight({ text, query }: { text: string; query: string }) {
  const words = query
    .toLowerCase()
    .split(/\s+/)
    .map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    .filter((w) => w.length >= 2);
  if (!words.length) return <>{text}</>;
  const re = new RegExp(`(${words.join("|")})`, "gi");
  return (
    <>
      {text.split(re).map((part, i) =>
        i % 2 === 1 ? (
          <mark key={i} className="rounded-sm bg-primary/15 px-0.5 text-inherit">
            {part}
          </mark>
        ) : (
          <span key={i}>{part}</span>
        )
      )}
    </>
  );
}
const MIN_QUERY_LENGTH = 2;

/**
 * Global search lintas Client/Job/Akta/Minuta/Salinan/Grosse/Kutipan/
 * Repertorium (Blueprint §46). Query dieksekusi server-side lewat
 * /api/search (permission tetap dicek di server, bukan cuma disembunyikan
 * di UI) -- komponen ini hanya debounce input & render hasil yang sudah
 * dikelompokkan per entity.
 */
export function GlobalSearchBar({ autoFocus = false, className = "" }: { autoFocus?: boolean; className?: string }) {
  const tp = usePhrase();
  const router = useRouter();
  const t = useT();
  const containerRef = useRef<HTMLDivElement>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const [query, setQuery] = useState("");
  const [groups, setGroups] = useState<SearchResultGroup[]>([]);
  const [isOpen, setIsOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [hasError, setHasError] = useState(false);
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);

    const trimmed = query.trim();
    if (trimmed.length < MIN_QUERY_LENGTH) {
      abortRef.current?.abort();
      setGroups([]);
      setIsLoading(false);
      setHasError(false);
      return;
    }

    debounceRef.current = setTimeout(() => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setIsLoading(true);
      setHasError(false);

      fetch(`/api/search?q=${encodeURIComponent(trimmed)}`, { signal: controller.signal })
        .then((res) => {
          if (!res.ok) throw new Error("search_failed");
          return res.json() as Promise<{ groups: SearchResultGroup[] }>;
        })
        .then((data) => {
          setGroups(data.groups ?? []);
          setActive(0);
          setIsLoading(false);
        })
        .catch((err) => {
          if (err?.name === "AbortError") return;
          setHasError(true);
          setIsLoading(false);
        });
    }, DEBOUNCE_MS);

    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [query]);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    }
    function handleEscape(e: KeyboardEvent) {
      if (e.key === "Escape") setIsOpen(false);
      // Ctrl/Cmd+K atau "/" (di luar kolom isian) langsung ke pencarian.
      const typing = e.target instanceof HTMLElement && (e.target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName));
      if (((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") || (e.key === "/" && !typing)) {
        if (!inputRef.current || inputRef.current.offsetParent === null) return;
        e.preventDefault();
        inputRef.current.focus();
        inputRef.current.select();
        setIsOpen(true);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleEscape);
    };
  }, []);

  function goTo(href: string) {
    setIsOpen(false);
    setQuery("");
    setGroups([]);
    router.push(href);
  }

  const trimmedQuery = query.trim();
  const showDropdown = isOpen && trimmedQuery.length >= MIN_QUERY_LENGTH;
  const totalResults = groups.reduce((n, g) => n + g.items.length, 0);
  const flat = groups.flatMap((g) => g.items);

  function onKeyDown(e: ReactKeyboardEvent<HTMLInputElement>) {
    if (!flat.length) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setIsOpen(true);
      setActive((i) => (i + 1) % flat.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => (i - 1 + flat.length) % flat.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      const it = flat[Math.min(active, flat.length - 1)];
      if (it) goTo(it.href);
    }
  }
  let idx = -1;

  return (
    <div ref={containerRef} className={`relative w-full max-w-md ${className}`}>
      <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
      <input
        type="text"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onFocus={() => setIsOpen(true)}
        onKeyDown={onKeyDown}
        ref={inputRef}
        role="combobox"
        aria-expanded={showDropdown}
        aria-controls="global-search-results"
        autoFocus={autoFocus}
        aria-label={t("topbar.searchPlaceholder")}
        enterKeyHint="search"
        autoComplete="off"
        placeholder={t("topbar.searchPlaceholder")}
        className="h-11 w-full rounded-md border border-input bg-background pl-10 pr-3 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/30"
      />
      {isLoading && (
        <Loader2 className="absolute right-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 animate-spin text-muted-foreground" />
      )}

      {showDropdown && (
        <div id="global-search-results" role="listbox" className="surface surface-opaque glass-pop absolute left-0 right-0 top-full z-50 mt-2 max-h-96 overflow-y-auto rounded-lg border border-border bg-background shadow-lg" style={{ "--pop-origin": "top left" } as CSSProperties}>
          {isLoading && totalResults === 0 && (
            <p className="p-3 text-sm text-muted-foreground">{tp("Mencari...")}</p>
          )}
          {!isLoading && hasError && (
            <p className="p-3 text-sm text-muted-foreground">{tp("Gagal memuat hasil pencarian. Coba lagi.")}</p>
          )}
          {!isLoading && !hasError && totalResults === 0 && (
            <p className="p-3 text-sm text-muted-foreground">{t("topbar.noResults", { q: trimmedQuery })}</p>
          )}
          {!hasError &&
            groups.map((group) => (
              <div key={group.entity} className="border-b border-border py-1.5 last:border-b-0">
                <p className="px-3 py-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                  {tp(group.label)}
                </p>
                {group.items.map((item) => {
                  idx += 1;
                  const me = idx;
                  return (
                    <button
                      key={`${group.entity}-${item.id}`}
                      type="button"
                      role="option"
                      aria-selected={me === active}
                      onMouseEnter={() => setActive(me)}
                      onClick={() => goTo(item.href)}
                      className={`flex w-full flex-col items-start px-3 py-1.5 text-left text-sm ${me === active ? "bg-muted" : "hover:bg-muted"}`}
                    >
                      <span className="font-medium text-foreground">
                        <Highlight text={item.title} query={trimmedQuery} />
                      </span>
                      {item.subtitle && (
                        <span className="text-xs text-muted-foreground">
                          <Highlight text={item.subtitle} query={trimmedQuery} />
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            ))}
        </div>
      )}
    </div>
  );
}
