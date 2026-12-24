"use server";

import type { PopupFormState } from "@/components/popup/PopupForm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/session";
import { assertPermission, PERMISSIONS } from "@/lib/permissions";
import { writeAuditLog } from "@/lib/audit";
import { formatDate, fromDateInput, getJakartaToday, officialDateError } from "@/lib/format";
import { parseMoney } from "@/lib/billing";
import { SKMHT_TERMS, isSkmht, markSubmittedToBpn, registerPpatDeed, syncPpatDutyTask, type PpatInput } from "@/lib/ppat";
import { PPAT_DEED_TYPES } from "@/lib/serviceOptions";

const txt = (f: FormData, k: string, max = 300) => {
  const v = String(f.get(k) ?? "").trim().slice(0, max);
  return v || null;
};
const money = (f: FormData, k: string) => {
  // "1.500.000,00" = 1500000 (angka di belakang koma bukan bagian rupiahnya).
  const n = parseMoney(f.get(k));
  return n > 0 ? n : null;
};
const date = (f: FormData, k: string) => fromDateInput(String(f.get(k) ?? ""));

/** Isian form -> data akta PPAT; null bila isian wajib kosong. */
function parse(f: FormData): Omit<PpatInput, "jobId" | "clientId"> | null {
  const deedDate = date(f, "deedDate");
  const deedType = String(f.get("deedType") ?? "");
  const partyFrom = txt(f, "partyFrom", 500);
  const partyTo = txt(f, "partyTo", 500);
  if (!deedDate || !(PPAT_DEED_TYPES as readonly string[]).includes(deedType) || !partyFrom || !partyTo) return null;
  return {
    deedDate,
    deedType,
    partyFrom,
    partyTo,
    rightType: txt(f, "rightType"),
    location: txt(f, "location"),
    landArea: txt(f, "landArea", 50),
    buildingArea: txt(f, "buildingArea", 50),
    transactionValue: money(f, "transactionValue"),
    njopValue: money(f, "njopValue"),
    nop: txt(f, "nop", 50),
    sspDate: date(f, "sspDate"),
    sspAmount: money(f, "sspAmount"),
    sspdDate: date(f, "sspdDate"),
    sspdAmount: money(f, "sspdAmount"),
    notes: txt(f, "notes", 1000),
    skmhtTerm: isSkmht(deedType) ? (SKMHT_TERMS.find((t) => t.key === f.get("skmhtTerm"))?.key ?? "1_BULAN") : null
  };
}

export async function createPpatDeed(_prev: PopupFormState, formData: FormData): Promise<PopupFormState> {
  const user = await requireUser();
  await assertPermission(user.id, PERMISSIONS.EDIT_REPERTORIUM);
  const jobId = txt(formData, "jobId", 40);
  const data = parse(formData);
  if (!data) return { error: "Lengkapi tanggal, perbuatan hukum, dan kedua pihak." };
  const dateError = officialDateError(String(formData.get("deedDate") ?? ""));
  if (dateError) return { error: dateError };
  let clientId: string | null = null;
  if (jobId) {
    const job = await prisma.job.findUnique({ where: { id: jobId }, select: { clientId: true } });
    if (!job) return { error: "Pekerjaan tidak ditemukan." };
    clientId = job.clientId;
  }
  const seqRaw = String(formData.get("sequence") ?? "").replace(/\D/g, "");
  let id: string;
  try {
    id = (await registerPpatDeed({ ...data, jobId, clientId }, user.id, seqRaw ? Number(seqRaw) : undefined)).id;
  } catch (err) {
    console.error("[ppat] gagal mendaftarkan", err);
    return { error: "Nomor akta sudah terdaftar atau gagal dibuat. Periksa nomor urut lalu coba lagi." };
  }
  revalidatePath("/ppat");
  revalidatePath("/compliance");
  if (jobId) revalidatePath(`/jobs/${jobId}`);
  redirect(`/ppat/${id}?ok=created`);
}

export async function updatePpatDeed(id: string, _prev: PopupFormState, formData: FormData): Promise<PopupFormState> {
  const user = await requireUser();
  await assertPermission(user.id, PERMISSIONS.EDIT_REPERTORIUM);
  const data = parse(formData);
  if (!data) return { error: "Lengkapi tanggal, perbuatan hukum, dan kedua pihak." };
  const dateError = officialDateError(String(formData.get("deedDate") ?? ""));
  if (dateError) return { error: dateError };
  const before = await prisma.ppatDeed.findUnique({ where: { id } });
  if (!before) redirect("/ppat");
  // Nomor & tahun tetap; tanggal boleh dikoreksi dalam tahun yang sama.
  if (data.deedDate.getUTCFullYear() !== before.year) return { error: "Tanggal harus pada tahun yang sama dengan nomor akta." };
  if (before.submittedToBpnAt && data.deedDate > before.submittedToBpnAt) return { error: `Akta ini sudah disampaikan ke Kantor Pertanahan pada ${formatDate(before.submittedToBpnAt)}; tanggal akta tidak boleh setelahnya.` };
  const after = await prisma.ppatDeed.update({ where: { id }, data });
  await syncPpatDutyTask(after);
  await writeAuditLog({ userId: user.id, action: "ppat_deed_updated", entityType: "PpatDeed", entityId: id, previousValue: before, newValue: data });
  revalidatePath("/ppat");
  revalidatePath(`/ppat/${id}`);
  return { ok: "Perubahan disimpan." };
}

export async function submitPpatToBpn(id: string, formData: FormData) {
  const user = await requireUser();
  await assertPermission(user.id, PERMISSIONS.EDIT_REPERTORIUM);
  const d = fromDateInput(String(formData.get("date") ?? "")) ?? getJakartaToday();
  const before = await prisma.ppatDeed.findUnique({ where: { id }, select: { deedDate: true } });
  if (!before) redirect("/ppat");
  if (d < before.deedDate || d > getJakartaToday()) redirect(`/ppat/${id}?err=tanggal&d=${encodeURIComponent(formatDate(before.deedDate))}`);
  const deed = await markSubmittedToBpn(id, d, user.id);
  revalidatePath("/ppat");
  revalidatePath("/compliance");
  if (deed.jobId) revalidatePath(`/jobs/${deed.jobId}`);
  redirect(`/ppat/${id}?ok=bpn`);
}
