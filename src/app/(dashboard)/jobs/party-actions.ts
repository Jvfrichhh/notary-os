"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/session";
import { assertPermission, PERMISSIONS } from "@/lib/permissions";
import { writeAuditLog } from "@/lib/audit";
import { createClientNotification } from "@/lib/clientNotifications";
import type { PopupFormState } from "@/components/popup/PopupForm";

const roleOf = (fd: FormData) => String(fd.get("role") ?? "").trim().replace(/\s+/g, " ").slice(0, 60) || null;

/** Pihak yang baru diberi akses portal mendapat pemberitahuan di portalnya. */
async function tellParty(clientId: string, jobId: string, jobNumber: string) {
  await createClientNotification({ clientId, type: "info", message: `Anda dapat memantau progres pekerjaan ${jobNumber} di portal.`, relatedEntityType: "Job", relatedEntityId: jobId });
}

function refresh(jobId: string, clientIds: string[]) {
  revalidatePath(`/jobs/${jobId}`);
  for (const id of clientIds) revalidatePath(`/clients/${id}`);
}

/** Tambahkan klien yang sudah terdaftar sebagai pihak pekerjaan ini. */
export async function addJobParty(jobId: string, _prev: PopupFormState, fd: FormData): Promise<PopupFormState> {
  const user = await requireUser();
  await assertPermission(user.id, PERMISSIONS.EDIT_JOBS);
  const clientId = String(fd.get("clientId") ?? "");
  if (!clientId) return { error: "Pilih klien dulu dari hasil pencarian." };
  const job = await prisma.job.findUnique({ where: { id: jobId }, select: { clientId: true, recordStatus: true, jobNumber: true } });
  if (!job || job.recordStatus === "TRASHED") return { error: "Pekerjaan tidak ditemukan." };
  if (job.clientId === clientId) return { error: "Klien ini sudah menjadi klien utama pekerjaan." };
  const client = await prisma.client.findUnique({ where: { id: clientId }, select: { fullName: true, status: true } });
  if (!client || client.status === "TRASHED") return { error: "Klien tidak ditemukan." };
  const exists = await prisma.jobParty.findUnique({ where: { jobId_clientId: { jobId, clientId } } });
  if (exists) return { error: `${client.fullName} sudah ada di pekerjaan ini.` };
  const party = await prisma.jobParty.create({
    data: { jobId, clientId, role: roleOf(fd), portalAccess: fd.get("portalAccess") === "on", createdById: user.id }
  });
  await writeAuditLog({ userId: user.id, action: "job_party_added", entityType: "Job", entityId: jobId, newValue: { clientId, name: client.fullName, role: party.role, portalAccess: party.portalAccess } });
  if (party.portalAccess) await tellParty(clientId, jobId, job.jobNumber);
  refresh(jobId, [clientId]);
  return { ok: `${client.fullName} ditambahkan ke ${job.jobNumber}.` };
}

/** Ubah peran / izin portal satu pihak. */
export async function updateJobParty(partyId: string, _prev: PopupFormState, fd: FormData): Promise<PopupFormState> {
  const user = await requireUser();
  await assertPermission(user.id, PERMISSIONS.EDIT_JOBS);
  const before = await prisma.jobParty.findUnique({ where: { id: partyId }, include: { client: { select: { fullName: true } } } });
  if (!before) return { error: "Pihak tidak ditemukan." };
  const data = { role: roleOf(fd), portalAccess: fd.get("portalAccess") === "on" };
  await prisma.jobParty.update({ where: { id: partyId }, data });
  await writeAuditLog({ userId: user.id, action: "job_party_updated", entityType: "Job", entityId: before.jobId, previousValue: { clientId: before.clientId, role: before.role, portalAccess: before.portalAccess }, newValue: { clientId: before.clientId, name: before.client.fullName, ...data } });
  if (data.portalAccess && !before.portalAccess) {
    const job = await prisma.job.findUnique({ where: { id: before.jobId }, select: { jobNumber: true } });
    if (job) await tellParty(before.clientId, before.jobId, job.jobNumber);
  }
  refresh(before.jobId, [before.clientId]);
  return { ok: "Perubahan tersimpan." };
}

/** Keluarkan pihak dari pekerjaan (data kliennya tetap ada). */
export async function removeJobParty(partyId: string) {
  const user = await requireUser();
  await assertPermission(user.id, PERMISSIONS.EDIT_JOBS);
  const p = await prisma.jobParty.findUnique({ where: { id: partyId }, include: { client: { select: { fullName: true } } } });
  if (!p) return;
  await prisma.jobParty.delete({ where: { id: partyId } });
  await writeAuditLog({ userId: user.id, action: "job_party_removed", entityType: "Job", entityId: p.jobId, previousValue: { clientId: p.clientId, role: p.role, portalAccess: p.portalAccess }, newValue: { name: p.client.fullName } });
  refresh(p.jobId, [p.clientId]);
}

/** Peran klien utama (mis. Pembeli). */
export async function setMainClientRole(jobId: string, _prev: PopupFormState, fd: FormData): Promise<PopupFormState> {
  const user = await requireUser();
  await assertPermission(user.id, PERMISSIONS.EDIT_JOBS);
  const job = await prisma.job.findUnique({ where: { id: jobId }, select: { clientId: true, clientRole: true } });
  if (!job) return { error: "Pekerjaan tidak ditemukan." };
  const role = roleOf(fd);
  await prisma.job.update({ where: { id: jobId }, data: { clientRole: role } });
  await writeAuditLog({ userId: user.id, action: "job_updated", entityType: "Job", entityId: jobId, previousValue: { clientRole: job.clientRole }, newValue: { clientRole: role } });
  refresh(jobId, [job.clientId]);
  return { ok: "Peran tersimpan." };
}
