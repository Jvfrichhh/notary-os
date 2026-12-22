"use client";

import { useEffect, useId, useLayoutEffect, useState } from "react";
import { createPortal } from "react-dom";

/**
 * Liquid Glass sungguhan (teknik liquid-glass-react: pembiasan tepi + aberasi warna lewat
 * filter SVG di atas backdrop-filter) untuk SEMUA panel kaca (.surface).
 * Bedanya dari library: peta pembiasan dibuat pas untuk ukuran & sudut tiap panel (library
 * memakai satu gambar persegi yang dipotong, sehingga muncul garis di tengah panel lebar/tinggi),
 * tidak ada transisi ukuran (library mulai dari 270x69 lalu "membuka"), dan langsung tampil.
 *
 * Panelnya sendiri tidak diubah: ke dalam tiap panel disisipkan satu lapisan latar
 * (.lg-layer, absolut, seukuran panel, di bawah isinya), jadi tata letak tetap sama.
 * Hanya aktif bila efeknya benar-benar tampil (Chromium non-iOS) dan perangkat tidak
 * meminta kurangi gerakan/transparansi/kontras lebih; selain itu kaca CSS biasa dipakai.
 * Supaya ringan: lapisan hanya dipasang pada panel yang terlihat di layar, dan efek
 * elastis (mengikuti kursor) dimatikan.
 */

/** Dikirim Sidebar setelah animasi lebarnya selesai (kelas "side-moving" di <html> sudah dilepas). */
export const SIDE_SETTLED = "nexora:side-settled";

const FUNCTIONAL = ".sidebar-panel, .topbar-panel, .mobile-dock, .drawer-panel, .glass-pop, .surface-opaque, .portal-top, .glass-bar";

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

/** Latar foto sendiri: kaca dibuat lebih buram supaya teks tetap terbaca di atas foto ramai. */
function usePhotoBackground(): boolean {
  const [photo, setPhoto] = useState(false);
  useEffect(() => {
    const read = () => setPhoto(!!document.querySelector('.glass-bg[data-bg="foto"]'));
    read();
    const mo = new MutationObserver(read);
    mo.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-bg"] });
    return () => mo.disconnect();
  }, []);
  return photo;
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

/**
 * Panel dari server yang belum "dipegang" React (bagian dalam <Suspense> menyusul belakangan) tidak
 * boleh disisipi lapisan: React akan menganggap isinya berbeda lalu menggambar ulang halaman, dan
 * ketikan yang sudah diisi (mis. di halaman login) hilang.
 */
const hydrated = (el: HTMLElement) => Object.keys(el).some((k) => k.startsWith("__reactFiber$"));

export function LiquidSurfaces() {
  const enabled = useLiquidSupport();
  const frost = useFrost();
  const photo = usePhotoBackground();
  const [els, setEls] = useState<HTMLElement[]>([]);

  // Cari semua panel kaca; ulangi bila halaman berubah (navigasi, menu dibuka, dst).
  useEffect(() => {
    if (!enabled) {
      setEls([]);
      return;
    }
    let raf = 0;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const giveUp = Date.now() + 5000;
    const scan = () => {
      raf = 0;
      const all = Array.from(document.querySelectorAll<HTMLElement>(".surface")).filter((el) => !el.closest(".glass-preview"));
      const waiting = Date.now() < giveUp && all.some((el) => !hydrated(el));
      const found = waiting ? all.filter(hydrated) : all;
      clearTimeout(retry);
      if (waiting) retry = setTimeout(scan, 80);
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
      clearTimeout(retry);
      if (raf) cancelAnimationFrame(raf);
    };
  }, [enabled]);

  // Tanda di <html>: kaca CSS sementara (sebelum lapisan pembiasan terpasang) memakai warna
  // & blur yang sama, jadi pergantiannya tidak terlihat.
  useEffect(() => {
    document.documentElement.classList.toggle("lg-on", enabled);
    return () => document.documentElement.classList.remove("lg-on");
  }, [enabled]);

  if (!enabled) return null;
  return (
    <>
      {els.map((el) => (
        <SurfaceGlass key={idOf(el)} el={el} frost={frost} photo={photo} />
      ))}
    </>
  );
}

function SurfaceGlass({ el, frost, photo }: { el: HTMLElement; frost: number; photo: boolean }) {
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
  useLayoutEffect(() => {
    const measure = () => {
      // Sidebar sedang melebar/menyempit: semua panel berubah ukuran di setiap frame. Peta pembiasan
      // cukup dibuat ulang sekali setelah gerakannya selesai (event SIDE_SETTLED).
      if (document.documentElement.classList.contains("side-moving")) return;
      const w = Math.round(el.offsetWidth / 2) * 2;
      const h = Math.round(el.offsetHeight / 2) * 2;
      const r = Math.min(parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0, h / 2);
      setSize((s) => (s && s.w === w && s.h === h && s.r === r ? s : { w, h, r }));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    window.addEventListener(SIDE_SETTLED, measure);
    return () => {
      ro.disconnect();
      window.removeEventListener(SIDE_SETTLED, measure);
    };
  }, [el]);

  const on = visible && ready && !!size && size.w >= 24 && size.h >= 24;
  // useLayoutEffect: kelas & lapisan dipasang di frame yang sama, jadi tidak ada frame "bening".
  useLayoutEffect(() => {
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
  // Panel fungsional (sidebar, topbar, dok, menu) dibiaskan; kartu konten hanya blur.
  const functional = el.matches(FUNCTIONAL);
  return createPortal(<LiquidLayer w={size.w} h={size.h} r={size.r} strong={functional} blur={Math.max(4, frost * 30) + (photo ? 10 : 0)} />, el);
}

/* ------------------------------------------------------------------ */
/* Peta pembiasan: dibuat sekali per ukuran panel, disimpan di cache.  */
/* ------------------------------------------------------------------ */
const mapCache = new Map<string, string>();

/**
 * Peta displacement untuk persegi panjang bersudut bulat w x h (radius r).
 * Hanya pita tepi selebar `band` yang membiaskan (menarik isi dari arah dalam); bagian tengah
 * netral (128) sehingga tengah panel bersih tanpa garis. Kanal R = geser X, B = geser Y.
 */
function displacementMapFor(w: number, h: number, r: number, band: number): string {
  const key = `${w}x${h}x${r}x${band}`;
  const hit = mapCache.get(key);
  if (hit) return hit;
  const k = Math.min(1, 320 / Math.max(w, h)); // resolusi peta (diregangkan halus oleh browser)
  const cw = Math.max(8, Math.round(w * k));
  const ch = Math.max(8, Math.round(h * k));
  const canvas = document.createElement("canvas");
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext("2d");
  if (!ctx) return "";
  const img = ctx.createImageData(cw, ch);
  const hx = w / 2;
  const hy = h / 2;
  const rr = Math.min(r, hx, hy);
  for (let y = 0; y < ch; y++) {
    const py = ((y + 0.5) / ch) * h - hy;
    for (let x = 0; x < cw; x++) {
      const px = ((x + 0.5) / cw) * w - hx;
      // Jarak bertanda ke tepi persegi bersudut bulat + arah normal ke luar.
      const qx = Math.abs(px) - (hx - rr);
      const qy = Math.abs(py) - (hy - rr);
      let dist: number;
      let nx: number;
      let ny: number;
      if (qx > 0 && qy > 0) {
        const len = Math.hypot(qx, qy) || 1;
        dist = rr - len;
        nx = (qx / len) * Math.sign(px);
        ny = (qy / len) * Math.sign(py);
      } else if (qx > qy) {
        dist = rr - qx;
        nx = Math.sign(px);
        ny = 0;
      } else {
        dist = rr - qy;
        nx = 0;
        ny = Math.sign(py);
      }
      // Kekuatan: 1 tepat di tepi, turun halus (smoothstep) ke 0 di ujung dalam pita.
      const t = Math.max(0, Math.min(1, 1 - dist / band));
      const f = t * t * (3 - 2 * t);
      const o = (y * cw + x) * 4;
      // Tarik isi dari arah dalam (negatif normal ke luar) => tepi tampak melengkung seperti lensa.
      img.data[o] = 128 - nx * f * 127;
      img.data[o + 1] = 128;
      img.data[o + 2] = 128 - ny * f * 127;
      img.data[o + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const url = canvas.toDataURL("image/png");
  if (mapCache.size > 80) mapCache.clear();
  mapCache.set(key, url);
  return url;
}

function LiquidLayer({ w, h, r, strong, blur }: { w: number; h: number; r: number; strong: boolean; blur: number }) {
  // Kartu konten ikut bergulir: pembiasan SVG-nya harus dihitung ulang di setiap frame dan membuat
  // scroll patah-patah (terukur ±40x lebih berat). Kartu cukup blur; pembiasan tepi hanya untuk
  // panel yang diam (sidebar, bilah atas, menu).
  const id = `lg${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const band = Math.min(30, Math.min(w, h) / 3);
  const scale = 34;
  // Peta dibuat per kelipatan 16px (diregangkan pas ke ukuran asli), supaya saat jendela
  // di-resize tidak membuat ulang peta di setiap frame.
  const bw = Math.max(16, Math.round(w / 16) * 16);
  const bh = Math.max(16, Math.round(h / 16) * 16);
  const map = strong ? displacementMapFor(bw, bh, Math.round(r), Math.round(band)) : "";
  if (strong && !map) return null;
  return (
    <div className="lg-layer" aria-hidden="true">
      {strong && (
      <svg width="0" height="0" style={{ position: "absolute" }} aria-hidden="true">
        <filter id={id} x="0" y="0" width="100%" height="100%" colorInterpolationFilters="sRGB">
          <feImage href={map} x="0" y="0" width={w} height={h} preserveAspectRatio="none" result="MAP" />
          {/* Aberasi warna tipis: tiap kanal dibiaskan sedikit berbeda, hanya terasa di tepi. */}
          <feDisplacementMap in="SourceGraphic" in2="MAP" scale={scale} xChannelSelector="R" yChannelSelector="B" result="DR" />
          <feColorMatrix in="DR" type="matrix" values="1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0" result="R" />
          <feDisplacementMap in="SourceGraphic" in2="MAP" scale={scale * 0.92} xChannelSelector="R" yChannelSelector="B" result="DG" />
          <feColorMatrix in="DG" type="matrix" values="0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0" result="G" />
          <feDisplacementMap in="SourceGraphic" in2="MAP" scale={scale * 0.84} xChannelSelector="R" yChannelSelector="B" result="DB" />
          <feColorMatrix in="DB" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0" result="B" />
          <feBlend in="R" in2="G" mode="screen" result="RG" />
          <feBlend in="RG" in2="B" mode="screen" />
        </filter>
      </svg>
      )}
      <span
        className="lg-warp"
        style={{
          WebkitBackdropFilter: `blur(${blur.toFixed(1)}px) saturate(150%)`,
          backdropFilter: `blur(${blur.toFixed(1)}px) saturate(150%)`,
          filter: strong ? `url(#${id})` : undefined
        }}
      />
    </div>
  );
}
