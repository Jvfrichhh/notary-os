"use client";

import { useEffect, useState } from "react";
import { useFormState, useFormStatus } from "react-dom";
import { Plus, X } from "lucide-react";
import { saveCompany, type CompanyFormState } from "@/app/(dashboard)/companies/actions";
import { usePopup } from "@/components/popup/DialogShell";
import { toast } from "@/components/popup/toast";
import { usePhrase } from "@/components/i18n/LocaleProvider";

export interface CompanyFormValues {
  id?: string;
  jenis: string;
  nama: string;
  kedudukan: string;
  alamat: string;
  npwp: string;
  nib: string;
  aktaPendirian: string;
  aktaPerubahan: string;
  modalDasar: string;
  modalDisetor: string;
  nilaiNominal: string;
  pemegangSaham: { nama: string; jumlah: string }[];
  pengurus: { jabatan: string; nama: string }[];
  notes: string;
  clientId: string;
  annualReportYear: string;
  beneficialOwnerReportedAt: string;
}

const TYPES = ["PT", "CV", "Firma", "Yayasan", "Koperasi", "Perkumpulan"];
const JABATAN = ["Direktur Utama", "Direktur", "Komisaris Utama", "Komisaris", "Persero Pengurus", "Pembina", "Pengurus", "Pengawas", "Ketua", "Sekretaris", "Bendahara"];

function Save({ isNew }: { isNew: boolean }) {
  const tp = usePhrase();
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className="rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-60">
      {pending ? tp("Menyimpan...") : isNew ? tp("Simpan Data Perseroan") : tp("Simpan perubahan")}
    </button>
  );
}

const fmt = (s: string) => {
  const n = Number(String(s).replace(/[^\d]/g, ""));
  return n ? n.toLocaleString("id-ID") : "";
};

export function CompanyForm({ initial, clients, linkJobId }: { initial: CompanyFormValues; clients: { id: string; name: string }[]; linkJobId?: string }) {
  const tp = usePhrase();
  const [state, action] = useFormState(saveCompany.bind(null, initial.id ?? null), {} as CompanyFormState);
  const popup = usePopup();
  useEffect(() => {
    if (!state.ok || !popup) return;
    toast(tp(state.ok));
    popup.close();
  }, [state, popup, tp]);
  const [holders, setHolders] = useState(initial.pemegangSaham.length ? initial.pemegangSaham : [{ nama: "", jumlah: "" }]);
  const [officers, setOfficers] = useState(initial.pengurus.length ? initial.pengurus : [{ jabatan: "Direktur", nama: "" }]);
  const [nominal, setNominal] = useState(initial.nilaiNominal);
  const total = holders.reduce((n, h) => n + (Number(String(h.jumlah).replace(/[^\d]/g, "")) || 0), 0);
  const nom = Number(String(nominal).replace(/[^\d]/g, "")) || 0;
  const field = "mt-1 w-full rounded-md border border-input bg-background px-3 py-2 text-sm";
  const lbl = "block text-xs font-medium text-muted-foreground";

  return (
    <form action={action} className="space-y-6">
      <input type="hidden" name="pemegangSaham" value={JSON.stringify(holders)} />
      <input type="hidden" name="pengurus" value={JSON.stringify(officers)} />
      {linkJobId && <input type="hidden" name="linkJobId" value={linkJobId} />}
      <div className="grid gap-4 sm:grid-cols-[140px_1fr]">
        <label className={lbl}>
          {tp("Jenis")}
          <select name="jenis" defaultValue={initial.jenis} className={field}>
            {TYPES.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
        </label>
        <label className={lbl}>
          {tp("Nama (tanpa PT/CV)")} *
          <input name="nama" required defaultValue={initial.nama} className={field} />
        </label>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className={lbl}>
          {tp("Tempat kedudukan")}
          <input name="kedudukan" defaultValue={initial.kedudukan} placeholder="Kota Bogor" className={field} />
        </label>
        <label className={lbl}>
          {tp("Klien terkait (opsional)")}
          <select name="clientId" defaultValue={initial.clientId} className={field}>
            <option value="">—</option>
            {clients.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <label className={`${lbl} sm:col-span-2`}>
          {tp("Alamat")}
          <input name="alamat" defaultValue={initial.alamat} className={field} />
        </label>
        <label className={lbl}>
          NPWP
          <input name="npwp" defaultValue={initial.npwp} className={field} />
        </label>
        <label className={lbl}>
          NIB
          <input name="nib" defaultValue={initial.nib} className={field} />
        </label>
      </div>
      <label className={lbl}>
        {tp("Akta pendirian & pengesahannya (rumusan untuk akta)")}
        <textarea name="aktaPendirian" rows={3} defaultValue={initial.aktaPendirian} placeholder="Akta Pendirian Nomor 5 tanggal 3 Maret 2020 dibuat di hadapan ..., Notaris di ..., yang telah mendapat pengesahan Menteri Hukum dan Hak Asasi Manusia Nomor AHU-... tanggal ..." className={field} />
      </label>
      <label className={lbl}>
        {tp("Perubahan anggaran dasar terakhir")}
        <textarea name="aktaPerubahan" rows={2} defaultValue={initial.aktaPerubahan} className={field} />
      </label>
      <div className="grid gap-4 sm:grid-cols-3">
        <label className={lbl}>
          {tp("Modal dasar (Rp)")}
          <input name="modalDasar" inputMode="numeric" defaultValue={fmt(initial.modalDasar)} className={field} />
        </label>
        <label className={lbl}>
          {tp("Modal disetor (Rp)")}
          <input name="modalDisetor" inputMode="numeric" defaultValue={fmt(initial.modalDisetor)} className={field} />
        </label>
        <label className={lbl}>
          {tp("Nilai nominal per saham (Rp)")}
          <input name="nilaiNominal" inputMode="numeric" value={nominal} onChange={(e) => setNominal(e.target.value)} className={field} />
        </label>
      </div>

      <div>
        <div className="mb-2 flex items-baseline justify-between">
          <h3 className="text-sm font-bold text-foreground">{tp("Pemegang saham")}</h3>
          <span className="text-xs text-muted-foreground">
            {tp("Total")} {total.toLocaleString("id-ID")} {tp("saham")}
            {nom ? ` = Rp ${(total * nom).toLocaleString("id-ID")}` : ""}
          </span>
        </div>
        <div className="space-y-2">
          {holders.map((h, i) => (
            <div key={i} className="flex gap-2">
              <input value={h.nama} onChange={(e) => setHolders((l) => l.map((x, j) => (j === i ? { ...x, nama: e.target.value } : x)))} placeholder={tp("Nama pemegang saham")} className={`${field} mt-0 flex-1`} />
              <input value={h.jumlah} inputMode="numeric" onChange={(e) => setHolders((l) => l.map((x, j) => (j === i ? { ...x, jumlah: e.target.value } : x)))} placeholder={tp("Jumlah saham")} className={`${field} mt-0 w-36`} />
              <span className="w-14 self-center text-right text-xs text-muted-foreground">{total ? `${(((Number(String(h.jumlah).replace(/[^\d]/g, "")) || 0) / total) * 100).toFixed(1)}%` : ""}</span>
              <button type="button" onClick={() => setHolders((l) => l.filter((_, j) => j !== i))} className="rounded p-2 text-muted-foreground hover:bg-muted" aria-label={tp("Hapus baris")}>
                <X className="h-4 w-4" />
              </button>
            </div>
          ))}
        </div>
        <button type="button" onClick={() => setHolders((l) => [...l, { nama: "", jumlah: "" }])} className="mt-2 flex items-center gap-1 text-sm font-medium text-primary">
          <Plus className="h-4 w-4" /> {tp("Tambah pemegang saham")}
        </button>
      </div>

      <div>
        <h3 className="mb-2 text-sm font-bold text-foreground">{tp("Pengurus")}</h3>
        <div className="space-y-2">
          {officers.map((o, i) => (
            <div key={i} className="flex gap-2">
              <select value={o.jabatan} onChange={(e) => setOfficers((l) => l.map((x, j) => (j === i ? { ...x, jabatan: e.target.value } : x)))} className={`${field} mt-0 w-44`}>
                {[...new Set([o.jabatan, ...JABATAN])].filter(Boolean).map((j) => (
                  <option key={j}>{j}</option>
                ))}
              </select>
              <input value={o.nama} onChange={(e) => setOfficers((l) => l.map((x, j) => (j === i ? { ...x, nama: e.target.value } : x)))} placeholder={tp("Nama")} className={`${field} mt-0 flex-1`} />
              <button type="button" onClick={() => setOfficers((l) => l.filter((_, j) => j !== i))} className="rounded p-2 text-muted-foreground hover:bg-muted" aria-label={tp("Hapus baris")}>
                <X className="h-4 w-4" />
              </button>
            </div>
          ))}
        </div>
        <button type="button" onClick={() => setOfficers((l) => [...l, { jabatan: "Direktur", nama: "" }])} className="mt-2 flex items-center gap-1 text-sm font-medium text-primary">
          <Plus className="h-4 w-4" /> {tp("Tambah pengurus")}
        </button>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <label className={lbl}>
          {tp("Laporan tahunan terakhir: tahun buku (khusus PT)")}
          <input name="annualReportYear" inputMode="numeric" defaultValue={initial.annualReportYear} placeholder="2025" className={field} />
        </label>
        <label className={lbl}>
          {tp("Pemilik manfaat terakhir diperbarui di AHU")}
          <input type="date" name="beneficialOwnerReportedAt" defaultValue={initial.beneficialOwnerReportedAt} className={field} />
        </label>
      </div>

      <label className={lbl}>
        {tp("Catatan")}
        <textarea name="notes" rows={2} defaultValue={initial.notes} className={field} />
      </label>
      <div className="flex items-center gap-3">
        <Save isNew={!initial.id} />
        {state.error && <span className="text-sm text-status-overdue">{state.error}</span>}
        {state.ok && <span className="text-sm text-status-on-track">{state.ok}</span>}
      </div>
    </form>
  );
}
