"use client";

import { useSelectedLayoutSegments } from "next/navigation";

/**
 * Konten halaman masuk dengan pegas kecil (naik 10px + fade) setiap pindah
 * rute; key = rute halaman supaya animasi dipicu ulang. Reduce-motion -> fade saja.
 * Memakai segmen halaman, bukan alamat: saat form dibuka sebagai pop up alamatnya berubah
 * tetapi halaman di belakangnya harus tetap diam.
 */
export function PageTransition({ children }: { children: React.ReactNode }) {
  const segments = useSelectedLayoutSegments();
  return (
    <div key={segments.join("/")} className="page-enter">
      {children}
    </div>
  );
}
