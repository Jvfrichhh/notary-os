/**
 * Konstanta tema (terang/gelap). Modul biasa TANPA "use client" supaya bisa
 * dipakai server (app/layout.tsx membaca cookie) maupun komponen klien.
 * Catatan: mengimpor konstanta dari file "use client" ke komponen server
 * menghasilkan referensi klien, bukan nilainya -> cookie tidak pernah terbaca
 * (penyebab tema "balik terang" setelah muat ulang).
 */
/** Kunci penyimpanan pilihan tema di browser ("light" | "dark"). */
export const THEME_KEY = "nexora:theme";

/**
 * Dijalankan di <head> sebelum halaman tampil, supaya tidak "berkedip" putih:
 * pakai pilihan tersimpan, bila belum ada ikuti pengaturan perangkat.
 */
export const THEME_COOKIE = "nexora-theme";

/** Tema awal bila belum pernah memilih: gelap. */
export const DEFAULT_THEME: "dark" | "light" = "dark";

/**
 * Dijalankan di <head> sebelum halaman tampil. Selalu menerapkan pilihan
 * (cookie -> localStorage -> bawaan gelap) ke <html>, apa pun yang dirender
 * server, lalu menyamakan cookie & localStorage. Jadi muat ulang tidak pernah
 * "balik" ke tema lain, bahkan bila HTML datang dari cache atau tanpa cookie.
 */
/** Pilihan mode tampilan: terang, gelap, atau otomatis mengikuti perangkat. */
export type ThemePref = "dark" | "light" | "auto";
export const isThemePref = (v: unknown): v is ThemePref => v === "dark" || v === "light" || v === "auto";

/**
 * Tingkat kaca Liquid Glass (Pengaturan > Tampilan): 0 = bening, 100 = buram.
 * Diterapkan sebagai variabel CSS --frost (0-1) di <html>.
 */
export const GLASS_KEY = "nexora:glass";
/**
 * Sidebar layar lebar: bawaannya kecil (hanya ikon). Bila dilebarkan, cookie menyimpan versi aplikasi
 * saat itu, jadi setiap ada pembaruan sidebar kembali kecil. Cookie supaya server langsung merender lebar yang benar.
 */
export const SIDEBAR_COOKIE = "nexora-sidebar";
export const SIDEBAR_FULL = `full.${process.env.APP_VERSION ?? "dev"}`;
export const GLASS_COOKIE = "nexora-glass";
export const DEFAULT_GLASS = 35;
/** Nilai lama (clear/regular/solid) dari versi sebelumnya tetap dikenali. */
const GLASS_LAMA: Record<string, number> = { clear: 15, regular: 35, solid: 90 };
export function parseGlass(v: unknown): number {
  if (typeof v !== "string" || v === "") return DEFAULT_GLASS;
  if (v in GLASS_LAMA) return GLASS_LAMA[v];
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(100, Math.max(0, Math.round(n))) : DEFAULT_GLASS;
}

export const THEME_INIT_SCRIPT = `try{var d=document.documentElement,p=null,c=document.cookie.match(/(?:^|; )${THEME_COOKIE}=(dark|light|auto)/);if(c)p=c[1];else{try{p=localStorage.getItem("${THEME_KEY}")}catch(e){}}if(p!=="dark"&&p!=="light"&&p!=="auto")p="${DEFAULT_THEME}";var mq=window.matchMedia("(prefers-color-scheme: dark)"),ap=function(){var t=d.dataset.theme==="auto"?(mq.matches?"dark":"light"):d.dataset.theme;d.classList.toggle("dark",t==="dark");d.style.colorScheme=t};d.dataset.theme=p;ap();if(mq.addEventListener)mq.addEventListener("change",function(){if(d.dataset.theme==="auto")ap()});try{localStorage.setItem("${THEME_KEY}",p)}catch(e){}document.cookie="${THEME_COOKIE}="+p+";path=/;max-age=31536000;SameSite=Lax"+(location.protocol==="https:"?";Secure":"");var g=null,gc=document.cookie.match(/(?:^|; )${GLASS_COOKIE}=([a-z0-9]+)/);if(gc)g=gc[1];else{try{g=localStorage.getItem("${GLASS_KEY}")}catch(e){}}var L={clear:15,regular:35,solid:90},n=g in L?L[g]:Number(g);if(g===null||g===""||!isFinite(n))n=${DEFAULT_GLASS};n=Math.min(100,Math.max(0,Math.round(n)));d.dataset.glass=String(n);d.style.setProperty("--frost",String(n/100))}catch(e){}`;
