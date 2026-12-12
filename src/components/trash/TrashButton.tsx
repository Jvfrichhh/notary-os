"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Trash2, X } from "lucide-react";
import { deleteToTrash, previewDelete } from "@/app/(dashboard)/trash/actions";
import { usePhrase } from "@/components/i18n/LocaleProvider";

/**
 * Tombol "Hapus": menampilkan ringkasan (apa saja yang ikut terhapus), lalu memindahkan data ke
 * Tempat Sampah dan kembali ke daftar dengan bilah "Batalkan".
 */
export function TrashButton({ type, id, compact = false, redirectTo }: { type: string; id: string; compact?: boolean; redirectTo?: string | null }) {
  const tp = usePhrase();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [info, setInfo] = useState<{ label?: string; extra?: Record<string, number>; error?: string } | null>(null);
  const [pending, start] = useTransition();

  function ask() {
    setOpen(true);
    setInfo(null);
    start(async () => setInfo(await previewDelete(type, id)));
  }

  function confirm() {
    start(async () => {
      const r = await deleteToTrash(type, id);
      if (r.error) return setInfo((s) => ({ ...s, error: r.error }));
      setOpen(false);
      const to = redirectTo === null ? null : (redirectTo ?? r.href);
      const qs = `trashed=${encodeURIComponent(r.groupId ?? "")}&label=${encodeURIComponent(r.label ?? "")}`;
      if (to) router.push(`${to}${to.includes("?") ? "&" : "?"}${qs}`);
      else router.refresh();
    });
  }

  const extra = Object.entries(info?.extra ?? {});
  return (
    <>
      <button
        type="button"
        onClick={ask}
        className={
          compact
            ? "inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-status-overdue hover:bg-status-overdue/10"
            : "flex items-center gap-1.5 rounded-md border border-border px-3 py-2 text-sm font-medium text-status-overdue hover:bg-status-overdue/10"
        }
        aria-label={tp("Hapus")}
      >
        <Trash2 className={compact ? "h-3.5 w-3.5" : "h-4 w-4"} />
        {tp("Hapus")}
      </button>
      {open && (
        <div className="fixed inset-0 z-[80] flex items-end justify-center bg-black/40 p-4 sm:items-center" role="dialog" aria-modal="true" onClick={() => !pending && setOpen(false)}>
          <div className="surface surface-opaque glass-pop w-full max-w-md rounded-xl border border-border bg-background p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-3">
              <h2 className="text-base font-bold text-foreground">{tp("Pindahkan ke Tempat Sampah?")}</h2>
              <button type="button" onClick={() => setOpen(false)} className="rounded p-1 text-muted-foreground hover:bg-muted" aria-label={tp("Tutup")}>
                <X className="h-4 w-4" />
              </button>
            </div>
            {!info && <p className="mt-3 text-sm text-muted-foreground">{tp("Memeriksa data terkait...")}</p>}
            {info?.label && (
              <div className="mt-3 space-y-2 text-sm">
                <p className="font-semibold text-foreground">{info.label}</p>
                {extra.length > 0 && (
                  <p className="text-muted-foreground">
                    {tp("Ikut dipindahkan:")} {extra.map(([k, n]) => `${n} ${tp(k).toLowerCase()}`).join(", ")}.
                  </p>
                )}
                <p className="text-muted-foreground">{tp("Data masih bisa dipulihkan dari Tempat Sampah. Hapus permanen hanya oleh Notaris.")}</p>
              </div>
            )}
            {info?.error && <p className="mt-3 rounded-md bg-status-overdue/10 px-3 py-2 text-sm text-status-overdue">{info.error}</p>}
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" onClick={() => setOpen(false)} disabled={pending} className="rounded-md border border-border px-3 py-2 text-sm font-medium text-foreground hover:bg-muted">
                {tp("Batal")}
              </button>
              {info?.label && !info.error && (
                <button type="button" onClick={confirm} disabled={pending} className="flex items-center gap-1.5 rounded-md bg-status-overdue px-3 py-2 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-60">
                  <Trash2 className="h-4 w-4" />
                  {pending ? tp("Menghapus...") : tp("Hapus")}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
