"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/session";
import { assertPermission, PERMISSIONS } from "@/lib/permissions";
import { writeAuditLog } from "@/lib/audit";
import { saldoTitipan, TITIPAN_KINDS } from "@/lib/titipan";
import { parseMoney } from "@/lib/billing";
import { fromDateInput, getJakartaToday } from "@/lib/format";


export interface TitipanState {
  ok?: string;
  error?: string;
}

/** Catat uang titipan diterima (IN) atau disetor/dikembalikan (OUT) untuk satu tagihan. */
export async function addTitipan(paymentId: string, _prev: TitipanState, formData: FormData): Promise<TitipanState> {
  const user = await requireUser();
  await assertPermission(user.id, PERMISSIONS.EDIT_FINANCE);
  const direction = formData.get("direction") === "OUT" ? "OUT" : "IN";
  const kind = String(formData.get("kind") ?? "");
  const amount = parseMoney(formData.get("amount"));
  const date = String(formData.get("date") ?? "");
  if (!(TITIPAN_KINDS as readonly string[]).includes(kind)) return { error: "Pilih jenis titipan." };
  if (!amount) return { error: "Jumlah wajib diisi." };
  const when = fromDateInput(date);
  if (!when) return { error: "Tanggal wajib diisi." };
  if (when > getJakartaToday()) return { error: "Tanggal belum terjadi." };
  const pay = await prisma.payment.findUnique({ where: { id: paymentId }, select: { id: true } });
  if (!pay) return { error: "Tagihan tidak ditemukan." };
  if (direction === "OUT") {
    const rows = await prisma.titipanEntry.findMany({ where: { paymentId, voidedAt: null }, select: { direction: true, amount: true } });
    const saldo = rows.reduce((n, r) => n + (r.direction === "IN" ? 1 : -1) * Number(r.amount), 0);
    if (amount > saldo) return { error: `Saldo titipan tagihan ini hanya Rp ${saldo.toLocaleString("id-ID")}. Catat dulu uang titipan yang diterima.` };
  }
  const e = await prisma.titipanEntry.create({
    data: {
      paymentId,
      direction,
      kind,
      amount,
      date: when,
      reference: String(formData.get("reference") ?? "").trim() || null,
      notes: String(formData.get("notes") ?? "").trim() || null,
      createdById: user.id
    }
  });
  await writeAuditLog({ userId: user.id, action: "titipan_recorded", entityType: "Payment", entityId: paymentId, newValue: { entryId: e.id, direction, kind, amount } });
  revalidatePath(`/payments/${paymentId}`);
  revalidatePath("/payments/titipan");
  return { ok: direction === "IN" ? "Titipan diterima dicatat." : "Setoran / pengembalian dicatat." };
}

export async function voidTitipan(entryId: string, _prev: TitipanState, formData: FormData): Promise<TitipanState> {
  const user = await requireUser();
  await assertPermission(user.id, PERMISSIONS.EDIT_FINANCE);
  const reason = String(formData.get("reason") ?? "").trim() || "Salah catat";
  const entry = await prisma.titipanEntry.findUnique({ where: { id: entryId }, select: { paymentId: true, direction: true, amount: true, voidedAt: true } });
  if (!entry || entry.voidedAt) return { error: "Catatan ini sudah dibatalkan." };
  if (entry.direction === "IN") {
    // Uang masuk yang sudah disetorkan tidak bisa dibatalkan begitu saja: saldo klien akan minus.
    const rows = await prisma.titipanEntry.findMany({ where: { paymentId: entry.paymentId, voidedAt: null }, select: { direction: true, amount: true } });
    if (saldoTitipan(rows).saldo - Number(entry.amount) < 0) return { error: "Uang ini sudah dipakai untuk setoran. Batalkan catatan setorannya dulu." };
  }
  const e = await prisma.titipanEntry.update({ where: { id: entryId }, data: { voidedAt: new Date(), voidReason: reason } });
  await writeAuditLog({ userId: user.id, action: "titipan_voided", entityType: "Payment", entityId: e.paymentId, newValue: { entryId, reason } });
  revalidatePath(`/payments/${e.paymentId}`);
  revalidatePath("/payments/titipan");
  return { ok: "Catatan titipan dibatalkan." };
}

/** Daftar Tarif: honorarium & biaya instansi standar per jenis layanan. */
export async function saveTarif(_prev: TitipanState, formData: FormData): Promise<TitipanState> {
  const user = await requireUser();
  await assertPermission(user.id, PERMISSIONS.EDIT_FINANCE);
  const ids = formData.getAll("id").map(String);
  const money = (v: FormDataEntryValue | null) => {
    const n = parseMoney(v);
    return n > 0 ? n : null;
  };
  // Tenggat standar 1–365 hari; kosong = 14 hari.
  const days = (v: FormDataEntryValue | null) => {
    const n = Math.round(Number(String(v ?? "").replace(/[^\d]/g, "")));
    return n >= 1 && n <= 365 ? n : null;
  };
  let n = 0;
  for (const id of ids) {
    await prisma.serviceType.update({ where: { id }, data: { feeDefault: money(formData.get(`fee_${id}`)), agencyFeeDefault: money(formData.get(`agency_${id}`)), defaultDeadlineDays: days(formData.get(`days_${id}`)) } });
    n++;
  }
  await writeAuditLog({ userId: user.id, action: "tarif_saved", entityType: "ServiceType", entityId: "all", newValue: { count: n } });
  revalidatePath("/payments/tarif");
  return { ok: "Daftar tarif tersimpan." };
}
