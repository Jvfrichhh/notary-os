"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/session";
import { assertPermission, PERMISSIONS } from "@/lib/permissions";
import { writeAuditLog } from "@/lib/audit";
import { isNotary } from "@/lib/trash";
import { notifyJobPeople } from "@/lib/jobAutomation";
import { fromDateInput, officialDateError } from "@/lib/format";
import { parseMoney } from "@/lib/billing";
import { ACTING_FOR, missingPmpj, needsNotary, RISK_FACTORS, RISK_LEVELS, suggestRisk, type RiskLevel } from "@/lib/pmpj";
import type { PopupFormState } from "@/components/popup/PopupForm";

const RANK: Record<string, number> = { RENDAH: 1, SEDANG: 2, TINGGI: 3 };

/** Simpan pemeriksaan PMPJ satu pekerjaan. Boleh dicicil; statusnya "lengkap" bila semua yang wajib terisi. */
export async function savePmpj(jobId: string, clientId: string, _prev: PopupFormState, formData: FormData): Promise<PopupFormState> {
  const user = await requireUser();
  await assertPermission(user.id, PERMISSIONS.EDIT_JOBS);
  const job = await prisma.job.findUnique({ where: { id: jobId }, select: { id: true, jobNumber: true, recordStatus: true, clientId: true } });
  if (!job || job.recordStatus === "TRASHED") return { error: "Pekerjaan tidak ditemukan." };
  // Yang diperiksa: klien utama atau salah satu pihak pekerjaan ini.
  if (clientId !== job.clientId && !(await prisma.jobParty.findUnique({ where: { jobId_clientId: { jobId, clientId } } }))) return { error: "Klien ini bukan pihak pekerjaan." };
  const client = await prisma.client.findUniqueOrThrow({ where: { id: clientId } });

  const text = (k: string, max: number) => String(formData.get(k) ?? "").trim().slice(0, max) || null;
  const factor = (k: string) => {
    const n = Number(formData.get(k));
    return n >= 1 && n <= 3 ? Math.round(n) : null;
  };
  const metRaw = text("metAt", 10);
  const screenedRaw = text("screenedAt", 10);
  for (const [raw, what] of [[metRaw, "Tanggal bertemu"], [screenedRaw, "Tanggal pengecekan daftar"]] as const) {
    const e = raw ? officialDateError(raw, what) : null;
    if (e) return { error: e };
  }
  const actingRaw = String(formData.get("actingFor") ?? "SENDIRI");
  const actingFor = (ACTING_FOR as readonly string[]).includes(actingRaw) ? actingRaw : "SENDIRI";
  const isPep = formData.get("isPep") === "on";
  const factors = Object.fromEntries(RISK_FACTORS.map((f) => [f.key, factor(f.key)])) as Record<(typeof RISK_FACTORS)[number]["key"], number | null>;
  const suggested = suggestRisk({ ...factors, isPep });
  const chosenRaw = String(formData.get("riskLevel") ?? "");
  let riskLevel: RiskLevel | null = (RISK_LEVELS as string[]).includes(chosenRaw) ? (chosenRaw as RiskLevel) : suggested;
  // PEP / negara berisiko tinggi tidak boleh diturunkan (Pasal 17). Selain itu tingkat boleh dinaikkan siapa pun, diturunkan hanya oleh Notaris.
  const notary = await isNotary(user.id);
  if (suggested && riskLevel && RANK[riskLevel]! < RANK[suggested]! && (isPep || factors.riskCountry === 3 || !notary)) riskLevel = suggested;
  const clearRaw = String(formData.get("screeningClear") ?? "");
  const screeningClear = clearRaw === "ya" ? true : clearRaw === "tidak" ? false : null;

  const data = {
    sourceOfFunds: text("sourceOfFunds", 200),
    sourceOfWealth: text("sourceOfWealth", 300),
    transactionPurpose: text("transactionPurpose", 300),
    transactionValue: parseMoney(formData.get("transactionValue")) || null,
    actingFor,
    beneficialOwner: actingFor === "SENDIRI" ? null : text("beneficialOwner", 300),
    beneficialOwnerId: actingFor === "SENDIRI" ? null : text("beneficialOwnerId", 60),
    isPep,
    ...factors,
    riskLevel,
    metAt: metRaw ? fromDateInput(metRaw) : null,
    metPlace: text("metPlace", 200),
    screenedAt: screenedRaw ? fromDateInput(screenedRaw) : null,
    screeningClear,
    analysis: text("analysis", 2000)
  };
  // Persetujuan Notaris hanya berlaku untuk isi yang disetujui: berubah -> disetujui ulang.
  const approving = notary && formData.get("approve") === "on" && needsNotary(data);
  const approval = approving ? { approvedAt: new Date(), approvedById: user.id } : { approvedAt: null, approvedById: null };
  const missing = missingPmpj({ ...data, approvedAt: approval.approvedAt }, client);
  const complete = missing.length === 0;
  const row = { ...data, ...approval, completedAt: complete ? new Date() : null, completedById: complete ? user.id : null };

  await prisma.pmpjCheck.upsert({ where: { jobId_clientId: { jobId, clientId } }, create: { jobId, clientId, ...row }, update: row });
  // Ringkasan terakhir ikut disimpan di data klien (dipakai laporan & formulir).
  if (data.sourceOfFunds || data.transactionPurpose || riskLevel) {
    await prisma.client.update({
      where: { id: clientId },
      data: {
        sourceOfFunds: data.sourceOfFunds ?? undefined,
        transactionPurpose: data.transactionPurpose ?? undefined,
        beneficialOwner: data.beneficialOwner ?? undefined,
        isPep,
        riskLevel: riskLevel ?? undefined,
        ...(complete ? { pmpjUpdatedAt: new Date(), pmpjUpdatedById: user.id } : {})
      }
    });
  }
  // Isi pemeriksaan tidak ditulis ke log umum (rahasia; anti tipping-off), cukup jejaknya.
  await writeAuditLog({ userId: user.id, action: "pmpj_saved", entityType: "Job", entityId: jobId, newValue: { clientId, complete, approved: approving || undefined } });
  if (needsNotary(data) && !approving && !notary) {
    await notifyJobPeople(jobId, `PMPJ ${job.jobNumber} (${client.fullName}) perlu keputusan Notaris.`, { notary: true });
  }
  revalidatePath(`/jobs/${jobId}`);
  revalidatePath(`/clients/${clientId}`);
  return { ok: complete ? "PMPJ lengkap." : "PMPJ tersimpan, belum lengkap." };
}
