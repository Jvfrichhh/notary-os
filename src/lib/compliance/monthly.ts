import { prisma } from "@/lib/prisma";
import { NOTARIS } from "@/lib/deeds/common";
import { buildSimpleDocx, type DocBlock } from "@/lib/office/simpleDocx";
import { formatDate, getJakartaToday } from "@/lib/format";

/**
 * Laporan bulanan wajib Notaris:
 *  - "mpd"    : salinan daftar akta (repertorium), daftar legalisasi, daftar
 *               waarmerking, dan daftar akta wasiat bulan lalu ke Majelis
 *               Pengawas Daerah -- paling lambat tanggal 15 bulan berikutnya
 *               (laporan NIHIL tetap dikirim bila tidak ada akta);
 *  - "wasiat" : daftar akta wasiat ke Daftar Pusat Wasiat (Ditjen AHU) --
 *               paling lambat tanggal 5 bulan berikutnya.
 * Status "sudah dikirim" dicatat di audit log (action monthly_report_sent,
 * entityType MonthlyReport, entityId "<kind>:<YYYY-MM>") -- tanpa tabel baru.
 */

export type ReportKind = "mpd" | "wasiat" | "ppat";
export const REPORT_KINDS: ReportKind[] = ["mpd", "wasiat", "ppat"];
export const REPORT_DUE_DAY: Record<ReportKind, number> = { mpd: 15, wasiat: 5, ppat: 10 };
export const REPORT_LABEL: Record<ReportKind, string> = {
  mpd: "Laporan bulanan ke Majelis Pengawas Daerah",
  wasiat: "Laporan akta wasiat ke Daftar Pusat Wasiat",
  ppat: "Laporan bulanan PPAT (Kantor Pertanahan, Kanwil BPN, KPP, Bapenda)"
};

const BULAN = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];

export function monthLabel(ym: string): string {
  const [y, m] = ym.split("-").map(Number);
  return `${BULAN[m - 1]} ${y}`;
}

export function isYm(v: string | undefined | null): v is string {
  return !!v && /^\d{4}-(0[1-9]|1[0-2])$/.test(v);
}

/** Bulan (YYYY-MM) sebelum bulan berjalan menurut waktu Jakarta. */
export function previousYm(today = getJakartaToday()): string {
  const d = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 1, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

/** Rentang [awal, akhir) bulan, sebagai tanggal UTC-midnight (konvensi kolom tanggal-saja). */
export function monthRange(ym: string): { start: Date; end: Date } {
  const [y, m] = ym.split("-").map(Number);
  return { start: new Date(Date.UTC(y, m - 1, 1)), end: new Date(Date.UTC(y, m, 1)) };
}

/** Tenggat laporan untuk bulan `ym` (tanggal 5 / 15 bulan berikutnya). */
export function reportDueDate(kind: ReportKind, ym: string): Date {
  const { end } = monthRange(ym);
  return new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), REPORT_DUE_DAY[kind]));
}

/** Catatan yang diarsipkan tetap bagian dari buku resmi, jadi tetap dilaporkan (hanya Tempat Sampah yang tidak). */
export async function gatherMonth(ym: string) {
  const { start, end } = monthRange(ym);
  const range = { gte: start, lt: end };
  const [akta, legalisasi, waarmerking, wasiat, ppat, protes, legalisir] = await Promise.all([
    prisma.repertorium.findMany({
      where: { deedDate: range, recordStatus: { not: "TRASHED" } },
      orderBy: [{ year: "asc" }, { sequenceNumber: "asc" }],
      select: { sequenceNumber: true, deedDate: true, deedType: true, appearerName: true, deed: { select: { deedNumber: true, deedDraft: { select: { templateKey: true, data: true } } } } }
    }),
    prisma.legalisasi.findMany({
      where: { date: range, recordStatus: { not: "TRASHED" } },
      orderBy: { date: "asc" },
      select: { number: true, date: true, serviceType: true, client: { select: { fullName: true } } }
    }),
    prisma.waarmerking.findMany({
      where: { date: range, recordStatus: { not: "TRASHED" } },
      orderBy: { date: "asc" },
      select: { number: true, date: true, serviceType: true, client: { select: { fullName: true } } }
    }),
    prisma.wasiat.findMany({
      where: { date: range, recordStatus: { not: "TRASHED" } },
      orderBy: { date: "asc" },
      select: { id: true, deedNumber: true, date: true, wasiatType: true, status: true, client: { select: { fullName: true, nik: true, birthPlace: true, birthDate: true, address: true, city: true } } }
    }),
    prisma.ppatDeed.findMany({
      where: { deedDate: range, recordStatus: { not: "TRASHED" } },
      orderBy: [{ year: "asc" }, { sequence: "asc" }],
      select: {
        deedNumber: true,
        deedDate: true,
        deedType: true,
        partyFrom: true,
        partyTo: true,
        rightType: true,
        location: true,
        landArea: true,
        buildingArea: true,
        transactionValue: true,
        njopValue: true,
        nop: true,
        sspDate: true,
        sspAmount: true,
        sspdDate: true,
        sspdAmount: true
      }
    }),
    prisma.protes.findMany({
      where: { date: range, recordStatus: { not: "TRASHED" } },
      orderBy: { date: "asc" },
      select: { number: true, date: true, instrumentType: true, requesterName: true, againstName: true, reason: true }
    }),
    prisma.copyCertification.findMany({
      where: { date: range, recordStatus: { not: "TRASHED" } },
      orderBy: { date: "asc" },
      select: { number: true, date: true, documentTitle: true, requesterName: true, copies: true }
    })
  ]);
  // Nomor repertorium untuk setiap akta wasiat (diminta saat lapor ke Daftar Pusat Wasiat).
  const nomorUrut = new Map(akta.map((a) => [a.deed.deedNumber, a.sequenceNumber]));
  // PPJB yang dibuat Notaris ikut dilaporkan ke Bapenda (Perda Kota Bogor 11/2023 Pasal 16).
  const ppjb = akta
    .filter((a) => /pengikatan (untuk )?jual[ -]?beli|\bPPJB\b/i.test(a.deedType) || /ppjb/i.test(a.deed.deedDraft?.templateKey ?? ""))
    .map((a) => {
      const harga = Number(String((a.deed.deedDraft?.data as Record<string, unknown> | null)?.harga ?? "").replace(/\D/g, "")) || null;
      return { deedNumber: a.deed.deedNumber, deedDate: a.deedDate, deedType: a.deedType, parties: a.appearerName, value: harga };
    });
  return { akta, legalisasi, waarmerking, wasiat, ppat, protes, legalisir, ppjb, nomorUrut };
}

export type MonthData = Awaited<ReturnType<typeof gatherMonth>>;

/** Status kirim laporan (dari audit log). */
export async function reportSentInfo(kind: ReportKind, ym: string) {
  const log = await prisma.auditLog.findFirst({
    where: { action: "monthly_report_sent", entityType: "MonthlyReport", entityId: `${kind}:${ym}` },
    orderBy: { timestamp: "desc" },
    select: { timestamp: true, user: { select: { name: true } }, newValue: true }
  });
  return log ? { at: log.timestamp, by: log.user?.name ?? null, note: (log.newValue as { note?: string } | null)?.note ?? null } : null;
}

const nihil = (rows: string[][], cols: number) => (rows.length ? rows : [["-", "NIHIL", ...Array(cols - 2).fill("")]]);

/** "21 Oktober 2026" untuk tanggal surat. */
export function tanggalPanjang(d: Date): string {
  return `${d.getUTCDate()} ${BULAN[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

export function signature(role = "Notaris"): DocBlock[] {
  return [
    { t: "p", text: `${NOTARIS.kota.replace(/^Kota |^Kabupaten /, "")}, ${tanggalPanjang(getJakartaToday())}`, align: "right", spaceAfter: 0 },
    { t: "p", text: `${role},`, align: "right", spaceAfter: 1200 },
    { t: "p", text: NOTARIS.namaSingkat, bold: true, align: "right" }
  ];
}

export function buildMpdReport(ym: string, d: MonthData): Buffer {
  const bulan = monthLabel(ym);
  const kosong = d.akta.length + d.legalisasi.length + d.waarmerking.length + d.wasiat.length + d.protes.length + d.legalisir.length === 0;
  const blocks: DocBlock[] = [
    { t: "p", text: "Kepada Yth.", spaceAfter: 0 },
    { t: "p", text: `**Majelis Pengawas Daerah Notaris ${NOTARIS.kota}**`, spaceAfter: 0 },
    { t: "p", text: "di Tempat", spaceAfter: 240 },
    { t: "p", text: `Perihal: Laporan Bulanan Notaris Bulan ${bulan}${kosong ? " (NIHIL)" : ""}`, bold: true, spaceAfter: 240 },
    { t: "p", text: "Dengan hormat,", spaceAfter: 120 },
    {
      t: "p",
      align: "both",
      text: `Yang bertanda tangan di bawah ini, ${NOTARIS.namaLengkap}, ${NOTARIS.kedudukan}, dengan ini menyampaikan salinan daftar akta dan daftar lain yang dibuat pada bulan ${bulan}, yaitu:`
    },
    { t: "p", text: `1. Daftar Akta (Repertorium): ${d.akta.length ? `${d.akta.length} akta` : "NIHIL"};`, spaceAfter: 0 },
    { t: "p", text: `2. Daftar Surat di Bawah Tangan yang Disahkan (Legalisasi): ${d.legalisasi.length || "NIHIL"};`, spaceAfter: 0 },
    { t: "p", text: `3. Daftar Surat di Bawah Tangan yang Dibukukan (Waarmerking): ${d.waarmerking.length || "NIHIL"};`, spaceAfter: 0 },
    { t: "p", text: `4. Daftar Akta Wasiat: ${d.wasiat.length || "NIHIL"};`, spaceAfter: 0 },
    { t: "p", text: `5. Daftar Protes: ${d.protes.length || "NIHIL"};`, spaceAfter: 0 },
    { t: "p", text: `6. Daftar Pengesahan Fotokopi Sesuai Asli: ${d.legalisir.length || "NIHIL"}.`, spaceAfter: 240 },
    { t: "p", text: "Demikian laporan ini kami sampaikan. Atas perhatiannya kami ucapkan terima kasih.", spaceAfter: 360 },
    ...signature(),
    { t: "pageBreak" },
    { t: "p", text: `LAMPIRAN I — DAFTAR AKTA (REPERTORIUM) BULAN ${bulan.toUpperCase()}`, bold: true, align: "center" },
    {
      t: "table",
      header: ["No. Urut", "No. Bulanan (No. Akta)", "Tanggal", "Sifat Akta", "Nama Penghadap / yang Diwakili"],
      widths: [1, 1.3, 1.4, 3, 4],
      rows: nihil(
        d.akta.map((r) => [String(r.sequenceNumber), r.deed.deedNumber.split("/")[0], formatDate(r.deedDate), r.deedType, r.appearerName]),
        5
      )
    },
    { t: "p", text: `LAMPIRAN II — DAFTAR LEGALISASI BULAN ${bulan.toUpperCase()}`, bold: true, align: "center" },
    {
      t: "table",
      header: ["No.", "Nomor", "Tanggal", "Jenis Surat", "Nama Pihak"],
      widths: [0.6, 1.8, 1.4, 3, 3.5],
      rows: nihil(
        d.legalisasi.map((r, i) => [String(i + 1), r.number, formatDate(r.date), r.serviceType ?? "-", r.client.fullName]),
        5
      )
    },
    { t: "p", text: `LAMPIRAN III — DAFTAR WAARMERKING BULAN ${bulan.toUpperCase()}`, bold: true, align: "center" },
    {
      t: "table",
      header: ["No.", "Nomor", "Tanggal", "Jenis Surat", "Nama Pihak"],
      widths: [0.6, 1.8, 1.4, 3, 3.5],
      rows: nihil(
        d.waarmerking.map((r, i) => [String(i + 1), r.number, formatDate(r.date), r.serviceType ?? "-", r.client.fullName]),
        5
      )
    },
    { t: "p", text: `LAMPIRAN IV — DAFTAR AKTA WASIAT BULAN ${bulan.toUpperCase()}`, bold: true, align: "center" },
    {
      t: "table",
      header: ["No.", "No. Akta", "Tanggal", "Jenis Wasiat", "Nama Pewasiat"],
      widths: [0.6, 1.8, 1.4, 3, 3.5],
      rows: nihil(
        d.wasiat.map((r, i) => [String(i + 1), r.deedNumber ?? "-", formatDate(r.date), r.wasiatType ?? "-", r.client.fullName]),
        5
      )
    },
    { t: "p", text: `LAMPIRAN V — DAFTAR PROTES BULAN ${bulan.toUpperCase()}`, bold: true, align: "center" },
    {
      t: "table",
      header: ["No.", "Nomor", "Tanggal", "Surat Berharga / Alasan", "Pemohon / Yang Diprotes"],
      widths: [0.6, 1.8, 1.4, 3, 3.5],
      rows: nihil(
        d.protes.map((r, i) => [String(i + 1), r.number, formatDate(r.date), `${r.instrumentType} — ${r.reason}`, `${r.requesterName} / ${r.againstName}`]),
        5
      )
    },
    { t: "p", text: `LAMPIRAN VI — DAFTAR PENGESAHAN FOTOKOPI SESUAI ASLI BULAN ${bulan.toUpperCase()}`, bold: true, align: "center" },
    {
      t: "table",
      header: ["No.", "Nomor", "Tanggal", "Dokumen", "Pemohon"],
      widths: [0.6, 1.8, 1.4, 3.5, 3],
      rows: nihil(
        d.legalisir.map((r, i) => [String(i + 1), r.number, formatDate(r.date), `${r.documentTitle}${r.copies > 1 ? ` (${r.copies} rangkap)` : ""}`, r.requesterName]),
        5
      )
    },
    { t: "p", text: "Salinan daftar ini sesuai dengan aslinya.", spaceAfter: 240 },
    ...signature()
  ];
  return buildSimpleDocx(blocks, { title: `Laporan Bulanan MPD ${bulan}` });
}

export function buildWasiatReport(ym: string, d: MonthData): Buffer {
  const bulan = monthLabel(ym);
  const blocks: DocBlock[] = [
    { t: "p", text: "Kepada Yth.", spaceAfter: 0 },
    { t: "p", text: "**Direktur Jenderal Administrasi Hukum Umum**", spaceAfter: 0 },
    { t: "p", text: "u.p. Daftar Pusat Wasiat", spaceAfter: 0 },
    { t: "p", text: "Kementerian Hukum Republik Indonesia", spaceAfter: 240 },
    { t: "p", text: `Perihal: Laporan Daftar Akta Wasiat Bulan ${bulan}${d.wasiat.length ? "" : " (NIHIL)"}`, bold: true, spaceAfter: 240 },
    {
      t: "p",
      align: "both",
      text: `Yang bertanda tangan di bawah ini, ${NOTARIS.namaLengkap}, ${NOTARIS.kedudukan}, melaporkan daftar akta yang berkenaan dengan wasiat yang dibuat pada bulan ${bulan} sebagai berikut:`
    },
    {
      t: "table",
      header: ["No.", "No. Akta / Repertorium", "Tanggal", "Jenis Wasiat", "Nama Pewasiat & NIK", "Tempat, Tanggal Lahir", "Alamat"],
      widths: [0.5, 1.5, 1.2, 1.5, 2.2, 1.8, 2.3],
      rows: nihil(
        d.wasiat.map((r, i) => [
          String(i + 1),
          `${r.deedNumber ?? "-"}${r.deedNumber && d.nomorUrut.has(r.deedNumber) ? `\nRep. ${d.nomorUrut.get(r.deedNumber)}` : ""}`,
          formatDate(r.date),
          r.wasiatType ?? "-",
          `${r.client.fullName}${r.client.nik ? `\nNIK ${r.client.nik}` : ""}`,
          [r.client.birthPlace, r.client.birthDate ? formatDate(r.client.birthDate) : null].filter(Boolean).join(", ") || "-",
          [r.client.address, r.client.city].filter(Boolean).join(", ") || "-"
        ]),
        7
      )
    },
    { t: "p", text: "Catatan: laporan disampaikan juga melalui layanan AHU Online sesuai ketentuan yang berlaku.", size: 9, spaceAfter: 360 },
    ...signature()
  ];
  return buildSimpleDocx(blocks, { title: `Laporan Wasiat ${bulan}` });
}

const rpOrDash = (v: { toString(): string } | null) => (v == null ? "-" : `Rp ${Number(v.toString()).toLocaleString("id-ID")}`);

/** Laporan bulanan PPAT: daftar akta bulan itu (NIHIL bila kosong) + tembusan. */
export function buildPpatReport(ym: string, d: MonthData): Buffer {
  const bulan = monthLabel(ym);
  const blocks: DocBlock[] = [
    { t: "p", text: "Kepada Yth.", spaceAfter: 0 },
    { t: "p", text: `**Kepala Kantor Pertanahan ${NOTARIS.kota}**`, spaceAfter: 0 },
    { t: "p", text: "di Tempat", spaceAfter: 240 },
    { t: "p", text: `Perihal: Laporan Bulanan Akta PPAT Bulan ${bulan}${d.ppat.length ? "" : " (NIHIL)"}`, bold: true, spaceAfter: 240 },
    {
      t: "p",
      align: "both",
      text: `Yang bertanda tangan di bawah ini, ${NOTARIS.namaLengkap}, Pejabat Pembuat Akta Tanah dengan daerah kerja ${NOTARIS.kota}, dengan ini menyampaikan laporan akta yang dibuat pada bulan ${bulan} sebanyak ${d.ppat.length ? `${d.ppat.length} akta` : "NIHIL"}, dengan rincian terlampir.`
    },
    { t: "p", text: "Tembusan:", spaceAfter: 0 },
    { t: "p", text: "1. Kepala Kantor Wilayah Badan Pertanahan Nasional Provinsi;", spaceAfter: 0 },
    { t: "p", text: "2. Kepala Kantor Pelayanan Pajak Pratama setempat;", spaceAfter: 0 },
    { t: "p", text: "3. Wali Kota Bogor u.p. Kepala Badan Pendapatan Daerah (beserta daftar PPJB pada Lampiran II).", spaceAfter: 360 },
    ...signature("Pejabat Pembuat Akta Tanah"),
    { t: "pageBreak" },
    { t: "p", text: `LAMPIRAN I — DAFTAR AKTA PPAT BULAN ${bulan.toUpperCase()}`, bold: true, align: "center" },
    {
      t: "table",
      header: ["No. & Tgl Akta", "Perbuatan Hukum", "Pihak yang Mengalihkan / Memberikan", "Pihak yang Menerima", "Hak, Letak & Luas", "Nilai Transaksi / NJOP", "SSP PPh / SSPD BPHTB"],
      widths: [1.4, 1.5, 1.8, 1.8, 2.2, 1.6, 1.8],
      rows: d.ppat.length
        ? d.ppat.map((r) => [
            `${r.deedNumber}\n${formatDate(r.deedDate)}`,
            r.deedType,
            r.partyFrom,
            r.partyTo,
            [r.rightType, r.location, r.landArea ? `LT ${r.landArea}` : "", r.buildingArea ? `LB ${r.buildingArea}` : "", r.nop ? `NOP ${r.nop}` : ""]
              .filter(Boolean)
              .join("\n"),
            `${rpOrDash(r.transactionValue)}\nNJOP ${rpOrDash(r.njopValue)}`,
            `${r.sspDate ? `${formatDate(r.sspDate)} ${rpOrDash(r.sspAmount)}` : "-"}\n${r.sspdDate ? `${formatDate(r.sspdDate)} ${rpOrDash(r.sspdAmount)}` : "-"}`
          ])
        : [["-", "NIHIL", "", "", "", "", ""]]
    },
    { t: "p", text: `LAMPIRAN II — DAFTAR PERJANJIAN PENGIKATAN JUAL BELI (PPJB) BULAN ${bulan.toUpperCase()}`, bold: true, align: "center" },
    {
      t: "table",
      header: ["No.", "No. & Tgl Akta", "Judul Akta", "Para Pihak", "Harga"],
      widths: [0.5, 1.5, 3, 4, 1.8],
      rows: nihil(
        d.ppjb.map((r, i) => [String(i + 1), `${r.deedNumber}\n${formatDate(r.deedDate)}`, r.deedType, r.parties, r.value ? `Rp ${r.value.toLocaleString("id-ID")}` : "-"]),
        5
      )
    },
    ...signature("Pejabat Pembuat Akta Tanah")
  ];
  return buildSimpleDocx(blocks, { title: `Laporan Bulanan PPAT ${bulan}`, landscape: true });
}

/** Semua laporan yang sudah ditandai terkirim, sebagai "jenis:YYYY-MM" (satu query). */
export async function sentReportKeys(): Promise<Set<string>> {
  const rows = await prisma.auditLog.findMany({ where: { action: "monthly_report_sent", entityType: "MonthlyReport" }, select: { entityId: true } });
  return new Set(rows.map((r) => r.entityId).filter((x): x is string => !!x));
}

/**
 * Laporan yang belum ditandai terkirim, 1-3 bulan ke belakang. Bulan yang lebih lama hanya
 * diingatkan bila jenis laporan itu pernah ditandai (kantor memang sudah memakai pencatatan ini).
 */
export async function unsentReports(today = getJakartaToday()): Promise<{ kind: ReportKind; ym: string; due: Date }[]> {
  const sent = await sentReportKeys();
  const out: { kind: ReportKind; ym: string; due: Date }[] = [];
  for (const kind of REPORT_KINDS) {
    const pernah = [...sent].some((k) => k.startsWith(`${kind}:`));
    for (let i = 1; i <= (pernah ? 3 : 1); i++) {
      const d = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - i, 1));
      const ym = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
      if (!sent.has(`${kind}:${ym}`)) out.push({ kind, ym, due: reportDueDate(kind, ym) });
    }
  }
  return out;
}
