"use server";

import type { PopupFormState } from "@/components/popup/PopupForm";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { assertPermission, PERMISSIONS } from "@/lib/permissions";
import { writeAuditLog } from "@/lib/audit";
import { requireUser } from "@/lib/session";
import { fromDateInput } from "@/lib/format";

/** Tambah hari libur nasional / cuti bersama (dipakai menghitung tenggat hari kerja). */
export async function addHoliday(_prev: PopupFormState, formData: FormData): Promise<PopupFormState> {
  const user = await requireUser();
  await assertPermission(user.id, PERMISSIONS.MANAGE_USERS);
  const date = String(formData.get("date") ?? "").trim();
  const name = String(formData.get("name") ?? "").trim().slice(0, 120);
  const when = fromDateInput(date);
  if (!when || name.length < 2) return { error: "Isi tanggal dan nama hari libur." };
  await prisma.holiday.upsert({ where: { date: when }, update: { name }, create: { date: when, name } });
  await writeAuditLog({ userId: user.id, action: "holiday_saved", entityType: "Holiday", entityId: date, newValue: { date, name } });
  revalidatePath("/admin/holidays");
  revalidatePath("/ppat");
  return { ok: "Hari libur tersimpan." };
}

export async function removeHoliday(id: string) {
  const user = await requireUser();
  await assertPermission(user.id, PERMISSIONS.MANAGE_USERS);
  const row = await prisma.holiday.findUnique({ where: { id } });
  if (!row) return;
  await prisma.holiday.delete({ where: { id } });
  await writeAuditLog({ userId: user.id, action: "holiday_removed", entityType: "Holiday", entityId: row.date.toISOString().slice(0, 10), previousValue: { name: row.name } });
  revalidatePath("/admin/holidays");
  revalidatePath("/ppat");
}
