"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { importWordFile } from "@/app/(dashboard)/import/actions";
import { usePhrase } from "@/components/i18n/LocaleProvider";

interface Item {
  file: File;
  nomor: string;
  tanggal: string;
  jenis: string;
  penghadap: string;
  variant: "minuta" | "salinan";
  status?: "ok" | "error" | "skip" | "busy";
  message?: string;
}

// ---------------------------------------------------------------------------
// Baca teks .docx di browser (ZIP + deflate) tanpa pustaka tambahan.
// ---------------------------------------------------------------------------
async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  const ds = new DecompressionStream("deflate-raw");
  const stream = new Blob([data as Uint8Array<ArrayBuffer>]).stream().pipeThrough(ds);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function docxText(file: File): Promise<string> {
  const buf = new Uint8Array(await file.arrayBuffer());
  const dv = new DataView(buf.buffer);
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("bukan docx");
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const dec = new TextDecoder();
  for (let n = 0; n < count; n++) {
    const method = dv.getUint16(p + 10, true);
    const size = dv.getUint32(p + 20, true);
    const nameLen = dv.getUint16(p + 28, true);
    const extraLen = dv.getUint16(p + 30, true);
    const commentLen = dv.getUint16(p + 32, true);
    const local = dv.getUint32(p + 42, true);
    const name = dec.decode(buf.subarray(p + 46, p + 46 + nameLen));
    if (name === "word/document.xml") {
      const lNameLen = dv.getUint16(local + 26, true);
      const lExtraLen = dv.getUint16(local + 28, true);
      const start = local + 30 + lNameLen + lExtraLen;
      const raw = buf.subarray(start, start + size);
      const xml = dec.decode(method === 8 ? await inflateRaw(raw) : raw);
      return xml
        .replace(/<w:tab\/>/g, " ")
        .replace(/<\/w:p>/g, "\n")
        .replace(/<[^>]+>/g, "")
        .replace(/&amp;/g, "&")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&quot;/g, '"')
        .replace(/&apos;/g, "'");
    }
    p += 46 + nameLen + extraLen + commentLen;
  }
  throw new Error("isi tidak ditemukan");
}

const BULAN = ["januari", "februari", "maret", "april", "mei", "juni", "juli", "agustus", "september", "oktober", "november", "desember"];

/** Tebak nomor, tanggal, judul akta, penghadap, dan minuta/salinan dari teks akta format kantor. */
function guess(text: string, fileName: string): Omit<Item, "file"> {
  const lines = text
    .split("\n")
    .map((l) => l.replace(/[-–—_]{3,}/g, " ").replace(/\s+/g, " ").trim())
    .filter(Boolean);
  const nomorIdx = lines.findIndex((l) => /^nomor\s*[:.]?\s*\d+/i.test(l));
  const nomor = /nomor\s*[:.]?\s*(\d{1,5})/i.exec(nomorIdx >= 0 ? lines[nomorIdx]! : text)?.[1] ?? "";
  const judul = (nomorIdx > 0 ? lines.slice(0, nomorIdx) : lines.slice(0, 3))
    .filter((l) => !/^salinan$|^minuta$/i.test(l))
    .join(" ")
    .replace(/^akta\s+/i, (m) => m)
    .slice(0, 160);
  const jenis = judul ? judul.charAt(0) + judul.slice(1).toLowerCase().replace(/\b(pt|cv)\b\.?.*$/, (m) => m.replace(/\b[a-z]/g, (h) => h.toUpperCase()).replace(/^(Pt|Cv)/, (h) => h.toUpperCase())) : "";
  let tanggal = "";
  const angka = /\((\d{2})-(\d{2})-(\d{4})\)/.exec(text);
  if (angka) tanggal = `${angka[3]}-${angka[2]}-${angka[1]}`;
  else {
    const m = new RegExp(`tanggal\\s+(\\d{1,2})\\s+(${BULAN.join("|")}|nopember|pebruari)\\s+(\\d{4})`, "i").exec(text);
    if (m) {
      const b = m[2]!.toLowerCase().replace("nopember", "november").replace("pebruari", "februari");
      tanggal = `${m[3]}-${String(BULAN.indexOf(b) + 1).padStart(2, "0")}-${m[1]!.padStart(2, "0")}`;
    }
  }
  const after = text.slice(Math.max(0, text.search(/hadir menghadap/i)));
  const penghadap = /(?:Tuan|Nyonya|Nona)\s+([A-Z][A-Z.'\s]{2,60}?)(?=,|\s{2}|\n|$)/.exec(after)?.[1]?.trim() ?? "";
  const variant = /diberikan sebagai salinan/i.test(text) || /salinan/i.test(fileName) || /^salinan$/i.test(lines[0] ?? "") ? "salinan" : "minuta";
  return { nomor, tanggal, jenis, penghadap, variant };
}

export function WordDeedImport() {
  const tp = usePhrase();
  const router = useRouter();
  const [items, setItems] = useState<Item[]>([]);
  const [busy, setBusy] = useState(false);
  const [batchId, setBatchId] = useState<string | null>(null);

  async function pick(files: FileList | null) {
    if (!files) return;
    const list: Item[] = [];
    for (const f of Array.from(files)) {
      if (!f.name.toLowerCase().endsWith(".docx")) {
        list.push({ file: f, nomor: "", tanggal: "", jenis: "", penghadap: "", variant: "minuta", status: "error", message: tp("Bukan file .docx (file .doc lama: buka di Word, Simpan Sebagai .docx).") });
        continue;
      }
      try {
        list.push({ file: f, ...guess(await docxText(f), f.name) });
      } catch {
        list.push({ file: f, nomor: "", tanggal: "", jenis: "", penghadap: "", variant: "minuta", status: "error", message: tp("File tidak terbaca.") });
      }
    }
    setItems((x) => [...x, ...list]);
  }

  const set = (i: number, k: keyof Item, v: string) => setItems((x) => x.map((it, j) => (j === i ? { ...it, [k]: v, status: undefined, message: undefined } : it)));

  async function saveAll() {
    setBusy(true);
    let b = batchId;
    for (let i = 0; i < items.length; i++) {
      const it = items[i]!;
      if (it.status === "ok" || it.status === "skip" || (it.status === "error" && !it.nomor)) continue;
      setItems((x) => x.map((y, j) => (j === i ? { ...y, status: "busy", message: tp("Mengunggah...") } : y)));
      const fd = new FormData();
      fd.append("file", it.file);
      fd.append("nomor", it.nomor);
      fd.append("tanggal", it.tanggal);
      fd.append("jenis", it.jenis);
      fd.append("penghadap", it.penghadap);
      fd.append("variant", it.variant);
      if (b) fd.append("batchId", b);
      const r = await importWordFile(fd).catch(() => ({ status: "error" as const, message: tp("Gagal mengunggah. Coba lagi."), batchId: undefined }));
      if (r.batchId) b = r.batchId;
      setItems((x) => x.map((y, j) => (j === i ? { ...y, status: r.status, message: r.message } : y)));
    }
    setBatchId(b);
    setBusy(false);
    router.refresh();
  }

  const field = "h-9 w-full rounded border border-input bg-background px-2 text-sm";
  const ready = items.filter((i) => i.status !== "ok" && i.status !== "skip").length;
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">
        {tp("Pilih banyak file Word akta sekaligus (.docx). Nexora membaca nomor, tanggal, judul akta, dan nama penghadap pertama dari isi akta; periksa dan perbaiki bila perlu, lalu Simpan semua. File disimpan di Document Vault dan dikaitkan ke akta bernomor sama (akta dibuat bila belum ada di Lemari Arsip).")}
      </p>
      <label className="flex cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-border p-6 text-center hover:bg-muted/50">
        <span className="text-sm font-semibold text-foreground">{tp("Pilih file Word akta")}</span>
        <span className="text-xs text-muted-foreground">{tp("Bisa pilih puluhan file sekaligus (Ctrl+A di folder).")}</span>
        <input type="file" multiple accept=".docx" className="hidden" onChange={(e) => void pick(e.target.files).then(() => (e.target.value = ""))} />
      </label>
      {items.length > 0 && (
        <>
          <div className="surface sticky top-2 z-20 flex flex-wrap items-center gap-2 rounded-xl border border-border bg-background p-3">
            <span className="text-sm font-semibold text-foreground">
              {items.length} {tp("file")} · {ready} {tp("belum tersimpan")}
            </span>
            <button type="button" onClick={saveAll} disabled={busy || !ready} className="h-10 rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-60">
              {busy ? tp("Menyimpan...") : tp("Simpan semua")}
            </button>
            <button type="button" onClick={() => setItems((x) => x.filter((i) => i.status !== "ok" && i.status !== "skip"))} disabled={busy} className="h-10 rounded-md px-3 text-sm text-muted-foreground hover:bg-muted">
              {tp("Bersihkan yang sudah tersimpan")}
            </button>
          </div>
          <div className="surface overflow-x-auto rounded-xl border border-border">
            <table className="w-full min-w-[1100px] text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs uppercase tracking-wide text-muted-foreground">
                  <th className="px-2 py-2">{tp("File")}</th>
                  <th className="px-2 py-2">{tp("No.")}</th>
                  <th className="px-2 py-2">{tp("Tanggal")}</th>
                  <th className="px-2 py-2">{tp("Jenis akta")}</th>
                  <th className="px-2 py-2">{tp("Penghadap / klien")}</th>
                  <th className="px-2 py-2">{tp("Lembar")}</th>
                  <th className="px-2 py-2">{tp("Hasil")}</th>
                </tr>
              </thead>
              <tbody>
                {items.map((it, i) => (
                  <tr key={i} className="border-b border-border align-top last:border-0">
                    <td className="max-w-[200px] break-words px-2 py-1 text-xs text-foreground">{it.file.name}</td>
                    <td className="px-1 py-1">
                      <input value={it.nomor} onChange={(e) => set(i, "nomor", e.target.value)} className={`${field} w-16`} />
                    </td>
                    <td className="px-1 py-1">
                      <input type="date" value={it.tanggal} onChange={(e) => set(i, "tanggal", e.target.value)} className={field} />
                    </td>
                    <td className="px-1 py-1">
                      <input value={it.jenis} onChange={(e) => set(i, "jenis", e.target.value)} className={`${field} min-w-[260px]`} />
                    </td>
                    <td className="px-1 py-1">
                      <input value={it.penghadap} onChange={(e) => set(i, "penghadap", e.target.value)} className={`${field} min-w-[180px]`} />
                    </td>
                    <td className="px-1 py-1">
                      <select value={it.variant} onChange={(e) => set(i, "variant", e.target.value)} className={field}>
                        <option value="minuta">{tp("Minuta")}</option>
                        <option value="salinan">{tp("Salinan")}</option>
                      </select>
                    </td>
                    <td className={`px-2 py-1 text-xs ${it.status === "error" ? "text-status-overdue" : it.status === "ok" ? "text-status-on-track" : "text-muted-foreground"}`}>{it.message ?? ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
