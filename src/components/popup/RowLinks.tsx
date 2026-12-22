"use client";

import { useEffect } from "react";

/**
 * Klik di mana saja pada baris tabel daftar = buka tautan utamanya (tautan pertama di baris itu).
 * Tabel isian (barisnya punya kolom ketik/centang) dikecualikan supaya salah klik tidak pindah halaman.
 */
export function RowLinks() {
  useEffect(() => {
    const on = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0) return;
      const el = e.target as HTMLElement;
      if (el.closest("a, button, input, select, textarea, label, summary, dialog, [role=button]")) return;
      const row = el.closest("main tbody tr");
      if (!row || row.querySelector("input:not([type=hidden]), select, textarea")) return;
      const link = row.querySelector<HTMLAnchorElement>('a[href^="/"]:not([href^="/api/"])');
      if (!link || window.getSelection()?.toString()) return;
      if (e.metaKey || e.ctrlKey) window.open(link.href, "_blank", "noopener");
      else link.click();
    };
    document.addEventListener("click", on);
    return () => document.removeEventListener("click", on);
  }, []);
  return null;
}
