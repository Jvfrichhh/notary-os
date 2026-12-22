"use client";

import { useEffect } from "react";

/**
 * React 19 mengosongkan <form action={...}> setiap kali server selesai membalas, termasuk saat
 * isiannya DITOLAK (nomor dobel, kolom kurang) -- orang jadi mengetik ulang semuanya. Di aplikasi
 * kantor pengosongan itu dicegah; form yang berhasil toh ditutup atau berpindah halaman.
 * Kecuali form unggah file di luar pop up: file yang sudah terkirim tidak boleh tetap terpilih.
 */
export function KeepInputs() {
  useEffect(() => {
    const on = (e: Event) => {
      const f = e.target;
      if (!(f instanceof HTMLFormElement)) return;
      if (f.querySelector('input[type="file"]') && !f.closest("dialog")) return;
      e.preventDefault();
    };
    document.addEventListener("reset", on, true);
    return () => document.removeEventListener("reset", on, true);
  }, []);
  return null;
}
