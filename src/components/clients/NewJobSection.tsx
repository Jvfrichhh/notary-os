"use client";

import { useState } from "react";
import { PT_CHANGE_OPTIONS } from "@/lib/serviceOptions";
import { usePhrase } from "@/components/i18n/LocaleProvider";

export type ServiceOption = {
  id: string;
  name: string;
  category: string | null;
  /** Honorarium standar dari Daftar Tarif (mengisi awal biaya jasa). */
  feeDefault?: number | null;
  /** Tenggat standar (hari) untuk jenis layanan ini. */
  deadlineDays?: number | null;
};

/** yyyy-mm-dd lokal untuk hari ini + n hari (Sabtu/Minggu digeser ke Senin). */
function dateInputPlus(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + Math.max(0, Math.round(days)));
  const dow = d.getDay();
  if (dow === 6) d.setDate(d.getDate() + 2);
  else if (dow === 0) d.setDate(d.getDate() + 1);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const formatRupiah = (n: number) => new Intl.NumberFormat("id-ID").format(n);
export type StaffOption = { id: string; name: string };

const fieldClass =
  "w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30";

/**
 * Bagian "Layanan yang diminta" di form Tambah Klien: bila dicentang, job
 * langsung dibuat bersama kliennya (checklist dokumen terisi dari template).
 */
export function NewJobSection({
  services,
  staff,
  defaultPicId,
  error,
  fixed = false,
  withBilling = false
}: {
  services: ServiceOption[];
  staff: StaffOption[];
  defaultPicId?: string;
  error?: string;
  /** Dipakai di halaman klien: selalu membuat job, tanpa kotak centang. */
  fixed?: boolean;
  /** Tampilkan isian biaya jasa & DP (pemegang izin keuangan). */
  withBilling?: boolean;
}) {
  const tp = usePhrase();
  const [enabled, setEnabled] = useState(true);
  const [serviceId, setServiceId] = useState("");
  const [deadline, setDeadline] = useState("");
  const [fee, setFee] = useState("");

  // Pilih layanan -> target selesai & biaya jasa terisi dari tenggat standar
  // dan Daftar Tarif (tetap bisa diubah).
  const chooseService = (id: string) => {
    setServiceId(id);
    const s = services.find((x) => x.id === id);
    if (!s) return;
    if (s.deadlineDays != null) setDeadline(dateInputPlus(s.deadlineDays));
    setFee(s.feeDefault ? formatRupiah(s.feeDefault) : "");
  };
  const selected = services.find((s) => s.id === serviceId);
  const isPtChange = selected?.name === "Akta Perubahan PT";

  // Kelompokkan per kategori supaya daftar 16 layanan mudah dicari.
  const groups = services.reduce<Record<string, ServiceOption[]>>((acc, s) => {
    const k = s.category ?? "Lainnya";
    (acc[k] ??= []).push(s);
    return acc;
  }, {});

  return (
    <fieldset className={fixed ? "space-y-4" : "space-y-4 rounded-lg border border-border p-4"}>
      {fixed ? (
        <input type="hidden" name="withJob" value="on" />
      ) : (
        <label className="flex items-center gap-2 text-sm font-semibold text-foreground">
          <input type="checkbox" name="withJob" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
          {tp("Langsung buat pekerjaan untuk klien ini")}
        </label>
      )}
      {!enabled && <p className="text-xs text-muted-foreground">{tp("Klien disimpan tanpa pekerjaan. Pekerjaan bisa dibuat kapan saja dari halaman klien.")}</p>}

      {enabled && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label htmlFor="serviceTypeId" className="mb-1 block text-sm font-medium text-foreground">
              {tp("Layanan yang diminta")} <span className="text-status-overdue">*</span>
            </label>
            <select
              id="serviceTypeId"
              name="serviceTypeId"
              value={serviceId}
              onChange={(e) => chooseService(e.target.value)}
              className={fieldClass}
            >
              <option value="">{tp("— Pilih jenis akta / layanan —")}</option>
              {Object.entries(groups).map(([cat, list]) => (
                <optgroup key={cat} label={cat}>
                  {list.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
            {error && <p className="mt-1 text-xs text-status-overdue">{error}</p>}
            <p className="mt-1 text-xs text-muted-foreground">{tp("Checklist dokumen dan tugas otomatis dibuat sesuai layanan.")}</p>
          </div>

          {isPtChange && (
            <div className="sm:col-span-2">
              <p className="mb-1 text-sm font-medium text-foreground">{tp("Jenis perubahan")}</p>
              <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
                {PT_CHANGE_OPTIONS.map((o) => (
                  <label key={o} className="flex items-center gap-2 text-sm text-foreground">
                    <input type="checkbox" name="ptChanges" value={o} /> {o}
                  </label>
                ))}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:col-span-2 sm:grid-cols-3">
          <div>
            <label htmlFor="jobDeadline" className="mb-1 block text-sm font-medium text-foreground">
              {tp("Target selesai")}
            </label>
            <input id="jobDeadline" name="jobDeadline" type="date" value={deadline} onChange={(e) => setDeadline(e.target.value)} className={fieldClass} />
            {selected?.deadlineDays != null && (
              <p className="mt-1 text-xs text-muted-foreground">
                {tp("Standar")} {selected.deadlineDays} {tp("hari; boleh diubah.")}
              </p>
            )}
          </div>
          <div>
            <label htmlFor="jobPriority" className="mb-1 block text-sm font-medium text-foreground">
              {tp("Prioritas")}
            </label>
            <select id="jobPriority" name="jobPriority" defaultValue="NORMAL" className={fieldClass}>
              <option value="LOW">{tp("Rendah")}</option>
              <option value="NORMAL">{tp("Normal")}</option>
              <option value="HIGH">{tp("Tinggi")}</option>
              <option value="URGENT">{tp("Mendesak")}</option>
            </select>
          </div>
          <div>
            <label htmlFor="jobPicId" className="mb-1 block text-sm font-medium text-foreground">
              {tp("Staf (PIC)")}
            </label>
            <select id="jobPicId" name="jobPicId" defaultValue={defaultPicId ?? ""} className={fieldClass}>
              <option value="">{tp("— Pilih staf —")}</option>
              {staff.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
            </select>
          </div>
          </div>
          {withBilling && (
            <div className="grid grid-cols-1 gap-4 sm:col-span-2 sm:grid-cols-3">
              <div>
                <label htmlFor="jobFee" className="mb-1 block text-sm font-medium text-foreground">
                  {tp("Biaya jasa (Rp)")}
                </label>
                <input id="jobFee" name="jobFee" inputMode="numeric" placeholder={tp("opsional")} value={fee} onChange={(e) => setFee(e.target.value)} className={fieldClass} />
                {selected?.feeDefault ? <p className="mt-1 text-xs text-muted-foreground">{tp("Dari Daftar Tarif.")}</p> : null}
              </div>
              <div>
                <label htmlFor="jobDp" className="mb-1 block text-sm font-medium text-foreground">
                  {tp("DP diterima (Rp)")}
                </label>
                <input id="jobDp" name="jobDp" inputMode="numeric" placeholder="0" className={fieldClass} />
              </div>
              <div>
                <label htmlFor="jobDpMethod" className="mb-1 block text-sm font-medium text-foreground">
                  {tp("Cara bayar DP")}
                </label>
                <select id="jobDpMethod" name="jobDpMethod" defaultValue="Transfer bank" className={fieldClass}>
                  {["Tunai", "Transfer bank", "QRIS", "Cek / Giro", "Lainnya"].map((m) => (
                    <option key={m}>{m}</option>
                  ))}
                </select>
              </div>
              <p className="-mt-2 text-xs text-muted-foreground sm:col-span-3">
                {tp("Bila biaya diisi, tagihan bernomor langsung dibuat; DP yang diterima otomatis dibuatkan kuitansi.")}
              </p>
            </div>
          )}
          <p className="-mt-2 text-xs text-muted-foreground sm:col-span-2">
            {tp("Staf (PIC) yang dipilih langsung mendapat notifikasi dan pekerjaan langsung berstatus Sedang Diproses.")}
          </p>
          <div className="sm:col-span-2">
            <label htmlFor="jobDescription" className="mb-1 block text-sm font-medium text-foreground">
              {tp("Keterangan pekerjaan")}
            </label>
            <input
              id="jobDescription"
              name="jobDescription"
              placeholder={tp("mis. PPJB rumah di Jl. Pajajaran No. 10")}
              className={fieldClass}
            />
          </div>
        </div>
      )}
    </fieldset>
  );
}
