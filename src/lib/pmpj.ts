/**
 * Prinsip Mengenali Pengguna Jasa (PMPJ) per pekerjaan.
 * Dasar: Permenkum 10/2026 (Notaris, berlaku 6 Februari 2026, mencabut Permenkumham 9/2017) dan
 * Permen ATR/KBPN 21/2022 (PPAT). Dipakai aturan yang paling ketat dari keduanya.
 *
 * Yang ditetapkan peraturan: kolom identitas (Pasal 7), bertemu langsung (Pasal 10), pengecekan
 * daftar terduga teroris/proliferasi (Pasal 24), analisis kewajaran (Pasal 23), pendalaman untuk
 * PEP/risiko tinggi (Pasal 17). Yang TIDAK ditetapkan: bobot nilai. Ambang di bawah adalah usulan
 * kantor; tingkat akhirnya diputuskan Notaris.
 */

export type RiskLevel = "RENDAH" | "SEDANG" | "TINGGI";
export const RISK_LEVELS: RiskLevel[] = ["RENDAH", "SEDANG", "TINGGI"];
export const ACTING_FOR = ["SENDIRI", "PIHAK_LAIN", "KORPORASI"] as const;

/** Empat faktor Pasal 4, masing-masing 1 (rendah) sampai 3 (tinggi). */
export const RISK_FACTORS = [
  { key: "riskProfile", label: "Profil klien", options: ["Pekerjaan & penghasilan jelas dan cocok", "Kurang jelas / diwakili kuasa", "Tidak cocok dengan nilai transaksi"] },
  { key: "riskBusiness", label: "Bidang usaha / pekerjaan", options: ["Usaha atau pekerjaan biasa", "Banyak memakai uang tunai", "Usaha rawan (valas, aset kripto, tambang, dll.)"] },
  { key: "riskCountry", label: "Negara / wilayah", options: ["Indonesia, dana dari dalam negeri", "Ada pihak atau dana dari luar negeri", "Negara berisiko tinggi"] },
  { key: "riskProduct", label: "Jenis transaksi", options: ["Nilai kecil atau tanpa aliran dana", "Jual beli / pendirian usaha biasa", "Nilai besar tunai, berlapis, atau terburu-buru"] }
] as const;

export type RiskFactorKey = (typeof RISK_FACTORS)[number]["key"];

/** Usulan tingkat risiko: jumlah 4–6 rendah, 7–9 sedang, 10–12 tinggi; PEP atau negara berisiko tinggi selalu TINGGI. */
export function suggestRisk(v: Partial<Record<RiskFactorKey, number | null>> & { isPep?: boolean }): RiskLevel | null {
  if (v.isPep || v.riskCountry === 3) return "TINGGI";
  const n = RISK_FACTORS.map((f) => v[f.key]);
  if (n.some((x) => !x)) return null;
  const sum = (n as number[]).reduce((a, b) => a + b, 0);
  return sum >= 10 ? "TINGGI" : sum >= 7 ? "SEDANG" : "RENDAH";
}

export interface PmpjClient {
  clientType: string | null;
  fullName: string;
  companyName: string | null;
  nik: string | null;
  birthPlace: string | null;
  birthDate: Date | null;
  nationality: string | null;
  address: string | null;
  occupation: string | null;
  npwp: string | null;
  representative: string | null;
  businessField: string | null;
  businessLicense: string | null;
}

/** Kolom identitas wajib (Pasal 7) yang masih kosong di data klien. */
export function missingIdentity(c: PmpjClient): string[] {
  const kosong = (v: unknown) => !v || (typeof v === "string" && !v.trim());
  const list: [string, unknown][] =
    c.clientType === "Perusahaan"
      ? [
          ["Bidang usaha", c.businessField],
          ["Nomor izin usaha / NIB", c.businessLicense],
          ["Alamat", c.address],
          ["Pihak yang berwenang bertindak", c.representative],
          ["NPWP", c.npwp]
        ]
      : [
          ["NIK / paspor", c.nik],
          ["Tempat lahir", c.birthPlace],
          ["Tanggal lahir", c.birthDate],
          ["Kewarganegaraan", c.nationality],
          ["Alamat", c.address],
          ["Pekerjaan", c.occupation]
        ];
  return list.filter(([, v]) => kosong(v)).map(([k]) => k);
}

export interface PmpjData {
  sourceOfFunds: string | null;
  sourceOfWealth: string | null;
  transactionPurpose: string | null;
  actingFor: string;
  beneficialOwner: string | null;
  isPep: boolean;
  riskProfile: number | null;
  riskBusiness: number | null;
  riskCountry: number | null;
  riskProduct: number | null;
  riskLevel: string | null;
  metAt: Date | null;
  screenedAt: Date | null;
  screeningClear: boolean | null;
  analysis: string | null;
  approvedAt: Date | null;
}

/** Yang masih harus dilengkapi sebelum PMPJ pekerjaan ini dianggap selesai. */
export function missingPmpj(p: PmpjData | null, c: PmpjClient): string[] {
  const out = missingIdentity(c);
  if (!p) return [...out, "Pemeriksaan pekerjaan ini"];
  if (!p.sourceOfFunds) out.push("Sumber dana");
  if (!p.transactionPurpose) out.push("Tujuan transaksi");
  if (p.actingFor !== "SENDIRI" && !p.beneficialOwner) out.push("Pemilik manfaat");
  if (RISK_FACTORS.some((f) => !p[f.key]) || !p.riskLevel) out.push("Penilaian risiko");
  if (!p.metAt) out.push("Tanggal bertemu langsung");
  if (!p.screenedAt || p.screeningClear === null) out.push("Pengecekan daftar terduga teroris");
  if (!p.analysis) out.push("Analisis kewajaran");
  if ((p.riskLevel === "TINGGI" || p.isPep) && !p.sourceOfWealth) out.push("Sumber kekayaan");
  if (needsNotary(p) && !p.approvedAt) out.push("Persetujuan Notaris");
  return out;
}

/** Risiko tinggi, PEP, atau ada kecocokan daftar: hanya Notaris yang boleh memutuskan lanjut. */
export const needsNotary = (p: Pick<PmpjData, "riskLevel" | "isPep" | "screeningClear">) => p.riskLevel === "TINGGI" || p.isPep || p.screeningClear === false;

export const RISK_TONE: Record<string, string> = {
  RENDAH: "bg-status-on-track/10 text-status-on-track",
  SEDANG: "bg-status-due-soon/10 text-status-due-soon",
  TINGGI: "bg-status-overdue/10 text-status-overdue"
};
