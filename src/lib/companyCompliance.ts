import type { Company } from "@prisma/client";

export interface CompanyDuty {
  text: string;
  args: (string | number)[];
  tone: "overdue" | "soon" | "ok" | "unknown";
}

/** Kewajiban laporan tahunan lewat SABH mulai ditegakkan untuk tahun buku 2025 (blokir akses sejak 2 Januari 2027). */
const FIRST_YEAR = 2025;

/**
 * Kewajiban berkala badan usaha klien:
 *  - PT: laporan tahunan disampaikan Notaris lewat SABH (Permenkum 24/2026 Pasal 16), tahun buku lalu paling lambat 30 Juni + 30 hari akta;
 *  - semua badan usaha: data pemilik manfaat diperbarui tiap tahun (Perpres 13/2018 Pasal 21).
 * Yang belum pernah dicatat ditandai "belum dicatat", bukan terlambat, karena kantor belum tentu tahu statusnya.
 */
export function companyDuties(c: Pick<Company, "jenis" | "annualReportYear" | "beneficialOwnerReportedAt">, today: Date): CompanyDuty[] {
  const out: CompanyDuty[] = [];
  if (c.jenis === "PT") {
    const y = today.getUTCFullYear();
    const last = c.annualReportYear;
    const due = today.getUTCMonth() >= 6 ? y - 1 : y - 2; // sudah lewat 30 Juni -> tahun buku lalu sudah jatuh tempo
    if (last == null) out.push({ text: "Laporan tahunan belum dicatat", args: [], tone: "unknown" });
    else if (due >= FIRST_YEAR && last < due) out.push({ text: "Laporan tahunan {0} belum disampaikan", args: [last + 1 < FIRST_YEAR ? FIRST_YEAR : last + 1], tone: "overdue" });
    else if (last < y - 1 && y - 1 >= FIRST_YEAR) out.push({ text: "Laporan tahunan {0} paling lambat 30 Juni {1}", args: [y - 1, y], tone: "soon" });
    else out.push({ text: "Laporan tahunan {0} sudah disampaikan", args: [last], tone: "ok" });
  }
  const bo = c.beneficialOwnerReportedAt;
  if (!bo) out.push({ text: "Pemilik manfaat belum dicatat", args: [], tone: "unknown" });
  else {
    const next = new Date(Date.UTC(bo.getUTCFullYear() + 1, bo.getUTCMonth(), bo.getUTCDate()));
    const days = Math.floor((next.getTime() - today.getTime()) / 86400000);
    if (days < 0) out.push({ text: "Pemilik manfaat perlu diperbarui (lewat 1 tahun)", args: [], tone: "overdue" });
    else if (days <= 30) out.push({ text: "Pemilik manfaat perlu diperbarui dalam {0} hari", args: [days], tone: "soon" });
    else out.push({ text: "Pemilik manfaat sudah diperbarui", args: [], tone: "ok" });
  }
  return out;
}

export const DUTY_TONE: Record<CompanyDuty["tone"], string> = {
  overdue: "bg-status-overdue/10 text-status-overdue",
  soon: "bg-status-due-soon/10 text-status-due-soon",
  ok: "bg-status-on-track/10 text-status-on-track",
  unknown: "bg-muted text-muted-foreground"
};
