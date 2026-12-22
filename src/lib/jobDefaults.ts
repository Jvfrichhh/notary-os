import { prisma } from "@/lib/prisma";

/** Tenggat standar bila jenis layanan belum diatur (hari kalender). */
export const DEFAULT_DEADLINE_DAYS = 14;

/** Tanggal (UTC-midnight, mis. getJakartaToday()) + n hari; bila jatuh di Sabtu/Minggu digeser ke Senin. */
export function addDaysSkipWeekend(from: Date, days: number): Date {
  const d = new Date(from);
  d.setUTCDate(d.getUTCDate() + Math.max(0, Math.round(days)));
  const dow = d.getUTCDay();
  if (dow === 6) d.setUTCDate(d.getUTCDate() + 2);
  else if (dow === 0) d.setUTCDate(d.getUTCDate() + 1);
  return d;
}

/** Daftar layanan untuk form pekerjaan baru, lengkap dengan tarif & tenggat standar. */
export async function serviceOptionsForNewJob() {
  const rows = await prisma.serviceType.findMany({
    where: { isActive: true },
    orderBy: [{ category: "asc" }, { name: "asc" }],
    select: { id: true, name: true, category: true, feeDefault: true, defaultDeadlineDays: true }
  });
  return rows.map((s) => ({
    id: s.id,
    name: s.name,
    category: s.category,
    feeDefault: s.feeDefault ? Number(s.feeDefault) : null,
    deadlineDays: s.defaultDeadlineDays ?? DEFAULT_DEADLINE_DAYS
  }));
}

/** Notaris aktif pertama (untuk kolom Notaris penanggung jawab saat staf membuat pekerjaan). */
export async function firstActiveNotaryId(): Promise<string | null> {
  const u = await prisma.user.findFirst({ where: { isActive: true, role: { name: "NOTARY" } }, orderBy: { createdAt: "asc" }, select: { id: true } });
  return u?.id ?? null;
}
