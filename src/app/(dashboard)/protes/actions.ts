"use server";

import type { PopupFormState } from "@/components/popup/PopupForm";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { assertPermission, PERMISSIONS } from "@/lib/permissions";
import { writeAuditLog } from "@/lib/audit";
import { requireUser } from "@/lib/session";
import { officialDateError } from "@/lib/format";
import { parseMoney } from "@/lib/billing";

const INSTRUMENTS = ["Wesel", "Cek", "Surat Sanggup"];
const REASONS = ["Non-akseptasi", "Non-pembayaran"];

/** Catat protes baru di Buku Daftar Protes. Catatan tidak bisa dihapus; nomor tidak bisa diubah. */
export async function createProtes(_prev: PopupFormState, formData: FormData): Promise<PopupFormState> {
  const user = await requireUser();
  await assertPermission(user.id, PERMISSIONS.EDIT_REPERTORIUM);
  const get = (k: string) => String(formData.get(k) ?? "").trim();
  const number = get("number");
  const date = get("date");
  const requesterName = get("requesterName");
  const againstName = get("againstName");
  const instrumentType = get("instrumentType");
  const reason = get("reason");
  const amount = parseMoney(get("amount"));
  if (
    !number ||
    number.length > 60 ||
    !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    requesterName.length < 2 ||
    againstName.length < 2 ||
    !INSTRUMENTS.includes(instrumentType) ||
    !REASONS.includes(reason)
  ) {
    return { error: "Lengkapi nomor, tanggal, pemohon, pihak yang diprotes, jenis surat, dan alasan." };
  }
  const dateError = officialDateError(date, "Tanggal protes");
  if (dateError) return { error: dateError };
  if (await prisma.protes.findUnique({ where: { number }, select: { id: true } })) return { error: "Nomor ini sudah dipakai. Ganti nomornya." };
  const row = await prisma.protes.create({
    data: {
      number,
      date: new Date(`${date}T00:00:00.000Z`),
      requesterName,
      againstName,
      instrumentType,
      instrumentNumber: get("instrumentNumber") || null,
      amount: amount > 0 ? amount : null,
      reason,
      notes: get("notes") || null,
      createdById: user.id
    }
  });
  await writeAuditLog({ userId: user.id, action: "protes_created", entityType: "Protes", entityId: row.id, newValue: { number, date, instrumentType, reason } });
  revalidatePath("/protes");
  return { ok: "Protes dicatat." };
}
