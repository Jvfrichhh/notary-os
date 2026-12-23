import { prisma } from "@/lib/prisma";
import { createNotification } from "@/lib/notifications";
import { formatDate } from "@/lib/format";
import { addWorkingDays, loadHolidays } from "@/lib/ppat";
import { TAMBAHAN } from "@/lib/deeds/tambahan/index";

/**
 * Kewajiban setelah akta disahkan, dengan batas waktu dihitung dari tanggal
 * akta. Dibuat otomatis sebagai tugas (JobTask + dueDate) saat "Sahkan &
 * Daftarkan", lalu diingatkan oleh pengecekan harian (/api/cron/daily).
 * Batas waktu mengikuti ketentuan umum; Notaris dapat menyesuaikan
 * tanggalnya di halaman job.
 */
export interface StatutoryDuty {
  title: string;
  days: number;
  basis: string;
  /** true = hari kerja (libur nasional dilewati); selain itu hari kalender. */
  workdays?: boolean;
}

const BO_SAHAM: StatutoryDuty = {
  title: "Perbarui data pemilik manfaat (beneficial owner) di AHU Online bila berubah",
  days: 3,
  workdays: true,
  basis: "Perpres 13/2018 Pasal 20 & Permenkumham 15/2019 Pasal 9: 3 hari kerja sejak perubahan"
};

const DUTIES_DASAR: Record<string, StatutoryDuty[]> = {
  fidusia: [{ title: "Daftarkan Jaminan Fidusia secara elektronik (layanan.ahu.go.id)", days: 30, basis: "PP 21/2015 Pasal 4 & Permenkum 18/2026: 30 hari kalender sejak akta" }],
  pendirian_pt: [
    { title: "Ajukan pengesahan badan hukum PT (AHU Online)", days: 60, basis: "UUPT Pasal 10: 60 hari sejak akta ditandatangani; lewat waktu akta batal. Laporkan pemilik manfaat bersamaan" },
    { title: "Simpan bukti setor modal PT", days: 60, basis: "PP 8/2021 Pasal 4 & Permenkum 24/2026 Pasal 6: 60 hari sejak akta pendirian" }
  ],
  pendirian_cv: [
    { title: "Daftarkan pendirian CV di Sistem Administrasi Badan Usaha (AHU Online)", days: 60, basis: "Permenkum 24/2026 Pasal 104: 60 hari kalender sejak akta ditandatangani" }
  ],
  pendirian_firma: [
    { title: "Daftarkan pendirian Firma di Sistem Administrasi Badan Usaha (AHU Online)", days: 60, basis: "Permenkum 24/2026 Pasal 104: 60 hari kalender sejak akta ditandatangani" }
  ],
  pendirian_yayasan: [
    { title: "Sampaikan permohonan pengesahan badan hukum Yayasan (AHU Online)", days: 10, basis: "UU 28/2004 Pasal 11: 10 hari sejak akta ditandatangani" }
  ],
  pendirian_koperasi: [
    { title: "Ajukan pengesahan badan hukum Koperasi (AHU Online)", days: 60, basis: "Permenkum 24/2026 Pasal 74: 60 hari sejak akta ditandatangani" }
  ],
  perubahan_pt: [
    {
      title: "Ajukan persetujuan / pemberitahuan perubahan anggaran dasar & data perseroan (AHU Online)",
      days: 30,
      basis: "UUPT Pasal 21, 94, 111 & Permenkum 24/2026 Pasal 9: 30 hari; pergantian pengurus dihitung sejak keputusan RUPS"
    },
    BO_SAHAM
  ],
  perubahan_yayasan: [
    { title: "Ajukan persetujuan / pemberitahuan perubahan anggaran dasar & data Yayasan (AHU Online)", days: 30, basis: "UU Yayasan & PP 63/2008: tenggat umum 30 hari sejak akta (verifikasi sesuai jenis perubahan)" }
  ],
  perubahan_perkumpulan: [
    { title: "Ajukan persetujuan / pemberitahuan perubahan anggaran dasar & data Perkumpulan (AHU Online)", days: 30, basis: "Permenkum 18/2025 Pasal 20: 30 hari kalender sejak akta" }
  ],
  perubahan_cv: [
    { title: "Daftarkan perubahan CV di Sistem Administrasi Badan Usaha (AHU Online)", days: 30, basis: "Permenkum 24/2026 Pasal 109: 30 hari kalender sejak akta perubahan ditandatangani" }
  ],
  peralihan_saham: [
    { title: "Sampaikan pemberitahuan perubahan susunan pemegang saham (AHU Online)", days: 30, basis: "UUPT Pasal 56: 30 hari sejak pencatatan" },
    BO_SAHAM
  ]
};

export const STATUTORY_DUTIES: Record<string, StatutoryDuty[]> = {
  ...DUTIES_DASAR,
  ...Object.fromEntries(TAMBAHAN.filter((c) => c.duty?.length).map((c) => [c.key, c.duty!]))
};

/** Tanggal-saja (UTC-midnight) + n hari. */
function addDays(d: Date, n: number): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + n));
}

/** Buat tugas kewajiban untuk akta yang baru disahkan; PIC (atau Notaris) diberi tahu. */
export async function createStatutoryTasks(params: {
  templateKey: string;
  jobId: string;
  deedNumber: string;
  deedDate: Date;
  assigneeId: string | null;
  /** Tanggal rapat/keputusan (RUPS, rapat anggota): tenggat dihitung dari tanggal yang lebih awal. */
  meetingDate?: Date | null;
}): Promise<number> {
  const duties = STATUTORY_DUTIES[params.templateKey] ?? [];
  for (const d of duties) {
    const start = params.meetingDate && params.meetingDate < params.deedDate ? params.meetingDate : params.deedDate;
    const due = d.workdays ? addWorkingDays(start, d.days, await loadHolidays(start)) : addDays(start, d.days);
    const task = await prisma.jobTask.create({
      data: {
        jobId: params.jobId,
        title: `${d.title} — akta ${params.deedNumber}`,
        description: `Kewajiban setelah akta. Dasar: ${d.basis}.${start < params.deedDate ? ` Dihitung sejak tanggal rapat ${formatDate(start)}.` : ""}`,
        assignedTo: params.assigneeId,
        dueDate: due
      }
    });
    if (params.assigneeId) {
      await createNotification({
        userId: params.assigneeId,
        type: "deadline",
        message: `Tugas baru dengan tenggat hukum: ${task.title} (paling lambat ${formatDate(due)}).`,
        relatedEntityType: "Job",
        relatedEntityId: params.jobId
      });
    }
  }
  return duties.length;
}
