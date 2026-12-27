import { prisma } from "@/lib/prisma";
import { formatDate, getJakartaToday } from "@/lib/format";
import { monthLabel, REPORT_LABEL, reportDueDate, REPORT_KINDS, sentReportKeys } from "@/lib/compliance/monthly";
import { pmpjPeople } from "@/lib/jobParties";
import { addWorkingDays, isSkmht, loadHolidays } from "@/lib/ppat";

/**
 * Kesiapan pemeriksaan protokol (MPD setahun sekali, UUJN Pasal 70 huruf b; PPAT oleh Kantor Pertanahan).
 * Hanya menilai yang tercatat di Nexora; buku fisik, paraf MPD, dan cap tetap diperiksa sendiri.
 */
export interface ReadinessItem {
  key: string;
  title: string;
  hint: string;
  total: number;
  rows: { label: string; href?: string }[];
}

const MAX = 12;
const notTrashed = { not: "TRASHED" as const };

/** Nomor yang tidak ada di antara 1 dan nomor terbesar. */
export function gaps(numbers: number[]): number[] {
  const have = new Set(numbers);
  const max = numbers.reduce((a, b) => Math.max(a, b), 0);
  const out: number[] = [];
  for (let i = 1; i <= Math.min(max, 20000); i++) if (!have.has(i)) out.push(i);
  return out;
}

/** [3,4,5,9] -> "3–5, 9" */
function ranges(list: number[]): string {
  const out: string[] = [];
  for (let i = 0; i < list.length; i++) {
    const from = list[i]!;
    while (list[i + 1] === list[i]! + 1) i++;
    out.push(from === list[i] ? String(from) : `${from}–${list[i]}`);
  }
  return out.join(", ");
}

export async function readiness(year: number): Promise<{ notaris: ReadinessItem[]; ppat: ReadinessItem[] }> {
  const today = getJakartaToday();
  const range = { gte: new Date(Date.UTC(year, 0, 1)), lt: new Date(Date.UTC(year + 1, 0, 1)) };
  const [deeds, reps, ppat, bundles, corrections, originals, holidays] = await Promise.all([
    prisma.deed.findMany({
      where: { deedDate: range, recordStatus: notTrashed },
      orderBy: { deedDate: "asc" },
      select: {
        id: true,
        deedNumber: true,
        deedDate: true,
        deedType: true,
        jobId: true,
        repertorium: { select: { recordStatus: true } },
        minuta: { where: { recordStatus: notTrashed }, select: { id: true, signedDocumentId: true } },
        salinan: { where: { recordStatus: notTrashed }, select: { id: true, recipient: true } },
        grosse: { where: { recordStatus: notTrashed }, select: { id: true, recipient: true } },
        job: { select: { id: true, jobNumber: true, clientRole: true, pmpjChecks: true, client: true, parties: { select: { role: true, client: true } } } }
      }
    }),
    prisma.repertorium.findMany({ where: { year, recordStatus: notTrashed }, orderBy: { sequenceNumber: "asc" }, select: { id: true, sequenceNumber: true, deedDate: true } }),
    prisma.ppatDeed.findMany({
      where: { year, recordStatus: notTrashed },
      orderBy: { sequence: "asc" },
      select: { id: true, sequence: true, deedNumber: true, deedType: true, deedDate: true, submittedToBpnAt: true, job: { select: { id: true, jobNumber: true, clientRole: true, pmpjChecks: true, client: true, parties: { select: { role: true, client: true } } } } }
    }),
    prisma.auditLog.findMany({ where: { action: "minuta_bundled", entityType: "MinutaBundle", entityId: { startsWith: `${year}-` } }, select: { entityId: true } }),
    prisma.deedCorrection.findMany({ where: { deliveredAt: null, baDate: range }, select: { id: true, baNumber: true, deed: { select: { id: true, deedNumber: true } } } }),
    prisma.originalDocument.findMany({ where: { returnedAt: null }, select: { id: true, description: true, jobId: true } }),
    loadHolidays(range.gte)
  ]);

  // Dokumen asli hanya menyimpan jobId, jadi pekerjaannya diambil terpisah.
  const doneJobs = new Map(
    (await prisma.job.findMany({ where: { id: { in: originals.map((o) => o.jobId) }, status: { in: ["COMPLETED", "CANCELLED"] }, recordStatus: "ACTIVE" }, select: { id: true, jobNumber: true } })).map((j) => [j.id, j.jobNumber])
  );

  const item = (key: string, title: string, hint: string, rows: ReadinessItem["rows"]): ReadinessItem => ({ key, title, hint, total: rows.length, rows: rows.slice(0, MAX) });
  const deedRow = (d: { id: string; deedNumber: string; deedType: string }) => ({ label: `${d.deedNumber} · ${d.deedType}`, href: `/archive/deed/${d.id}` });

  // Nomor akta per bulan: bolong, dan tanggal yang tidak berurutan.
  const perMonth = new Map<string, { n: number; date: Date; id: string; deedNumber: string; deedType: string }[]>();
  for (const d of deeds) {
    const ym = d.deedDate.toISOString().slice(0, 7);
    perMonth.set(ym, [...(perMonth.get(ym) ?? []), { ...d, n: Number(d.deedNumber.split("/")[0]) || 0, date: d.deedDate }]);
  }
  const bolong: ReadinessItem["rows"] = [];
  const takUrut: ReadinessItem["rows"] = [];
  for (const [ym, list] of perMonth) {
    const g = gaps(list.map((x) => x.n));
    if (g.length) bolong.push({ label: `${monthLabel(ym)}: ${ranges(g)}` });
    const sorted = [...list].sort((a, b) => a.n - b.n);
    for (let i = 1; i < sorted.length; i++) if (sorted[i]!.date < sorted[i - 1]!.date) takUrut.push({ label: `${sorted[i]!.deedNumber} (${formatDate(sorted[i]!.date)}) < ${sorted[i - 1]!.deedNumber} (${formatDate(sorted[i - 1]!.date)})`, href: `/archive/deed/${sorted[i]!.id}` });
  }
  const repGap = gaps(reps.map((r) => r.sequenceNumber));

  // Bulan yang sudah lewat: jilid & laporan.
  const bulanLewat = Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, "0")}`).filter((ym) => ym < today.toISOString().slice(0, 7));
  const belumJilid = bulanLewat.filter((ym) => perMonth.has(ym) && !bundles.some((b) => b.entityId === ym)).map((ym) => ({ label: `${monthLabel(ym)}: ${perMonth.get(ym)!.length} akta, ${Math.ceil(perMonth.get(ym)!.length / 50)} jilid`, href: `/notary-record?tab=bundel&year=${year}` }));
  const lapor = { mpd: [] as ReadinessItem["rows"], wasiat: [] as ReadinessItem["rows"], ppat: [] as ReadinessItem["rows"] };
  const sent = await sentReportKeys();
  for (const kind of REPORT_KINDS)
    for (const ym of bulanLewat) if (reportDueDate(kind, ym) < today && !sent.has(`${kind}:${ym}`)) lapor[kind].push({ label: monthLabel(ym), href: `/compliance?month=${ym}` });

  type JobForPmpj = Parameters<typeof pmpjPeople>[0] & { id: string; jobNumber: string };
  const pmpjRows = (list: { job: JobForPmpj | null }[]) => {
    const seen = new Set<string>();
    const out: ReadinessItem["rows"] = [];
    for (const { job } of list) {
      if (!job || seen.has(job.id)) continue;
      seen.add(job.id);
      const belum = pmpjPeople(job).filter((p) => p.missing.length);
      if (belum.length) out.push({ label: `${job.jobNumber} · ${belum.map((p) => p.client.fullName).join(", ")}`, href: `/jobs/${job.id}#pmpj` });
    }
    return out;
  };

  return {
    notaris: [
      item("nomor", "Nomor akta bolong", "Nomor yang tidak ada di Nexora. Bisa juga karena aktanya belum diinput.", bolong),
      item("urut", "Tanggal tidak berurutan dengan nomor", "Akta bernomor lebih besar tidak boleh bertanggal lebih lama.", takUrut),
      item("repertorium", "Akta belum masuk repertorium", "Setiap akta dicatat di repertorium pada hari yang sama.", deeds.filter((d) => !d.repertorium || d.repertorium.recordStatus === "TRASHED").map(deedRow)),
      item("urutRep", "Nomor urut repertorium bolong", "Repertorium diisi tanpa sela.", repGap.length ? [{ label: ranges(repGap), href: `/notary-record?year=${year}` }] : []),
      item("minuta", "Minuta belum tercatat", "Akta tanpa catatan minuta di Lemari Arsip.", deeds.filter((d) => !d.minuta.length).map(deedRow)),
      item("scan", "Scan minuta bertanda tangan belum ada", "Memudahkan uji petik; tidak diwajibkan undang-undang.", deeds.filter((d) => d.minuta.length && !d.minuta.some((m) => m.signedDocumentId)).map(deedRow)),
      item("jilid", "Bulan yang belum dijilid", "Minuta dijilid tiap bulan, paling banyak 50 akta per buku.", belumJilid),
      item("mpd", "Laporan ke MPD belum ditandai terkirim", REPORT_LABEL.mpd, lapor.mpd),
      item("wasiat", "Laporan wasiat belum ditandai terkirim", REPORT_LABEL.wasiat, lapor.wasiat),
      item("pmpj", "PMPJ belum lengkap", "Pemeriksaan MPD sekarang ikut mengecek PMPJ.", pmpjRows(deeds)),
      item("salinan", "Salinan / grosse tanpa penerima", "Catat kepada siapa dan atas dasar apa diberikan.", deeds.filter((d) => [...d.salinan, ...d.grosse].some((x) => !x.recipient)).map(deedRow)),
      item("ba", "Berita acara pembetulan belum disampaikan", "Salinannya wajib diberikan kepada para pihak.", corrections.map((c) => ({ label: `${c.baNumber} → ${c.deed.deedNumber}`, href: `/archive/deed/${c.deed.id}` }))),
      item("asli", "Dokumen asli belum dikembalikan", "Pekerjaannya sudah selesai atau batal.", originals.filter((o) => doneJobs.has(o.jobId)).map((o) => ({ label: `${o.description} · ${doneJobs.get(o.jobId)}`, href: `/jobs/${o.jobId}` })))
    ],
    ppat: [
      item("nomorPpat", "Nomor akta PPAT bolong", "Satu nomor urut untuk semua jenis akta, mulai dari 1 setiap tahun.", (() => { const g = gaps(ppat.map((p) => p.sequence)); return g.length ? [{ label: ranges(g), href: "/ppat" }] : []; })()),
      item("bpn", "Belum disampaikan ke Kantor Pertanahan", "Paling lambat 7 hari kerja sejak ditandatangani.", ppat.filter((p) => !isSkmht(p.deedType) && !p.submittedToBpnAt && addWorkingDays(p.deedDate, 7, holidays) < today).map((p) => ({ label: `${p.deedNumber} · ${p.deedType} · ${formatDate(p.deedDate)}`, href: `/ppat/${p.id}` }))),
      item("lapPpat", "Laporan bulanan PPAT belum ditandai terkirim", REPORT_LABEL.ppat, lapor.ppat),
      item("pmpjPpat", "PMPJ belum lengkap", "PPAT juga wajib PMPJ (Permen ATR 21/2022).", pmpjRows(ppat))
    ]
  };
}
