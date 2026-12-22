"use client";

import { useSelectedLayoutSegments } from "next/navigation";

/**
 * Memasang ulang isi halaman setiap pindah rute (key = rute halaman) supaya animasi masuk di
 * template.tsx (.page-enter) diputar lagi, juga antar halaman dalam satu menu (daftar -> detail).
 * Memakai segmen halaman, bukan alamat: saat form dibuka sebagai pop up alamatnya berubah
 * tetapi halaman di belakangnya harus tetap diam.
 */
export function PageTransition({ children }: { children: React.ReactNode }) {
  const segments = useSelectedLayoutSegments();
  return (
    <div key={segments.join("/")} className="page-shell">
      {children}
    </div>
  );
}
