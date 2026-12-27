"use client";

import { useState } from "react";
import { PopupForm } from "@/components/popup/PopupForm";
import { PopupSubmit } from "@/components/popup/PopupSubmit";
import { usePhrase } from "@/components/i18n/LocaleProvider";
import { savePmpj } from "@/app/(dashboard)/jobs/pmpj-actions";
import { RISK_FACTORS, suggestRisk, type RiskFactorKey } from "@/lib/pmpj";

export interface PmpjInitial {
  sourceOfFunds: string;
  sourceOfWealth: string;
  transactionPurpose: string;
  transactionValue: string;
  actingFor: string;
  beneficialOwner: string;
  beneficialOwnerId: string;
  isPep: boolean;
  factors: Record<RiskFactorKey, number | null>;
  riskLevel: string;
  metAt: string;
  metPlace: string;
  screenedAt: string;
  screeningClear: "" | "ya" | "tidak";
  analysis: string;
}

const cls = "w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30";
const LEVEL: Record<string, string> = { RENDAH: "Rendah", SEDANG: "Sedang", TINGGI: "Tinggi" };

/** Isian PMPJ satu pekerjaan: transaksi, bertemu langsung, pengecekan daftar, risiko, analisis. */
export function PmpjForm({ jobId, clientId, initial, isNotary, today }: { jobId: string; clientId: string; initial: PmpjInitial; isNotary: boolean; today: string }) {
  const tp = usePhrase();
  const [acting, setActing] = useState(initial.actingFor);
  const [pep, setPep] = useState(initial.isPep);
  const [factors, setFactors] = useState(initial.factors);
  const [chosen, setChosen] = useState(initial.riskLevel);
  const [clear, setClear] = useState(initial.screeningClear);
  const suggested = suggestRisk({ ...factors, isPep: pep });
  // PEP atau negara berisiko tinggi selalu TINGGI; selain itu ikut usulan sampai dipilih sendiri.
  const forced = pep || factors.riskCountry === 3;
  const level = forced ? "TINGGI" : chosen || suggested || "";
  const high = level === "TINGGI";
  const L = ({ t, children, wide }: { t: string; children: React.ReactNode; wide?: boolean }) => (
    <label className={wide ? "sm:col-span-2" : ""}>
      <span className="mb-1 block text-xs text-muted-foreground">{tp(t)}</span>
      {children}
    </label>
  );
  return (
    <PopupForm action={savePmpj.bind(null, jobId, clientId)} className="space-y-6">
      <fieldset className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <legend className="mb-2 text-sm font-semibold text-foreground">{tp("Transaksi")}</legend>
        {L({ t: "Sumber dana", children: <input name="sourceOfFunds" list="pmpj-dana" defaultValue={initial.sourceOfFunds} maxLength={200} autoComplete="off" className={cls} /> })}
        <datalist id="pmpj-dana">
          {["Penghasilan / Gaji", "Hasil Usaha", "Tabungan", "Warisan", "Hibah", "Pinjaman / Kredit Bank", "Penjualan Aset", "Tidak ada aliran dana"].map((o) => (
            <option key={o} value={o} />
          ))}
        </datalist>
        {L({ t: "Nilai transaksi (Rp)", children: <input name="transactionValue" inputMode="numeric" defaultValue={initial.transactionValue} className={cls} /> })}
        {L({ t: "Tujuan transaksi", wide: true, children: <input name="transactionPurpose" defaultValue={initial.transactionPurpose} maxLength={300} className={cls} /> })}
        {L({
          t: "Bertindak untuk",
          children: (
            <select name="actingFor" value={acting} onChange={(e) => setActing(e.target.value)} className={cls}>
              <option value="SENDIRI">{tp("Diri sendiri")}</option>
              <option value="PIHAK_LAIN">{tp("Pihak lain (kuasa / wakil)")}</option>
              <option value="KORPORASI">{tp("Badan usaha")}</option>
            </select>
          )
        })}
        {acting !== "SENDIRI" && (
          <>
            {L({ t: "Nama pemilik manfaat", children: <input name="beneficialOwner" defaultValue={initial.beneficialOwner} maxLength={300} className={cls} /> })}
            {L({ t: "NIK / paspor pemilik manfaat", children: <input name="beneficialOwnerId" defaultValue={initial.beneficialOwnerId} maxLength={60} className={cls} /> })}
          </>
        )}
        <label className="flex items-start gap-2 text-sm text-foreground sm:col-span-2">
          <input type="checkbox" name="isPep" checked={pep} onChange={(e) => setPep(e.target.checked)} className="mt-1" />
          <span>{tp("Pejabat publik (masih atau pernah menjabat), keluarganya, atau orang dekatnya (PEP)")}</span>
        </label>
      </fieldset>

      <fieldset className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <legend className="mb-2 text-sm font-semibold text-foreground">{tp("Pemeriksaan")}</legend>
        {L({ t: "Tanggal bertemu langsung", children: <input type="date" name="metAt" max={today} defaultValue={initial.metAt} className={cls} /> })}
        {L({ t: "Tempat bertemu", children: <input name="metPlace" defaultValue={initial.metPlace} maxLength={200} className={cls} /> })}
        {L({ t: "Tanggal cek daftar terduga teroris & proliferasi", children: <input type="date" name="screenedAt" max={today} defaultValue={initial.screenedAt} className={cls} /> })}
        {L({
          t: "Hasil pengecekan",
          children: (
            <select name="screeningClear" value={clear} onChange={(e) => setClear(e.target.value as typeof clear)} className={cls}>
              <option value="">{tp("— Belum dicek —")}</option>
              <option value="ya">{tp("Tidak ada nama yang cocok")}</option>
              <option value="tidak">{tp("Ada nama yang cocok")}</option>
            </select>
          )
        })}
        <p className="text-xs text-muted-foreground sm:col-span-2">
          {tp("Cocokkan nama, NIK, dan tanggal lahir klien serta pemilik manfaat dengan daftar DTTOT dan daftar proliferasi yang diterbitkan PPATK / Polri.")}
        </p>
        {clear === "tidak" && (
          <p role="alert" className="rounded-md bg-status-overdue/10 px-3 py-2 text-sm text-foreground sm:col-span-2">
            {tp("Hentikan dulu dan bicarakan hanya dengan Notaris. Jangan memberi tahu klien atau pihak lain soal hasil ini.")}
          </p>
        )}
      </fieldset>

      <fieldset className="space-y-3">
        <legend className="mb-2 text-sm font-semibold text-foreground">{tp("Penilaian risiko")}</legend>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {RISK_FACTORS.map((f) => (
            <label key={f.key}>
              <span className="mb-1 block text-xs text-muted-foreground">{tp(f.label)}</span>
              <select name={f.key} value={factors[f.key] ?? ""} onChange={(e) => { setFactors((v) => ({ ...v, [f.key]: Number(e.target.value) || null })); setChosen(""); }} className={cls}>
                <option value="">{tp("— Pilih —")}</option>
                {f.options.map((o, i) => (
                  <option key={o} value={i + 1}>
                    {i + 1} · {tp(o)}
                  </option>
                ))}
              </select>
            </label>
          ))}
          {L({
            t: "Tingkat risiko",
            children: (
              <select name="riskLevel" value={level} onChange={(e) => setChosen(e.target.value)} className={cls}>
                <option value="">{tp("— Isi keempat faktor dulu —")}</option>
                {["RENDAH", "SEDANG", "TINGGI"].map((o) => (
                  <option key={o} value={o} disabled={forced && o !== "TINGGI"}>
                    {tp(LEVEL[o]!)}
                  </option>
                ))}
              </select>
            )
          })}
          {high && L({ t: "Sumber kekayaan (wajib untuk risiko tinggi / PEP)", children: <input name="sourceOfWealth" defaultValue={initial.sourceOfWealth} maxLength={300} className={cls} /> })}
        </div>
        {suggested && <p className="text-xs text-muted-foreground">{tp("Usulan dari isian di atas: {0}. Tingkat akhir diputuskan Notaris.", [tp(LEVEL[suggested]!)])}</p>}
        <label className="block">
          <span className="mb-1 block text-xs text-muted-foreground">{tp("Analisis kewajaran: apakah nilai, sumber dana, dan tujuannya masuk akal untuk klien ini?")}</span>
          <textarea name="analysis" rows={3} maxLength={2000} defaultValue={initial.analysis} className={cls} />
        </label>
      </fieldset>

      {(high || clear === "tidak") && (
        <label className="flex items-start gap-2 text-sm text-foreground">
          <input type="checkbox" name="approve" disabled={!isNotary} className="mt-1" />
          <span>{isNotary ? tp("Saya (Notaris) sudah memeriksa dan menyetujui pekerjaan ini dilanjutkan") : tp("Perlu persetujuan Notaris; Notaris akan diberi tahu setelah disimpan.")}</span>
        </label>
      )}
      <PopupSubmit>{tp("Simpan PMPJ")}</PopupSubmit>
    </PopupForm>
  );
}
