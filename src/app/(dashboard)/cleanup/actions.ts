"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { isNotary } from "@/lib/trash";
import { fromDateInput, getJakartaToday } from "@/lib/format";

/**
 * Rapikan Data (khusus Notaris): aksi massal untuk pekerjaan & data klien lama.
 * Perubahan status massal TIDAK mengirim pemberitahuan ke klien/staf (supaya tidak membanjiri
 * portal klien), tapi setiap perubahan dicatat di log audit per pekerjaan.
 */
export interface CleanupResult {
  ok?: string;
  error?: string;
}

const MAX = 500;

async function notaryOnly() {
  const user = await requireUser();
  if (!(await isNotary(user.id))) throw new Error("Hanya Notaris.");
  return user;
}

function ids(list: string[]): string[] {
  return [...new Set(list.filter((x) => typeof x === "string" && x.length > 5))].slice(0, MAX);
}

export async function bulkUpdateJobs(
  jobIds: string[],
  action: { kind: "complete"; date: string } | { kind: "cancel" } | { kind: "pic"; userId: string } | { kind: "deadline"; date: string } | { kind: "start" }
): Promise<CleanupResult> {
  let user;
  try {
    user = await notaryOnly();
  } catch {
    return { error: "Rapikan Data hanya untuk Notaris." };
  }
  const list = ids(jobIds);
  if (!list.length) return { error: "Pilih pekerjaan dulu." };
  const jobs = await prisma.job.findMany({ where: { id: { in: list }, recordStatus: "ACTIVE" }, select: { id: true, status: true, picId: true, deadline: true } });
  if (!jobs.length) return { error: "Pekerjaan tidak ditemukan." };

  const day = fromDateInput;

  let data: Record<string, unknown>;
  let label: string;
  switch (action.kind) {
    case "complete": {
      const d = day(action.date);
      if (!d) return { error: "Tanggal selesai tidak valid." };
      if (d > getJakartaToday()) return { error: "Tanggal selesai belum terjadi." };
      data = { status: "COMPLETED", completionDate: d };
      label = "ditandai selesai";
      break;
    }
    case "cancel":
      data = { status: "CANCELLED" };
      label = "dibatalkan";
      break;
    case "start":
      data = { status: "IN_PROGRESS", completionDate: null };
      label = "dikembalikan ke Diproses";
      break;
    case "pic": {
      const u = await prisma.user.findFirst({ where: { id: action.userId, isActive: true }, select: { id: true, name: true } });
      if (!u) return { error: "Pilih PIC yang masih aktif." };
      data = { picId: u.id };
      label = `PIC diisi ${u.name}`;
      break;
    }
    case "deadline": {
      const d = day(action.date);
      if (!d) return { error: "Tanggal tenggat tidak valid." };
      data = { deadline: d };
      label = "tenggat diisi";
      break;
    }
  }

  await prisma.job.updateMany({ where: { id: { in: jobs.map((j) => j.id) } }, data });
  if (action.kind === "pic") {
    // Sama seperti mengganti PIC satu per satu: tugas yang belum selesai ikut pindah, pekerjaan di Masuk mulai berjalan.
    const lama = [...new Set(jobs.map((j) => j.picId).filter((x): x is string => !!x && x !== action.userId))];
    for (const picId of [null, ...lama])
      await prisma.jobTask.updateMany({
        where: { jobId: { in: jobs.filter((j) => picId === null || j.picId === picId).map((j) => j.id) }, status: { not: "DONE" }, assignedTo: picId },
        data: { assignedTo: action.userId }
      });
    await prisma.job.updateMany({ where: { id: { in: jobs.filter((j) => j.status === "INBOX").map((j) => j.id) } }, data: { status: "IN_PROGRESS" } });
  }
  await prisma.auditLog.createMany({
    data: jobs.map((j) => ({
      userId: user.id,
      action: "job_bulk_cleanup",
      entityType: "Job",
      entityId: j.id,
      previousValue: { status: j.status, picId: j.picId, deadline: j.deadline?.toISOString() ?? null } as never,
      newValue: { ...data, via: "Rapikan Data" } as never
    }))
  });
  revalidatePath("/", "layout");
  return { ok: `${jobs.length} pekerjaan ${label}.` };
}

/** Simpan nomor HP beberapa klien sekaligus (yang diubah saja). */
export async function savePhones(entries: { id: string; phone: string }[]): Promise<CleanupResult> {
  let user;
  try {
    user = await notaryOnly();
  } catch {
    return { error: "Rapikan Data hanya untuk Notaris." };
  }
  const clean = entries
    .slice(0, MAX)
    .map((e) => ({ id: e.id, phone: String(e.phone ?? "").trim() }))
    .filter((e) => e.phone);
  const bad = clean.find((e) => !/^[+()\d][\d\s\-().]{6,20}$/.test(e.phone));
  if (bad) return { error: `Nomor "${bad.phone}" tidak valid.` };
  // updateMany: klien yang sudah terhapus dilewati, bukan menggagalkan sisanya.
  let saved = 0;
  for (const e of clean) saved += (await prisma.client.updateMany({ where: { id: e.id }, data: { phone: e.phone } })).count;
  if (clean.length)
    await prisma.auditLog.createMany({
      data: clean.map((e) => ({ userId: user.id, action: "client_phone_cleanup", entityType: "Client", entityId: e.id, newValue: { phone: "diperbarui" } as never }))
    });
  revalidatePath("/cleanup");
  revalidatePath("/clients");
  return { ok: `${saved} nomor HP tersimpan.` };
}
