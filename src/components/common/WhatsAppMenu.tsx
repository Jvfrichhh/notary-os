"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { MessageCircle } from "lucide-react";
import { usePhrase } from "@/components/i18n/LocaleProvider";

/** Tombol "WhatsApp": pilih pesan, WhatsApp terbuka dengan pesan siap kirim. */
export function WhatsAppMenu({ number, templates, editHref }: { number: string | null; templates: { key: string; label: string; text: string }[]; editHref?: string }) {
  const tp = usePhrase();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);
  const btn = "flex items-center gap-1.5 rounded-md border border-border px-3 py-2 text-sm font-medium text-foreground hover:bg-muted";
  if (!number)
    return editHref ? (
      <Link href={editHref} scroll={false} className={btn} title={tp("Nomor HP klien belum diisi")}>
        <MessageCircle className="h-4 w-4" />
        {tp("Isi nomor HP")}
      </Link>
    ) : null;
  return (
    <div ref={ref} className="relative">
      <button type="button" onClick={() => setOpen((o) => !o)} className={btn} aria-expanded={open}>
        <MessageCircle className="h-4 w-4 text-[#25D366]" />
        WhatsApp
      </button>
      {open && (
        <div className="surface surface-opaque glass-pop absolute right-0 z-50 mt-2 w-72 rounded-lg border border-border bg-background p-1 shadow-lg">
          {templates.map((t) => (
            <a
              key={t.key}
              href={`https://wa.me/${number}?text=${encodeURIComponent(t.text)}`}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => setOpen(false)}
              className="block rounded-md px-3 py-2 text-sm hover:bg-muted"
            >
              <span className="font-medium text-foreground">{tp(t.label)}</span>
              <span className="mt-0.5 line-clamp-2 block text-xs text-muted-foreground">{t.text.split("\n").filter(Boolean)[1] ?? ""}</span>
            </a>
          ))}
          <a href={`https://wa.me/${number}`} target="_blank" rel="noopener noreferrer" className="block rounded-md px-3 py-2 text-sm text-muted-foreground hover:bg-muted">
            {tp("Chat kosong")}
          </a>
        </div>
      )}
    </div>
  );
}
