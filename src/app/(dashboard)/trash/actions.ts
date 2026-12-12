"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/session";
import { writeAuditLog } from "@/lib/audit";
import { isTrashType, moveToTrash, previewTrash, purgeGroup, restoreGroup, TrashError, TRASH_LIST_HREF, canTrash, isNotary } from "@/lib/trash";
import { prisma } from "@/lib/prisma";

export interface TrashResult {
  ok?: boolean;
  error?: string;
  groupId?: string;
  label?: string;
  href?: string;
  extra?: Record<string, number>;
}

function refreshAll() {
  // Data yang dihapus bisa muncul di banyak halaman (daftar, dashboard, laporan, kalender).
  revalidatePath("/", "layout");
}

function message(e: unknown): string {
  if (e instanceof TrashError) return e.message;
  console.error("[trash]", e);
  return "Gagal memproses. Coba lagi.";
}

/** Ringkasan sebelum menghapus: apa saja yang ikut terhapus. */
export async function previewDelete(type: string, id: string): Promise<TrashResult> {
  const user = await requireUser();
  if (!isTrashType(type)) return { error: "Jenis data tidak dikenal." };
  if (!(await canTrash(user.id, type))) return { error: "Anda tidak punya izin menghapus data ini." };
  try {
    const p = await previewTrash(type, id);
    return { ok: true, label: p.label, extra: p.extra };
  } catch (e) {
    return { error: message(e) };
  }
}

export async function deleteToTrash(type: string, id: string): Promise<TrashResult> {
  const user = await requireUser();
  if (!isTrashType(type)) return { error: "Jenis data tidak dikenal." };
  try {
    const r = await moveToTrash(type, id, user.id);
    await writeAuditLog({ userId: user.id, action: "trash_moved", entityType: type, entityId: id, newValue: { groupId: r.groupId, label: r.label, count: r.count } });
    refreshAll();
    return { ok: true, groupId: r.groupId, label: r.label, href: TRASH_LIST_HREF[type] };
  } catch (e) {
    return { error: message(e) };
  }
}

export async function restoreFromTrash(groupId: string): Promise<TrashResult> {
  const user = await requireUser();
  try {
    const r = await restoreGroup(groupId, user.id);
    await writeAuditLog({ userId: user.id, action: "trash_restored", entityType: r.type, entityId: r.id, newValue: { groupId, label: r.label } });
    refreshAll();
    return { ok: true, label: r.label };
  } catch (e) {
    return { error: message(e) };
  }
}

export async function purgeFromTrash(groupId: string): Promise<TrashResult> {
  const user = await requireUser();
  try {
    const r = await purgeGroup(groupId, user.id);
    await writeAuditLog({ userId: user.id, action: "trash_purged", entityType: "TrashGroup", entityId: groupId, newValue: { label: r.label, count: r.count } });
    refreshAll();
    return { ok: true, label: r.label };
  } catch (e) {
    return { error: message(e) };
  }
}

/** Kosongkan Tempat Sampah (Notaris): hapus permanen semua grup. */
export async function emptyTrash(): Promise<TrashResult> {
  const user = await requireUser();
  if (!(await isNotary(user.id))) return { error: "Hapus permanen hanya bisa dilakukan Notaris." };
  const groups = await prisma.trashItem.findMany({ distinct: ["groupId"], select: { groupId: true } });
  const failed: string[] = [];
  for (const g of groups) {
    try {
      await purgeGroup(g.groupId, user.id);
    } catch (e) {
      failed.push(message(e));
    }
  }
  await writeAuditLog({ userId: user.id, action: "trash_emptied", entityType: "Trash", entityId: "all", newValue: { groups: groups.length, failed: failed.length } });
  refreshAll();
  return failed.length ? { error: `${failed.length} data belum bisa dihapus permanen: ${failed[0]}` } : { ok: true };
}
