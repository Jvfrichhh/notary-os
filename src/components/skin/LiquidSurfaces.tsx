"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import LiquidGlass from "liquid-glass-react";

/**
 * Liquid Glass sungguhan (library liquid-glass-react: pembiasan tepi + aberasi warna)
 * untuk SEMUA panel kaca (.surface): sidebar, bilah atas, dok HP, menu, kartu, login.
 *
 * Panelnya sendiri tidak diubah: ke dalam tiap panel disisipkan satu lapisan latar
 * (.lg-layer, absolut, seukuran panel, di bawah isinya), jadi tata letak tetap sama.
 * Hanya aktif bila efeknya benar-benar tampil (Chromium non-iOS) dan perangkat tidak
 * meminta kurangi gerakan/transparansi/kontras lebih; selain itu kaca CSS biasa dipakai.
 * Supaya ringan: lapisan hanya dipasang pada panel yang terlihat di layar, dan efek
 * elastis (mengikuti kursor) dimatikan.
 */

// Posisi kursor tetap = library tidak memasang pelacak mousemove (elastis mati).
const FUNCTIONAL = ".sidebar-panel, .topbar-panel, .mobile-dock, .drawer-panel, .glass-pop, .surface-opaque, .portal-top, .glass-bar";
const DIAM = { x: 0, y: 0 };

function useLiquidSupport(): boolean {
  const [ok, setOk] = useState(false);
  useEffect(() => {
    const ua = navigator.userAgent;
    const brands = (navigator as Navigator & { userAgentData?: { brands?: { brand: string }[] } }).userAgentData?.brands ?? [];
    const chromium = brands.some((b) => /Chromium/i.test(b.brand)) || (/Chrome\//.test(ua) && !/CriOS|FxiOS|Firefox/.test(ua));
    const supports = typeof CSS !== "undefined" && CSS.supports("backdrop-filter", "blur(1px)");
    const mqs = [
      window.matchMedia("(prefers-reduced-motion: reduce)"),
      window.matchMedia("(prefers-reduced-transparency: reduce)"),
      window.matchMedia("(prefers-contrast: more)")
    ];
    const update = () => setOk(chromium && supports && document.documentElement.dataset.skin === "glass" && !mqs.some((m) => m.matches));
    update();
    mqs.forEach((m) => m.addEventListener?.("change", update));
    return () => mqs.forEach((m) => m.removeEventListener?.("change", update));
  }, []);
  return ok;
}

/** Tingkat kaca dari Pengaturan > Tampilan (--frost di <html>), ikut berubah seketika. */
function useFrost(): number {
  const [frost, setFrost] = useState(0.35);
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
  return frost;
}

let nextId = 1;
const ids = new WeakMap<HTMLElement, number>();
const idOf = (el: HTMLElement) => {
  let id = ids.get(el);
  if (!id) {
    id = nextId++;
    ids.set(el, id);
  }
  return id;
};

export function LiquidSurfaces() {
  const enabled = useLiquidSupport();
  const frost = useFrost();
  const [els, setEls] = useState<HTMLElement[]>([]);

  // Cari semua panel kaca; ulangi bila halaman berubah (navigasi, menu dibuka, dst).
  useEffect(() => {
    if (!enabled) {
      setEls([]);
      return;
    }
    let raf = 0;
    const scan = () => {
      raf = 0;
      const found = Array.from(document.querySelectorAll<HTMLElement>(".surface")).filter((el) => !el.closest(".glass-preview"));
      setEls((prev) => (prev.length === found.length && prev.every((e, i) => e === found[i]) ? prev : found));
    };
    scan();
    const mo = new MutationObserver((records) => {
      // Abaikan perubahan yang hanya berasal dari lapisan kaca ini sendiri.
      const milikSendiri = (r: MutationRecord) =>
        (r.target instanceof Element && !!r.target.closest(".lg-layer")) ||
        Array.from(r.addedNodes).concat(Array.from(r.removedNodes)).every((n) => n instanceof HTMLElement && n.classList.contains("lg-layer"));
      if (records.every(milikSendiri)) return;
      if (!raf) raf = requestAnimationFrame(scan);
    });
    mo.observe(document.body, { childList: true, subtree: true });
    return () => {
      mo.disconnect();
      if (raf) cancelAnimationFrame(raf);
    };
  }, [enabled]);

  if (!enabled) return null;
  return (
    <>
      {els.map((el) => (
        <SurfaceGlass key={idOf(el)} el={el} frost={frost} />
      ))}
    </>
  );
}

function SurfaceGlass({ el, frost }: { el: HTMLElement; frost: number }) {
  const [visible, setVisible] = useState(false);
  const [size, setSize] = useState<{ w: number; h: number; r: number } | null>(null);
  const [ready, setReady] = useState(!el.classList.contains("glass-pop"));

  // Menu/popover muncul dengan animasi skala: pasang kaca setelah animasinya selesai.
  useEffect(() => {
    if (ready) return;
    const t = setTimeout(() => setReady(true), 520);
    return () => clearTimeout(t);
  }, [ready]);

  // Hanya panel yang terlihat (atau hampir terlihat) yang diberi kaca.
  useEffect(() => {
    const io = new IntersectionObserver(([e]) => setVisible(e.isIntersecting), { rootMargin: "200px" });
    io.observe(el);
    return () => io.disconnect();
  }, [el]);

  // Ukuran & radius sudut panel (ukuran tanpa transformasi, dibulatkan supaya tidak sering dipasang ulang).
  useEffect(() => {
    const measure = () => {
      const w = Math.round(el.offsetWidth / 2) * 2;
      const h = Math.round(el.offsetHeight / 2) * 2;
      const r = Math.min(parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0, h / 2);
      setSize((s) => (s && s.w === w && s.h === h && s.r === r ? s : { w, h, r }));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [el]);

  const on = visible && ready && !!size && size.w >= 24 && size.h >= 24;
  useEffect(() => {
    el.classList.toggle("has-liquid", on);
    // Lapisan kaca diposisikan absolut terhadap panel: panel yang static (mis. bilah atas di desktop)
    // dijadikan relative, kalau tidak kacanya bergeser ke tengah halaman.
    const fixPos = () => {
      el.classList.remove("lg-pos");
      if (on && getComputedStyle(el).position === "static") el.classList.add("lg-pos");
    };
    fixPos();
    window.addEventListener("resize", fixPos);
    return () => {
      window.removeEventListener("resize", fixPos);
      el.classList.remove("has-liquid", "lg-pos");
    };
  }, [el, on]);

  if (!on || !size) return null;
  // Panel fungsional (sidebar, topbar, dok, menu) dibiaskan kuat; kartu konten cukup lembut
  // supaya sudut kartu kecil tidak terlihat "kotor".
  const functional = el.matches(FUNCTIONAL);
  const large = size.w * size.h > 160000;
  return createPortal(
    <div className="lg-layer" aria-hidden="true">
      <LiquidGlass
        key={`${size.w}x${size.h}x${size.r}`}
        displacementScale={functional ? (large ? 60 : 80) : 26}
        blurAmount={0.01 + frost * 0.4}
        saturation={150}
        aberrationIntensity={2}
        elasticity={0}
        cornerRadius={Math.round(size.r)}
        padding="0"
        mode="standard"
        globalMousePos={DIAM}
        mouseOffset={DIAM}
        style={{ position: "absolute", top: "50%", left: "50%" }}
      >
        <div style={{ width: size.w, height: size.h }} />
      </LiquidGlass>
    </div>,
    el
  );
}
