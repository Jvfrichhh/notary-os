import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { createNotification } from "@/lib/notifications";
import { writeAuditLog } from "@/lib/audit";
import { formatDate } from "@/lib/format";
import { autoSetJobStatus, notifyJobPeople } from "@/lib/jobAutomation";
import { completeStage } from "@/lib/ppatStages";

/**
 * Buku Daftar Akta PPAT. Nomor akta PPAT berurut per tahun ("12/2026"),
 * terpisah dari repertorium notaris. Setelah akta didaftarkan:
 *  - tugas bertenggat dibuat otomatis pada pekerjaan terkait:
 *      * akta peralihan/pembebanan -> sampaikan akta & warkah ke Kantor
 *        Pertanahan paling lambat 7 hari kerja (PP 24/1997 Pasal 40; UUHT Pasal 13);
 *      * SKMHT -> tindak lanjuti dengan APHT paling lambat 1 bulan (tanah
 *        terdaftar) / 3 bulan (belum terdaftar) (UUHT Pasal 15);
 *  - tahap "Penandatanganan akta" tercatat; pekerjaan selesai pada tahap terakhir.
 * Hari kerja dihitung Senin–Jumat, dikurangi hari libur nasional/cuti bersama
 * yang diisi Admin (menu Admin › Hari Libur).
 */

export function addWorkingDays(d: Date, n: number, holidays?: Set<string>): Date {
  const out = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  let left = n;
  while (left > 0) {
    out.setUTCDate(out.getUTCDate() + 1);
    const day = out.getUTCDay();
    if (day !== 0 && day !== 6 && !holidays?.has(out.toISOString().slice(0, 10))) left--;
  }
  return out;
}

/** Hari libur (YYYY-MM-DD) mulai `from` -- untuk hitungan hari kerja. */
export async function loadHolidays(from?: Date): Promise<Set<string>> {
  const rows = await prisma.holiday.findMany({ where: from ? { date: { gte: from } } : {}, select: { date: true } });
  return new Set(rows.map((r) => r.date.toISOString().slice(0, 10)));
}

/** Tambah n bulan; 31 Januari + 1 bulan = 28/29 Februari (bukan meluber ke Maret). */
export function addMonths(d: Date, n: number): Date {
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n + 1, 0)).getUTCDate();
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, Math.min(d.getUTCDate(), last)));
}

export const isSkmht = (type: string) => type.startsWith("Surat Kuasa Membebankan");
export const isApht = (type: string) => type.startsWith("Pemberian Hak Tanggungan");

/** Masa berlaku SKMHT: UUHT Pasal 15 dan pengecualian Permen ATR 22/2017 Pasal 2-3. */
export const SKMHT_TERMS = [
  { key: "1_BULAN", label: "1 bulan: tanah sudah bersertipikat", months: 1, basis: "UUHT Pasal 15: 1 bulan (tanah sudah terdaftar)" },
  { key: "3_BULAN", label: "3 bulan: tanah belum bersertipikat, atau kredit UMK yang sertipikatnya masih diurus", months: 3, basis: "UUHT Pasal 15 / Permen ATR 22/2017 Pasal 3: 3 bulan" },
  { key: "POKOK", label: "Sampai kredit berakhir: usaha mikro/kecil, rumah sederhana, kredit produktif s.d. Rp200 juta", months: null, basis: "Permen ATR 22/2017 Pasal 2: berlaku sampai perjanjian pokok berakhir" }
] as const;

export interface PpatDutyInfo {
  title: string;
  /** null = tidak ada batas hari (SKMHT kredit tertentu). */
  due: Date | null;
  basis: string;
}

/** Tenggat & judul kewajiban setelah akta PPAT. */
export function ppatDuty(deedType: string, deedDate: Date, opts: { holidays?: Set<string>; landRegistered?: boolean | null; skmhtTerm?: string | null } = {}): PpatDutyInfo {
  if (isSkmht(deedType)) {
    const key = opts.skmhtTerm ?? (opts.landRegistered === false ? "3_BULAN" : "1_BULAN");
    const term = SKMHT_TERMS.find((t) => t.key === key) ?? SKMHT_TERMS[0];
    return { title: "Tindak lanjuti SKMHT dengan APHT", due: term.months ? addMonths(deedDate, term.months) : null, basis: term.basis };
  }
  if (isApht(deedType)) {
    return { title: "Daftarkan Hak Tanggungan (HT-el) ke Kantor Pertanahan", due: addWorkingDays(deedDate, 7, opts.holidays), basis: "UUHT Pasal 13: 7 hari kerja" };
  }
  return { title: "Sampaikan akta & warkah ke Kantor Pertanahan", due: addWorkingDays(deedDate, 7, opts.holidays), basis: "PP 24/1997 Pasal 40: 7 hari kerja" };
}

export interface PpatInput {
  deedDate: Date;
  deedType: string;
  jobId: string | null;
  clientId: string | null;
  partyFrom: string;
  partyTo: string;
  rightType: string | null;
  location: string | null;
  landArea: string | null;
  buildingArea: string | null;
  transactionValue: number | null;
  njopValue: number | null;
  nop: string | null;
  sspDate: Date | null;
  sspAmount: number | null;
  sspdDate: Date | null;
  sspdAmount: number | null;
  notes: string | null;
  /** SKMHT: tanah sudah terdaftar? (menentukan masa berlaku 1 atau 3 bulan). */
  landRegistered?: boolean | null;
  /** SKMHT: 1_BULAN / 3_BULAN / POKOK (sampai perjanjian pokok berakhir). */
  skmhtTerm?: string | null;
  signingChecks?: Prisma.InputJsonValue;
}

/** Nomor urut berikutnya pada tahun akta. */
export async function nextPpatSequence(year: number): Promise<number> {
  const agg = await prisma.ppatDeed.aggregate({ where: { year }, _max: { sequence: true } });
  return (agg._max.sequence ?? 0) + 1;
}

/** Daftarkan akta PPAT; nomor boleh diisi manual (bila sudah ada nomor fisik), default urut berikutnya. */
export async function registerPpatDeed(input: PpatInput, userId: string, sequence?: number) {
  const year = input.deedDate.getUTCFullYear();
  let deed: Awaited<ReturnType<typeof prisma.ppatDeed.create>> | null = null;
  for (let i = 0; i < 5 && !deed; i++) {
    const seq = sequence ?? (await nextPpatSequence(year)) + i;
    try {
      deed = await prisma.ppatDeed.create({ data: { ...input, year, sequence: seq, deedNumber: `${seq}/${year}`, createdById: userId } });
    } catch (err) {
      const dup = err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002";
      if (!dup) throw err;
      if (sequence) throw new Error(`Nomor akta PPAT ${sequence}/${year} sudah terdaftar.`);
    }
  }
  if (!deed) throw new Error("Gagal membuat nomor akta PPAT. Coba lagi.");

  await writeAuditLog({
    userId,
    action: "ppat_deed_registered",
    entityType: "PpatDeed",
    entityId: deed.id,
    newValue: { deedNumber: deed.deedNumber, deedType: deed.deedType, jobId: deed.jobId }
  });

  if (deed.jobId) {
    const job = await prisma.job.findUnique({ where: { id: deed.jobId }, select: { picId: true, jobNumber: true } });
    const duty = ppatDuty(deed.deedType, deed.deedDate, { holidays: await loadHolidays(deed.deedDate), landRegistered: deed.landRegistered, skmhtTerm: deed.skmhtTerm });
    const assignee = job?.picId ?? userId;
    await prisma.jobTask.create({
      data: {
        jobId: deed.jobId,
        title: `${duty.title} — akta PPAT ${deed.deedNumber}`,
        description: `Kewajiban setelah akta PPAT. Dasar: ${duty.basis}.`,
        assignedTo: assignee,
        dueDate: duty.due
      }
    });
    await createNotification({
      userId: assignee,
      type: "deadline",
      message: `${duty.title} untuk akta PPAT ${deed.deedNumber}${duty.due ? ` paling lambat ${formatDate(duty.due)}` : " sebelum kreditnya berakhir"}.`,
      relatedEntityType: "Job",
      relatedEntityId: deed.jobId
    });
    await completeStage(deed.jobId, "TANDA_TANGAN", { userId, date: deed.deedDate, reference: `Akta PPAT ${deed.deedNumber}` });
    // Pekerjaan PPAT belum selesai saat akta ditandatangani: masih ada penyampaian ke
    // Kantor Pertanahan dan penerbitan sertipikat. Pekerjaan selesai pada tahap terakhir.
    await autoSetJobStatus(deed.jobId, "IN_PROGRESS", `akta PPAT ${deed.deedNumber} didaftarkan`, userId, {
      onlyFrom: ["INBOX", "WAITING_FOR_CLIENT", "WAITING_FOR_DOCUMENT", "REVIEW", "READY_FOR_SIGNING"],
      force: true
    });
    if (job) await notifyJobPeople(deed.jobId, `Akta PPAT ${deed.deedNumber} didaftarkan pada pekerjaan ${job.jobNumber}; lanjutkan ke tahap ${duty.title.toLowerCase()}.`, { pic: true });
  }
  return deed;
}

/** Tanggal / jenis akta dikoreksi: judul & tenggat tugas kewajiban yang masih terbuka ikut dihitung ulang. */
export async function syncPpatDutyTask(deed: { jobId: string | null; deedNumber: string; deedType: string; deedDate: Date; landRegistered: boolean | null; skmhtTerm: string | null }) {
  if (!deed.jobId) return;
  const duty = ppatDuty(deed.deedType, deed.deedDate, { holidays: await loadHolidays(deed.deedDate), landRegistered: deed.landRegistered, skmhtTerm: deed.skmhtTerm });
  await prisma.jobTask.updateMany({
    where: { jobId: deed.jobId, status: { not: "DONE" }, title: { endsWith: `akta PPAT ${deed.deedNumber}` } },
    data: { title: `${duty.title} — akta PPAT ${deed.deedNumber}`, description: `Kewajiban setelah akta PPAT. Dasar: ${duty.basis}.`, dueDate: duty.due }
  });
}

/** Tandai akta sudah disampaikan ke Kantor Pertanahan; tugas terkait ikut selesai. */
export async function markSubmittedToBpn(id: string, date: Date, userId: string) {
  const deed = await prisma.ppatDeed.update({ where: { id }, data: { submittedToBpnAt: date } });
  if (deed.jobId) {
    await completeStage(deed.jobId, isSkmht(deed.deedType) ? "APHT_DIBUAT" : "KE_BPN", { userId, date });
    await prisma.jobTask.updateMany({
      where: { jobId: deed.jobId, status: { not: "DONE" }, title: { endsWith: `akta PPAT ${deed.deedNumber}` } },
      data: { status: "DONE", completedAt: new Date() }
    });
  }
  await writeAuditLog({ userId, action: "ppat_submitted_bpn", entityType: "PpatDeed", entityId: id, newValue: { date } });
  return deed;
}

/** Batas uang jasa PPAT, sudah termasuk saksi (Permen ATR 33/2021 Pasal 1). */
export function ppatFeeCap(value: number): { percent: number; max: number } | null {
  if (!(value > 0)) return null;
  const percent = value <= 500_000_000 ? 1 : value <= 1_000_000_000 ? 0.75 : value <= 2_500_000_000 ? 0.5 : 0.25;
  return { percent, max: Math.floor((value * percent) / 100) };
}
