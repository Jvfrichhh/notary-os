"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";

/**
 * Garis tipis di atas layar saat berpindah halaman, supaya pengguna tahu
 * klik-nya sedang diproses (halaman dibuat di server, kadang butuh sesaat).
 * Mulai saat tautan internal diklik; selesai saat alamat halaman berubah.
 */
export function NavigationProgress() {
  const pathname = usePathname();
  const search = useSearchParams();
  const [state, setState] = useState<"idle" | "loading" | "done">("idle");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const leave = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    function onClick(e: MouseEvent) {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as HTMLElement | null)?.closest?.("a");
      if (!a || a.target === "_blank" || a.hasAttribute("download")) return;
      if (a.hasAttribute("data-modal-close") && a.closest("dialog")) return; // menutup pop up, bukan pindah halaman
      const href = a.getAttribute("href");
      if (!href || href.startsWith("#") || href.startsWith("mailto:") || href.startsWith("tel:")) return;
      const url = new URL(href, window.location.href);
      if (url.origin !== window.location.origin || url.pathname.startsWith("/api/")) return;
      if (url.pathname === window.location.pathname && url.search === window.location.search) return;
      if (timer.current) clearTimeout(timer.current);
      setState("loading");
      // Isi halaman lama meredup saat itu juga (kacanya tetap), supaya klik langsung terasa ditanggapi.
      // Form tambah/edit terbuka sebagai pop up: halaman di belakangnya tidak ikut meredup.
      if (!/\/(new|edit)$/.test(url.pathname)) {
        document.documentElement.classList.add("nav-leaving");
        if (leave.current) clearTimeout(leave.current);
        leave.current = setTimeout(() => document.documentElement.classList.remove("nav-leaving"), 10000);
      }
    }
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);

  useLayoutEffect(() => {
    document.documentElement.classList.remove("nav-leaving");
    if (leave.current) clearTimeout(leave.current);
  }, [pathname, search]);

  useEffect(() => {
    setState((s) => (s === "loading" ? "done" : s));
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setState("idle"), 350);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [pathname, search]);

  if (state === "idle") return null;
  return (
    <div aria-hidden className="pointer-events-none fixed inset-x-0 top-0 z-[60] h-0.5">
      <div
        key={state}
        className={`h-full bg-primary ${state === "loading" ? "nav-progress" : "w-full opacity-0 transition-opacity duration-300"}`}
      />
    </div>
  );
}
