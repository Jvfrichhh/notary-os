"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { importRows } from "@/app/(dashboard)/import/actions";
import { usePhrase } from "@/components/i18n/LocaleProvider";

export interface Col {
  key: string;
  label: string;
  width: number;
  placeholder?: string;
  required?: boolean;
}

type Res = { status: "ok" | "error" | "skip"; message: string } | undefined;

const blank = (cols: Col[]) => Object.fromEntries(cols.map((c) => [c.key, ""])) as Record<string, string>;

/**
 * Tabel isian cepat ala spreadsheet: ketik langsung, atau tempel (Ctrl+V) dari Excel/Word (kolom
 * dipisah Tab). "Periksa" menandai tiap baris tanpa menyimpan; "Simpan" menyimpan baris yang benar,
 * baris yang bermasalah tetap di tabel untuk diperbaiki.
 */
export function ImportGrid({ kind, cols, hint }: { kind: string; cols: Col[]; hint: string }) {
  const tp = usePhrase();
  const router = useRouter();
  const [rows, setRows] = useState<Record<string, string>[]>(() => Array.from({ length: 15 }, () => blank(cols)));
  const [res, setRes] = useState<Res[]>([]);
  const [msg, setMsg] = useState<{ ok?: string; error?: string }>({});
  const [pending, start] = useTransition();

  const filledIdx = useMemo(() => rows.map((r, i) => (Object.values(r).some((v) => v.trim()) ? i : -1)).filter((i) => i >= 0), [rows]);

  const setCell = (i: number, k: string, v: string) => {
    setRows((rs) => rs.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
    setRes((x) => x.map((r, j) => (j === i ? undefined : r)));
  };

  // Tempel dari Excel/Word: isi mulai dari sel ini ke kanan & ke bawah, tambah baris bila perlu.
  function onPaste(e: React.ClipboardEvent<HTMLInputElement>, i: number, c: number) {
    const text = e.clipboardData.getData("text/plain");
    if (!text.includes("\t") && !text.includes("\n")) return;
    e.preventDefault();
    const lines = text.replace(/\r/g, "").replace(/\n$/, "").split("\n");
    setRows((rs) => {
      const out = rs.map((r) => ({ ...r }));
      lines.forEach((line, li) => {
        const target = i + li;
        while (out.length <= target) out.push(blank(cols));
        line.split("\t").forEach((cell, ci) => {
          const col = cols[c + ci];
          if (col) out[target]![col.key] = cell.trim();
        });
      });
      return out;
    });
    setRes([]);
  }

  function run(simpan: boolean) {
    const idx = filledIdx;
    if (!idx.length) return setMsg({ error: tp("Tabel masih kosong.") });
    start(async () => {
      // Tabel panjang dikirim per 300 baris; bila terputus di tengah, sisanya tetap di tabel.
      const results: NonNullable<Res>[] = [];
      let gagal = "";
      for (let k = 0; k < idx.length && !gagal; k += 300) {
        const r = await importRows(kind, idx.slice(k, k + 300).map((i) => rows[i]!), simpan).catch(() => null);
        if (!r) gagal = tp("Koneksi terputus. Baris yang belum tersimpan masih di tabel; klik Simpan lagi.");
        else if (r.error) gagal = r.error;
        else results.push(...(r.results ?? []));
      }
      if (gagal && !results.length) return setMsg({ error: gagal });
      const full: Res[] = [];
      idx.forEach((rowIdx, k) => (full[rowIdx] = results[k]));
      const ok = results.filter((x) => x.status === "ok").length;
      const bad = results.filter((x) => x.status === "error").length;
      const skip = results.filter((x) => x.status === "skip").length;
      if (simpan) {
        // Baris tersimpan/dilewati dihapus dari tabel; yang bermasalah tetap untuk diperbaiki.
        const keep = rows.map((row, i) => ({ row, r: full[i] })).filter(({ row, r }) => !Object.values(row).some((v) => v.trim()) || r?.status === "error" || !r);
        const kept = keep.filter(({ row }) => Object.values(row).some((v) => v.trim()));
        const padded = [...kept, ...Array.from({ length: Math.max(0, 15 - kept.length) }, () => ({ row: blank(cols), r: undefined as Res }))];
        setRows(padded.map((x) => x.row));
        setRes(padded.map((x) => x.r));
        setMsg({ ok: `${ok} ${tp("tersimpan")}${skip ? `, ${skip} ${tp("sudah ada (dilewati)")}` : ""}${bad ? `, ${bad} ${tp("perlu diperbaiki")}` : ""}.`, error: gagal || undefined });
        router.refresh();
      } else {
        setRes(full);
        setMsg(gagal ? { error: gagal } : bad ? { error: `${bad} ${tp("baris perlu diperbaiki")}; ${ok} ${tp("siap disimpan")}${skip ? `, ${skip} ${tp("sudah ada")}` : ""}.` } : { ok: `${ok} ${tp("baris siap disimpan")}${skip ? `, ${skip} ${tp("sudah ada (akan dilewati)")}` : ""}.` });
      }
    });
  }

  const cell = "h-9 w-full rounded border border-transparent bg-transparent px-2 text-sm focus:border-primary focus:bg-background focus:outline-none";
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">{tp(hint)}</p>
      <div className="surface sticky top-2 z-20 flex flex-wrap items-center gap-2 rounded-xl border border-border bg-background p-3">
        <span className="text-sm font-semibold text-foreground">
          {filledIdx.length} {tp("baris terisi")}
        </span>
        <button type="button" onClick={() => run(false)} disabled={pending} className="h-10 rounded-md border border-border px-4 text-sm font-medium hover:bg-muted disabled:opacity-60">
          {pending ? tp("Memproses...") : tp("Periksa")}
        </button>
        <button type="button" onClick={() => run(true)} disabled={pending} className="h-10 rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-60">
          {tp("Simpan")}
        </button>
        <button type="button" onClick={() => setRows((rs) => [...rs, ...Array.from({ length: 15 }, () => blank(cols))])} className="h-10 rounded-md px-3 text-sm font-medium text-primary hover:bg-primary/10">
          {tp("+ 15 baris")}
        </button>
        {msg.error && <span className="w-full text-sm text-status-overdue">{msg.error}</span>}
        {msg.ok && <span className="w-full text-sm text-status-on-track">{msg.ok}</span>}
      </div>
      <div className="surface overflow-x-auto rounded-xl border border-border">
        <table className="text-sm" style={{ minWidth: cols.reduce((n, c) => n + c.width, 40 + 260) }}>
          <thead>
            <tr className="border-b border-border text-left text-xs uppercase tracking-wide text-muted-foreground">
              <th className="w-10 px-2 py-2">#</th>
              {cols.map((c) => (
                <th key={c.key} className="px-2 py-2" style={{ width: c.width }}>
                  {tp(c.label)}
                  {c.required && <span className="text-status-overdue"> *</span>}
                </th>
              ))}
              <th className="px-2 py-2" style={{ width: 260 }}>
                {tp("Hasil")}
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => {
              const x = res[i];
              return (
                <tr key={i} className={`border-b border-border last:border-0 ${x?.status === "error" ? "bg-status-overdue/5" : x?.status === "ok" ? "bg-status-on-track/5" : ""}`}>
                  <td className="px-2 text-xs text-muted-foreground">{i + 1}</td>
                  {cols.map((c, ci) => (
                    <td key={c.key} className="px-1 py-0.5">
                      <input value={r[c.key] ?? ""} onChange={(e) => setCell(i, c.key, e.target.value)} onPaste={(e) => onPaste(e, i, ci)} placeholder={i === 0 ? c.placeholder : undefined} aria-label={`${tp(c.label)} ${i + 1}`} className={cell} />
                    </td>
                  ))}
                  <td className={`px-2 text-xs ${x?.status === "error" ? "text-status-overdue" : x?.status === "skip" ? "text-muted-foreground" : "text-status-on-track"}`}>{x?.message ?? ""}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
