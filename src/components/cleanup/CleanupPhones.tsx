"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { savePhones } from "@/app/(dashboard)/cleanup/actions";
import { usePhrase } from "@/components/i18n/LocaleProvider";

/** Isi cepat nomor HP klien dari satu tabel. Hanya baris yang diisi yang disimpan. */
export function CleanupPhones({ clients, total }: { clients: { id: string; name: string; number: string; company: string | null; jobs: number }[]; total: number }) {
  const tp = usePhrase();
  const router = useRouter();
  const [vals, setVals] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<{ ok?: string; error?: string }>({});
  const [pending, start] = useTransition();
  const filled = Object.entries(vals).filter(([, v]) => v.trim());

  function save() {
    start(async () => {
      const r = await savePhones(filled.map(([id, phone]) => ({ id, phone })));
      setMsg(r);
      if (r.ok) {
        setVals({});
        router.refresh();
      }
    });
  }

  return (
    <div className="space-y-3">
      <div className="surface sticky top-2 z-20 flex flex-wrap items-center gap-3 rounded-xl border border-border bg-background p-3">
        <form method="get" className="flex gap-2">
          <input type="hidden" name="tab" value="phones" />
          <input name="q" placeholder={tp("Cari nama klien")} className="h-10 w-56 rounded-md border border-input bg-background px-3 text-sm" />
        </form>
        <span className="text-sm text-muted-foreground">
          {filled.length} {tp("nomor siap disimpan")}
        </span>
        <button type="button" onClick={save} disabled={pending || !filled.length} className="h-10 rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-50">
          {pending ? tp("Menyimpan...") : tp("Simpan nomor HP")}
        </button>
        {msg.error && <span className="text-sm text-status-overdue">{msg.error}</span>}
        {msg.ok && <span className="text-sm text-status-on-track">{msg.ok}</span>}
      </div>
      <p className="text-xs text-muted-foreground">
        {clients.length < total ? `${tp("Menampilkan")} ${clients.length} ${tp("dari")} ${total}.` : `${total} ${tp("klien")}.`} {tp("Ketik nomor, tekan Tab ke baris berikutnya, lalu Simpan sekali di atas.")}
      </p>
      <div className="surface overflow-x-auto rounded-xl border border-border">
        <table className="w-full min-w-[640px] text-sm">
          <thead>
            <tr className="border-b border-border text-left text-xs uppercase tracking-wide text-muted-foreground">
              <th className="px-3 py-2">{tp("Klien")}</th>
              <th className="px-3 py-2">{tp("Pekerjaan")}</th>
              <th className="px-3 py-2">{tp("Nomor HP")}</th>
            </tr>
          </thead>
          <tbody>
            {clients.map((c) => (
              <tr key={c.id} className="border-b border-border last:border-0">
                <td className="px-3 py-2">
                  <Link href={`/clients/${c.id}`} target="_blank" className="font-semibold text-foreground hover:text-primary">
                    {c.name}
                  </Link>
                  <div className="text-xs text-muted-foreground">{[c.number, c.company].filter(Boolean).join(" · ")}</div>
                </td>
                <td className="px-3 py-2 text-muted-foreground">{c.jobs}</td>
                <td className="px-3 py-2">
                  <input
                    type="tel"
                    inputMode="tel"
                    value={vals[c.id] ?? ""}
                    onChange={(e) => setVals((v) => ({ ...v, [c.id]: e.target.value }))}
                    placeholder="08xx-xxxx-xxxx"
                    className="h-9 w-48 rounded-md border border-input bg-background px-3 text-sm"
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!clients.length && <p className="p-6 text-center text-sm text-muted-foreground">{tp("Semua klien sudah punya nomor HP.")}</p>}
      </div>
    </div>
  );
}
