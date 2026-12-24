"use client";

import Form from "next/form";
import { usePathname } from "next/navigation";
import { useRef } from "react";

/**
 * Form pencarian / filter daftar: Enter mencari, pilihan status atau tanggal langsung diterapkan,
 * dan halaman tidak dimuat ulang penuh.
 */
export function FilterForm({ className, children }: { className?: string; children: React.ReactNode }) {
  const pathname = usePathname() ?? "";
  const ref = useRef<HTMLFormElement>(null);
  return (
    <Form
      ref={ref}
      action={pathname}
      className={className}
      onChange={(e) => {
        const t = e.target as unknown as HTMLElement;
        if (t instanceof HTMLSelectElement) ref.current?.requestSubmit();
      }}
    >
      {children}
      {/* Tombol tersembunyi supaya Enter selalu mengirim, juga dari keyboard HP. */}
      <button type="submit" className="sr-only" tabIndex={-1} aria-hidden="true" />
    </Form>
  );
}
