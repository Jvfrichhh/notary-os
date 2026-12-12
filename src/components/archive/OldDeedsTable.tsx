"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { recordOldDeeds } from "@/app/(dashboard)/archive/actions";
import { usePhrase } from "@/components/i18n/LocaleProvider";

interface Row {
  id: string;
  number: string;
  client: string;
  service: string;
  description: string | null;
  open: boolean;
  createdAt: string;
}

/** Tabel isian cepat: nomor + tanggal (+ jenis) per pekerjaan, simpan sekaligus. */
export function OldDeedsTable({ rows, total }: { rows: Row[]; total: number }) {
  const tp = usePhrase();
  const router = useRouter();
  const [vals, setVals] = useState<Record<string, { nomor: string; tanggal: string; jenis: string }>>({});
  const [selesai, setSelesai] = useState(true);
  const [failed, setFailed] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<{ ok?: string; error?: string }>({});
  const [pending, start] = useTransition();
  const get = (r: Row) => vals[r.id] ?? { nomor: "", tanggal: "", jenis: r.service };
  const set = (r: Row, k: "nomor" | "tanggal" | "jenis", v: string) => setVals((m) => ({ ...m, [r.id]: { ...get(r), [k]: v } }));
  const filled = rows.filter((r) => get(r).nomor.trim());
  const field = "h-9 rounded-md border bg-background px-2 text-sm";

  function save() {
    start(async () => {
      const r = await recordOldDeeds(
        filled.map((row) => ({ jobId: row.id, ...get(row) })),
        selesai
      );
      setFailed(r.failed ?? {});
      setMsg({ ok: r.ok, error: r.error });
      if (r.ok) {
        // Baris yang berhasil dikosongkan; yang gagal tetap untuk diperbaiki.
        setVals((m) => Object.fromEntries(Object.entries(m).filter(([id]) => r.failed?.[id])));
        router.refresh();
      }
    });
  }

  return (
    <div className="space-y-3">
      <div className="surface sticky top-2 z-20 flex flex-wrap items-center gap-3 rounded-xl border border-border bg-background p-3">
        <span className="text-sm font-semibold text-foreground">
          {filled.length} {tp("akta siap disimpan")}
        </span>
        <label className="flex items-center gap-2 text-sm text-muted-foreground">
          <input type="checkbox" checked={selesai} onChange={(e) => setSelesai(e.target.checked)} />
          {tp("Tandai pekerjaannya selesai (tanpa pemberitahuan ke klien)")}
        </label>
        <button type="button" onClick={save} disabled={pending || !filled.length} className="ml-auto h-10 rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-50">
          {pending ? tp("Menyimpan...") : tp("Simpan semua")}
        </button>
        {msg.ok && <span className="w-full text-sm text-status-on-track">{msg.ok}</span>}
        {msg.error && <span className="w-full text-sm text-status-overdue">{msg.error}</span>}
      </div>
      <p className="text-xs text-muted-foreground">
        {rows.length < total ? `${tp("Menampilkan")} ${rows.length} ${tp("dari")} ${total} ${tp("(paling lama dulu). Setelah disimpan, daftar berikutnya muncul.")}` : `${total} ${tp("pekerjaan belum punya nomor akta.")}`}{" "}
        {tp("Tips: ketik nomor, Tab ke tanggal, Tab lagi ke baris berikutnya.")}
      </p>
      <div className="surface overflow-x-auto rounded-xl border border-border">
        <table className="w-full min-w-[900px] text-sm">
          <thead>
            <tr className="border-b border-border text-left text-xs uppercase tracking-wide text-muted-foreground">
              <th className="px-3 py-2">{tp("Pekerjaan")}</th>
              <th className="px-3 py-2">{tp("Klien")}</th>
              <th className="px-3 py-2">{tp("No. akta")}</th>
              <th className="px-3 py-2">{tp("Tanggal akta")}</th>
              <th className="px-3 py-2">{tp("Jenis akta")}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const v = get(r);
              const err = failed[r.id];
              return (
                <tr key={r.id} className="border-b border-border align-top last:border-0">
                  <td className="px-3 py-2">
                    <Link href={`/jobs/${r.id}`} target="_blank" className="font-semibold text-foreground hover:text-primary">
                      {r.service || r.number}
                    </Link>
                    <div className="text-xs text-muted-foreground">{[r.number, r.description].filter(Boolean).join(" · ")}</div>
                    {err && <div className="mt-1 text-xs text-status-overdue">{err}</div>}
                  </td>
                  <td className="px-3 py-2">{r.client}</td>
                  <td className="px-3 py-2">
                    <input value={v.nomor} onChange={(e) => set(r, "nomor", e.target.value)} inputMode="numeric" placeholder="15" aria-label={`${tp("No. akta")} ${r.number}`} className={`${field} w-20 ${err ? "border-status-overdue" : "border-input"}`} />
                  </td>
                  <td className="px-3 py-2">
                    <input type="date" value={v.tanggal} onChange={(e) => set(r, "tanggal", e.target.value)} aria-label={`${tp("Tanggal akta")} ${r.number}`} className={`${field} ${err ? "border-status-overdue" : "border-input"} ${v.nomor && !v.tanggal ? "border-status-overdue" : ""}`} />
                  </td>
                  <td className="px-3 py-2">
                    <input value={v.jenis} onChange={(e) => set(r, "jenis", e.target.value)} tabIndex={-1} aria-label={`${tp("Jenis akta")} ${r.number}`} className={`${field} w-64 border-input`} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!rows.length && <p className="p-6 text-center text-sm text-muted-foreground">{tp("Semua pekerjaan dengan saringan ini sudah punya nomor akta.")}</p>}
      </div>
    </div>
  );
}
