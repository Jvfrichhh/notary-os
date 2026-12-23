"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/session";
import { assertPermission, PERMISSIONS } from "@/lib/permissions";
import { writeAuditLog } from "@/lib/audit";
import { parseMoney } from "@/lib/billing";
import { fromDateInput, getJakartaToday } from "@/lib/format";
import { COMPANY_TYPES, holdersOf, officersOf } from "@/lib/companies";

export interface CompanyFormState {
  error?: string;
  ok?: string;
}

const money = (v: FormDataEntryValue | null) => {
  const n = parseMoney(v);
  return n > 0 ? n : null;
};
const text = (v: FormDataEntryValue | null) => {
  const s = String(v ?? "").trim();
  return s || null;
};

/** Simpan Data Perseroan (baru bila id kosong). Daftar pemegang saham & pengurus dikirim sebagai JSON. */
export async function saveCompany(id: string | null, _prev: CompanyFormState, formData: FormData): Promise<CompanyFormState> {
  const user = await requireUser();
  await assertPermission(user.id, PERMISSIONS.EDIT_CLIENTS);
  const nama = String(formData.get("nama") ?? "")
    .trim()
    .replace(/^(pt|cv)\.?\s+/i, "");
  if (!nama) return { error: "Nama badan usaha wajib diisi." };
  const jenis = String(formData.get("jenis") ?? "PT");
  let pemegangSaham: unknown = [];
  let pengurus: unknown = [];
  try {
    pemegangSaham = holdersOf(JSON.parse(String(formData.get("pemegangSaham") ?? "[]")));
    pengurus = officersOf(JSON.parse(String(formData.get("pengurus") ?? "[]")));
  } catch {
    return { error: "Daftar pemegang saham / pengurus tidak terbaca." };
  }
  const tahunRaw = text(formData.get("annualReportYear"));
  const tahun = tahunRaw ? Number(tahunRaw) : null;
  if (tahun !== null && (!Number.isInteger(tahun) || tahun < 2000 || tahun >= getJakartaToday().getUTCFullYear() + 1)) return { error: "Tahun buku laporan tahunan tidak benar." };
  const bo = fromDateInput(String(formData.get("beneficialOwnerReportedAt") ?? ""));
  if (bo && bo > getJakartaToday()) return { error: "Tanggal pembaruan pemilik manfaat belum terjadi." };
  const data = {
    annualReportYear: tahun,
    beneficialOwnerReportedAt: bo,
    jenis: (COMPANY_TYPES as readonly string[]).includes(jenis) ? jenis : "PT",
    nama,
    kedudukan: text(formData.get("kedudukan")),
    alamat: text(formData.get("alamat")),
    npwp: text(formData.get("npwp")),
    nib: text(formData.get("nib")),
    aktaPendirian: text(formData.get("aktaPendirian")),
    aktaPerubahan: text(formData.get("aktaPerubahan")),
    modalDasar: money(formData.get("modalDasar")),
    modalDisetor: money(formData.get("modalDisetor")),
    nilaiNominal: money(formData.get("nilaiNominal")),
    pemegangSaham: pemegangSaham as never,
    pengurus: pengurus as never,
    notes: text(formData.get("notes")),
    clientId: text(formData.get("clientId"))
  };
  if (!id) {
    const dup = await prisma.company.findFirst({ where: { nama: { equals: nama, mode: "insensitive" }, jenis: data.jenis, recordStatus: "ACTIVE" }, select: { id: true } });
    if (dup) return { error: `${data.jenis} ${nama} sudah ada di Data Perseroan.` };
    const c = await prisma.company.create({ data: { ...data, createdById: user.id } });
    await writeAuditLog({ userId: user.id, action: "company_created", entityType: "Company", entityId: c.id, newValue: { nama: c.nama, jenis: c.jenis } });
    const jobId = text(formData.get("linkJobId"));
    if (jobId) await prisma.job.update({ where: { id: jobId }, data: { companyId: c.id } });
    revalidatePath("/companies");
    redirect(jobId ? `/jobs/${jobId}` : `/companies/${c.id}`);
  }
  const before = await prisma.company.findUnique({ where: { id } });
  if (!before) return { error: "Data tidak ditemukan." };
  await prisma.company.update({ where: { id }, data });
  await writeAuditLog({ userId: user.id, action: "company_updated", entityType: "Company", entityId: id, previousValue: { pemegangSaham: before.pemegangSaham, pengurus: before.pengurus }, newValue: { nama, pemegangSaham, pengurus } });
  revalidatePath("/companies");
  revalidatePath(`/companies/${id}`);
  return { ok: "Data Perseroan tersimpan." };
}

/** Hubungkan / lepas pekerjaan dengan Data Perseroan. */
export async function linkJobCompany(jobId: string, formData: FormData) {
  const user = await requireUser();
  await assertPermission(user.id, PERMISSIONS.EDIT_JOBS);
  const companyId = text(formData.get("companyId"));
  if (companyId === "__new") redirect(`/companies/new?job=${jobId}`);
  await prisma.job.update({ where: { id: jobId }, data: { companyId } });
  await writeAuditLog({ userId: user.id, action: "job_company_linked", entityType: "Job", entityId: jobId, newValue: { companyId } });
  revalidatePath(`/jobs/${jobId}`);
}
