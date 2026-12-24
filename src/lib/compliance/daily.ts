import { prisma } from "@/lib/prisma";
import { createNotification } from "@/lib/notifications";
import { formatDate, getJakartaToday } from "@/lib/format";
import { gatherMonth, monthLabel, previousYm, REPORT_DUE_DAY, REPORT_LABEL, unsentReports } from "@/lib/compliance/monthly";
import { createDatabaseBackup, lastBackupAt } from "@/lib/compliance/backup";
import { stalledStages } from "@/lib/ppatStages";
import { cleanupIncomingUploads } from "@/lib/upload/directUpload";

/**
 * Pengecekan harian (dipanggil cron Vercel ~06.00 WIB):
 *  1. tugas bertenggat (termasuk kewajiban hukum setelah akta) yang jatuh
 *     tempo <= 3 hari atau terlambat -> pengingat ke penanggung jawab & Notaris;
 *  1b. target selesai pekerjaan -> pengingat ke PIC & Notaris;
 *  2. laporan bulanan MPD / Daftar Pusat Wasiat bulan lalu yang belum
 *     ditandai terkirim -> pengingat ke Notaris menjelang tenggat;
 *  3. backup database otomatis bila backup terakhir sudah >= 7 hari.
 * Aman dipanggil berulang: pengingat yang sama tidak dikirim dua kali sehari.
 */

async function notaries(): Promise<string[]> {
  const rows = await prisma.user.findMany({ where: { isActive: true, role: { name: "NOTARY" } }, select: { id: true } });
  return rows.map((r) => r.id);
}

/** Kirim notifikasi kecuali pesan yang sama sudah dikirim ke user itu hari ini. */
async function notifyOnce(userId: string, message: string, type: "deadline" | "overdue" | "info", jobId?: string) {
  const today = getJakartaToday();
  const since = new Date(today.getTime() - 7 * 3600 * 1000); // 00.00 WIB dalam UTC
  const dup = await prisma.notification.findFirst({ where: { userId, message, createdAt: { gte: since } }, select: { id: true } });
  if (dup) return false;
  await createNotification({ userId, type, message, relatedEntityType: jobId ? "Job" : undefined, relatedEntityId: jobId });
  return true;
}

export async function runDailyChecks() {
  const today = getJakartaToday();
  const soon = new Date(today.getTime() + 3 * 86400000);
  const notaryIds = await notaries();
  let reminders = 0;

  // 1. Tugas bertenggat
  const tasks = await prisma.jobTask.findMany({
    where: {
      status: { not: "DONE" },
      dueDate: { not: null, lte: soon },
      job: { recordStatus: "ACTIVE", status: { not: "CANCELLED" } },
      // Pekerjaan yang sudah selesai: hanya kewajiban hukum setelah akta yang tetap diingatkan.
      OR: [{ job: { status: { not: "COMPLETED" } } }, { description: { startsWith: "Kewajiban setelah akta" } }]
    },
    select: { title: true, dueDate: true, assignedTo: true, job: { select: { id: true, jobNumber: true, picId: true } } }
  });
  for (const t of tasks) {
    // H-3, H-1, hari H, tiga hari pertama terlambat, lalu seminggu sekali.
    const diff = Math.floor((t.dueDate!.getTime() - today.getTime()) / 86400000);
    if (!(diff === 3 || diff === 1 || diff === 0 || (diff < 0 && (diff >= -3 || (-diff - 1) % 7 === 0)))) continue;
    const late = diff < 0;
    const msg = `${late ? "TERLAMBAT" : "Segera jatuh tempo"}: ${t.title} (${t.job.jobNumber}, tenggat ${formatDate(t.dueDate)}).`;
    const to = new Set<string>([...(t.assignedTo ? [t.assignedTo] : t.job.picId ? [t.job.picId] : []), ...notaryIds]);
    for (const u of Array.from(to)) if (await notifyOnce(u, msg, late ? "overdue" : "deadline", t.job.id)) reminders++;
  }

  // 1b. Target selesai pekerjaan: H-3, H-1, hari H, lalu seminggu sekali selama terlambat
  //     (tidak tiap hari, supaya notifikasi tidak menumpuk).
  const jobs = await prisma.job.findMany({
    where: { recordStatus: "ACTIVE", status: { notIn: ["COMPLETED", "CANCELLED"] }, deadline: { not: null, lte: soon } },
    select: { id: true, jobNumber: true, deadline: true, picId: true, client: { select: { fullName: true } } }
  });
  for (const j of jobs) {
    const diff = Math.floor((j.deadline!.getTime() - today.getTime()) / 86400000);
    if (!(diff === 3 || diff === 1 || diff === 0 || (diff < 0 && (-diff - 1) % 7 === 0))) continue;
    const msg = `${diff < 0 ? "TERLAMBAT" : diff === 0 ? "Jatuh tempo hari ini" : "Segera jatuh tempo"}: pekerjaan ${j.jobNumber} ${j.client.fullName} (target ${formatDate(j.deadline)}).`;
    const to = new Set<string>([...(j.picId ? [j.picId] : []), ...notaryIds]);
    for (const u of Array.from(to)) if (await notifyOnce(u, msg, diff < 0 ? "overdue" : "deadline", j.id)) reminders++;
  }

  // 2. Laporan bulanan: bulan lalu mulai 5 hari sebelum tenggat; bulan yang lebih lama seminggu sekali.
  const day = today.getUTCDate();
  const lastYm = previousYm(today);
  const lastMonth = await gatherMonth(lastYm);
  for (const r of await unsentReports(today)) {
    const due = REPORT_DUE_DAY[r.kind];
    if (r.ym === lastYm ? day < Math.max(1, due - 5) : today.getUTCDay() !== 1) continue;
    // Laporan tetap wajib dikirim walau NIHIL.
    const nihil = r.ym === lastYm && r.kind === "wasiat" && lastMonth.wasiat.length === 0;
    const msg = `${REPORT_LABEL[r.kind]}${nihil ? " (NIHIL)" : ""} bulan ${monthLabel(r.ym)} belum ditandai terkirim (tenggat ${formatDate(r.due)}). Buka menu Laporan Bulanan.`;
    for (const u of notaryIds) if (await notifyOnce(u, msg, today > r.due ? "overdue" : "deadline")) reminders++;
  }

  // 2b. Langkah proses PPAT yang macet
  for (const s of await stalledStages()) {
    const msg = `Proses PPAT ${s.jobNumber} tertahan ${s.days} hari di tahap: ${s.label}.`;
    const to = new Set<string>([...(s.picId ? [s.picId] : []), ...notaryIds]);
    for (const u of Array.from(to)) if (await notifyOnce(u, msg, "deadline", s.jobId)) reminders++;
  }

  // 3. Backup mingguan
  const last = await lastBackupAt();
  let backup: string | null = null;
  if (!last || Date.now() - last.getTime() >= 7 * 86400000 - 3600000) {
    backup = (await createDatabaseBackup(null, "otomatis")).storageKey;
  }

  // 4. Unggahan langsung yang tidak pernah dikirim formnya -> dihapus.
  const cleanedUploads = await cleanupIncomingUploads().catch((err) => {
    console.error("[cron] pembersihan unggahan gagal", err);
    return 0;
  });

  return { reminders, backup, tasksChecked: tasks.length, cleanedUploads };
}
