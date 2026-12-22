"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { recordOldDeeds } from "@/app/(dashboard)/archive/actions";
import { usePopup } from "@/components/popup/DialogShell";
import { toast } from "@/components/popup/toast";
import { usePhrase } from "@/components/i18n/LocaleProvider";

/** Catat nomor akta (akta lama / akta yang tidak dibuat dari draft) langsung dari halaman pekerjaan. */
export function QuickDeedForm({ jobId, defaultJenis, jobOpen }: { jobId: string; defaultJenis: string; jobOpen: boolean }) {
  const tp = usePhrase();
  const router = useRouter();
  const popup = usePopup();
  const [nomor, setNomor] = useState("");
  const [tanggal, setTanggal] = useState("");
  const [jenis, setJenis] = useState(defaultJenis);
  const [selesai, setSelesai] = useState(jobOpen);
  const [msg, setMsg] = useState<{ ok?: string; error?: string }>({});
  const [pending, start] = useTransition();
  const field = "h-9 rounded-md border border-input bg-background px-2 text-sm";

  function save(e: React.FormEvent) {
    e.preventDefault();
    start(async () => {
      const r = await recordOldDeeds([{ jobId, nomor, tanggal, jenis }], selesai);
      setMsg({ ok: r.ok, error: r.failed?.[jobId] ?? r.error });
      if (r.ok) {
        setNomor("");
        setTanggal("");
        router.refresh();
        if (popup) {
          toast(r.ok);
          popup.close();
        }
      }
    });
  }

  return (
    <form onSubmit={save} className="space-y-4">
      <div className="flex flex-wrap items-end gap-2">
        <label className="text-xs text-muted-foreground">
          {tp("Nomor")}
          <input value={nomor} onChange={(e) => setNomor(e.target.value)} inputMode="numeric" placeholder="15" required className={`mt-1 block w-20 ${field}`} />
        </label>
        <label className="text-xs text-muted-foreground">
          {tp("Tanggal akta")}
          <input type="date" value={tanggal} onChange={(e) => setTanggal(e.target.value)} required className={`mt-1 block ${field}`} />
        </label>
        <label className="min-w-[200px] flex-1 text-xs text-muted-foreground">
          {tp("Jenis akta")}
          <input value={jenis} onChange={(e) => setJenis(e.target.value)} className={`mt-1 block w-full ${field}`} />
        </label>
        <button type="submit" disabled={pending} className="h-9 rounded-md bg-primary px-3 text-sm font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-60">
          {pending ? tp("Menyimpan...") : tp("Simpan")}
        </button>
      </div>
      {jobOpen && (
        <label className="flex items-center gap-2 text-xs text-muted-foreground">
          <input type="checkbox" checked={selesai} onChange={(e) => setSelesai(e.target.checked)} />
          {tp("Sekalian tandai pekerjaan ini selesai (tanggal selesai = tanggal akta)")}
        </label>
      )}
      {msg.error && <p className="text-xs text-status-overdue">{msg.error}</p>}
      {msg.ok && <p className="text-xs text-status-on-track">{msg.ok}</p>}
    </form>
  );
}
