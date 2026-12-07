"use client";

import { useEffect, useState, type RefObject } from "react";
import LiquidGlass from "liquid-glass-react";

/**
 * Kaca dengan pembiasan tepi sungguhan (library liquid-glass-react) di belakang dok HP.
 *
 * Dok-nya sendiri (tautan, lensa aktif) tidak diubah: komponen ini hanya lapisan latar
 * yang diletakkan tepat di belakangnya, seukuran dok. Hanya aktif bila efeknya benar-benar
 * tampil (Chromium non-iOS) dan perangkat tidak meminta kurangi gerakan/transparansi;
 * selain itu dok memakai kaca CSS biasa seperti sebelumnya.
 */
export function DockLiquidGlass({ target }: { target: RefObject<HTMLElement | null> }) {
  const [enabled, setEnabled] = useState(false);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const [frost, setFrost] = useState(0.35);

  // Dukungan & preferensi perangkat.
  useEffect(() => {
    const ua = navigator.userAgent;
    const brands = (navigator as Navigator & { userAgentData?: { brands?: { brand: string }[] } }).userAgentData?.brands ?? [];
    const chromium = brands.some((b) => /Chromium/i.test(b.brand)) || (/Chrome\//.test(ua) && !/CriOS|FxiOS|Firefox/.test(ua));
    const supports = typeof CSS !== "undefined" && CSS.supports("backdrop-filter", "blur(1px)");
    const mqs = [
      window.matchMedia("(prefers-reduced-motion: reduce)"),
      window.matchMedia("(prefers-reduced-transparency: reduce)"),
      window.matchMedia("(prefers-contrast: more)"),
      window.matchMedia("(min-width: 1024px)") // dok hanya tampil di layar < 1024px
    ];
    const update = () => setEnabled(chromium && supports && document.documentElement.dataset.skin === "glass" && !mqs.some((m) => m.matches));
    update();
    mqs.forEach((m) => m.addEventListener?.("change", update));
    return () => mqs.forEach((m) => m.removeEventListener?.("change", update));
  }, []);

  // Tingkat kaca dari Pengaturan > Tampilan (--frost di <html>), ikut berubah seketika.
  useEffect(() => {
    const d = document.documentElement;
    const read = () => {
      const v = parseFloat(d.style.getPropertyValue("--frost"));
      setFrost(Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0.35);
    };
    read();
    const mo = new MutationObserver(read);
    mo.observe(d, { attributes: true, attributeFilter: ["style"] });
    return () => mo.disconnect();
  }, []);

  // Ukuran dok (lebarnya bergantung pada layar).
  useEffect(() => {
    const el = target.current;
    if (!el || !enabled) return;
    const measure = () => {
      const r = el.getBoundingClientRect();
      setSize((s) => (s && Math.round(s.w) === Math.round(r.width) && Math.round(s.h) === Math.round(r.height) ? s : { w: r.width, h: r.height }));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [target, enabled]);

  // Tandai pembungkus dok supaya latar kaca CSS-nya dimatikan selama lapisan ini aktif.
  useEffect(() => {
    const wrap = target.current?.parentElement;
    if (!wrap) return;
    wrap.classList.toggle("has-liquid", enabled && !!size);
    return () => wrap.classList.remove("has-liquid");
  }, [target, enabled, size]);

  if (!enabled || !size || size.w < 10) return null;
  const w = Math.round(size.w);
  const h = Math.round(size.h);
  return (
    <div className="dock-liquid" aria-hidden="true">
      <LiquidGlass
        key={`${w}x${h}`}
        displacementScale={64}
        blurAmount={0.05 + frost * 0.45}
        saturation={150}
        aberrationIntensity={2}
        elasticity={0}
        cornerRadius={Math.round(h / 2)}
        padding="0"
        mode="standard"
        style={{ position: "absolute", top: "50%", left: "50%" }}
      >
        <div style={{ width: w, height: h }} />
      </LiquidGlass>
    </div>
  );
}
