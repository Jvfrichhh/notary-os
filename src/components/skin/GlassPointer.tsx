"use client";

import { useEffect } from "react";

/**
 * Kilau permukaan kaca mengikuti kursor: mengisi --mx/--my pada panel di bawah kursor.
 * Tidak dijalankan bila Liquid Glass Chromium aktif (.lg-on): kilaunya memang tidak tampil di sana.
 * Hanya pada perangkat berkursor (hover) dan skin Liquid Glass; dibatasi satu
 * pembaruan per frame supaya ringan.
 */
export function GlassPointer() {
  useEffect(() => {
    if (!window.matchMedia("(hover: hover)").matches) return;
    let raf = 0;
    let x = 0;
    let y = 0;
    let el: HTMLElement | null = null;
    const apply = () => {
      raf = 0;
      if (!el) return;
      const r = el.getBoundingClientRect();
      el.style.setProperty("--mx", `${(((x - r.left) / Math.max(1, r.width)) * 100).toFixed(1)}%`);
      el.style.setProperty("--my", `${(((y - r.top) / Math.max(1, r.height)) * 100).toFixed(1)}%`);
    };
    const onMove = (e: PointerEvent) => {
      const root = document.documentElement;
      if (root.dataset.skin !== "glass" || root.classList.contains("lg-on")) return;
      el = (e.target as Element | null)?.closest?.<HTMLElement>(".surface") ?? null;
      if (!el) return;
      x = e.clientX;
      y = e.clientY;
      if (!raf) raf = requestAnimationFrame(apply);
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    return () => {
      window.removeEventListener("pointermove", onMove);
      if (raf) cancelAnimationFrame(raf);
    };
  }, []);
  return null;
}
