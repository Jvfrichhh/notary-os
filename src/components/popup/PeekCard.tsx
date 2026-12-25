"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";

type Tone = "overdue" | "due-today" | "due-soon" | "on-track" | "archived";
interface Peek {
  title: string;
  subtitle: string;
  badge: string;
  tone: Tone;
  rows: [string, string][];
}

const WAIT = 450; // cukup lama supaya tidak muncul saat kursor hanya lewat
const KEEP = 60000;
const DOT: Record<Tone, string> = {
  overdue: "bg-status-overdue",
  "due-today": "bg-status-due-today",
  "due-soon": "bg-status-due-soon",
  "on-track": "bg-status-on-track",
  archived: "bg-status-archived"
};

/**
 * Kartu intip: diamkan kursor di nama klien / nomor pekerjaan untuk melihat ringkasannya tanpa membuka
 * halamannya. Hanya untuk mouse; kartunya tidak menangkap klik, jadi tidak menghalangi apa pun.
 */
export function PeekCard() {
  const pathname = usePathname();
  const cache = useRef(new Map<string, { at: number; data: Peek }>());
  const [card, setCard] = useState<{ key: string; data: Peek; x: number; y: number; up: boolean } | null>(null);

  useEffect(() => setCard(null), [pathname]);
  useEffect(() => {
    if (!window.matchMedia("(hover: hover) and (pointer: fine)").matches) return;
    let timer = 0;
    let current: HTMLAnchorElement | null = null;
    let ctrl: AbortController | null = null;
    const hide = () => {
      window.clearTimeout(timer);
      ctrl?.abort();
      ctrl = null;
      current = null;
      setCard((c) => (c ? null : c));
    };
    const show = async (a: HTMLAnchorElement, type: string, id: string) => {
      const key = `${type}:${id}`;
      let hit = cache.current.get(key);
      if (!hit || Date.now() - hit.at > KEEP) {
        ctrl = new AbortController();
        try {
          const res = await fetch(`/api/peek?type=${type}&id=${id}`, { signal: ctrl.signal });
          if (!res.ok) return;
          hit = { at: Date.now(), data: await res.json() };
          cache.current.set(key, hit);
        } catch {
          return; // dibatalkan atau jaringan putus: tidak perlu mengganggu
        }
      }
      if (current !== a || !a.isConnected) return;
      const r = a.getBoundingClientRect();
      const up = r.bottom + 210 > window.innerHeight;
      setCard({ key, data: hit.data, x: Math.max(12, Math.min(r.left, window.innerWidth - 312)), y: up ? window.innerHeight - r.top + 8 : r.bottom + 8, up });
    };
    const over = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      const a = (e.target as Element | null)?.closest?.<HTMLAnchorElement>("main a[href]") ?? null;
      if (a === current) return;
      const m = a && !a.hasAttribute("data-no-peek") && !a.closest("dialog") ? /^\/(jobs|clients)\/([a-z0-9]{10,40})$/i.exec(a.getAttribute("href") ?? "") : null;
      if (current || !m) hide();
      if (!a || !m || m[2] === "new") return;
      current = a;
      timer = window.setTimeout(() => void show(a, m[1] === "jobs" ? "job" : "client", m[2]!), WAIT);
    };
    document.addEventListener("pointerover", over, { passive: true });
    document.addEventListener("pointerdown", hide, { passive: true });
    document.addEventListener("scroll", hide, { passive: true, capture: true });
    document.addEventListener("keydown", hide);
    document.documentElement.addEventListener("pointerleave", hide);
    return () => {
      hide();
      document.removeEventListener("pointerover", over);
      document.removeEventListener("pointerdown", hide);
      document.removeEventListener("scroll", hide, { capture: true });
      document.removeEventListener("keydown", hide);
      document.documentElement.removeEventListener("pointerleave", hide);
    };
  }, []);

  if (!card) return null;
  const { data } = card;
  return (
    <div key={card.key} aria-hidden="true" className="peek-card" data-up={card.up ? "" : undefined} style={{ left: card.x, [card.up ? "bottom" : "top"]: card.y }}>
      <p className="truncate text-sm font-bold text-foreground">{data.title}</p>
      <p className="truncate text-xs text-muted-foreground">{data.subtitle}</p>
      <p className="mt-2 flex items-center gap-2 text-xs font-semibold text-foreground">
        <span className={`h-2 w-2 shrink-0 rounded-full ${DOT[data.tone] ?? DOT["on-track"]}`} />
        {data.badge}
      </p>
      <dl className="mt-2 space-y-1 border-t border-border pt-2 text-xs">
        {data.rows.map(([k, v]) => (
          <div key={k} className="flex gap-3">
            <dt className="w-20 shrink-0 text-muted-foreground">{k}</dt>
            <dd className="min-w-0 truncate text-foreground">{v}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
