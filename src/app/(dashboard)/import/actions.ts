"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/session";
import { assertPermission, PERMISSIONS } from "@/lib/permissions";
import { writeAuditLog } from "@/lib/audit";
import { importWordDeed, runImport, undoImport, type ImportKind, type Row, type RowResult, type WordDeedMeta } from "@/lib/legacyImport";
import { isNotary } from "@/lib/trash";

const KINDS: ImportKind[] = ["client", "akta", "ppat", "legalisasi", "waarmerking", "wasiat"];

export interface ImportResponse {
  results?: RowResult[];
  batchId?: string | null;
  error?: string;
}

/** Periksa (simpan=false) atau simpan baris tabel impor. Maksimal 300 baris sekali kirim. */
export async function importRows(kind: string, rows: Row[], simpan: boolean): Promise<ImportResponse> {
  const user = await requireUser();
  await assertPermission(user.id, PERMISSIONS.EDIT_MINUTA);
  if (!KINDS.includes(kind as ImportKind)) return { error: "Jenis data tidak dikenal." };
  if (rows.length > 300) return { error: "Maksimal 300 baris sekali simpan." };
  const r = await runImport(kind as ImportKind, rows, simpan, user.id);
  if (simpan && r.batchId) {
    await writeAuditLog({ userId: user.id, action: "legacy_import", entityType: "LegacyImport", entityId: r.batchId, newValue: { kind, rows: rows.length, ok: r.results.filter((x) => x.status === "ok").length } });
    revalidatePath("/", "layout");
  }
  return r;
}

/** Simpan satu file Word akta lama (dikirim satu per satu dari browser). */
export async function importWordFile(formData: FormData): Promise<RowResult & { batchId?: string }> {
  const user = await requireUser();
  await assertPermission(user.id, PERMISSIONS.EDIT_MINUTA);
  const file = formData.get("file");
  if (!(file instanceof File) || !file.name.toLowerCase().endsWith(".docx")) return { status: "error", message: "File harus .docx." };
  if (file.size > 8 * 1024 * 1024) return { status: "error", message: "File lebih dari 8 MB." };
  const buf = Buffer.from(await file.arrayBuffer());
  if (!(buf[0] === 0x50 && buf[1] === 0x4b)) return { status: "error", message: "File bukan .docx yang valid." };
  const meta: WordDeedMeta = {
    nomor: String(formData.get("nomor") ?? ""),
    tanggal: String(formData.get("tanggal") ?? ""),
    jenis: String(formData.get("jenis") ?? ""),
    penghadap: String(formData.get("penghadap") ?? ""),
    variant: formData.get("variant") === "salinan" ? "salinan" : "minuta"
  };
  const created: { type: string; id: string }[] = [];
  let res: RowResult;
  try {
    res = await importWordDeed({ name: file.name, buffer: buf }, meta, user.id, created);
  } catch (e) {
    console.error("[impor word]", e);
    res = { status: "error", message: "Gagal menyimpan file ini. Coba lagi." };
  }
  let batchId: string | undefined;
  const existing = String(formData.get("batchId") ?? "");
  if (created.length) {
    if (existing) {
      const b = await prisma.legacyImport.findUnique({ where: { id: existing } });
      if (b && b.createdById === user.id && !b.undoneAt) {
        await prisma.legacyImport.update({ where: { id: existing }, data: { items: [...(b.items as object[]), ...created] as never, count: b.count + 1 } });
        batchId = existing;
      }
    }
    if (!batchId) batchId = (await prisma.legacyImport.create({ data: { kind: "word", items: created as never, count: 1, createdById: user.id } })).id;
  }
  revalidatePath("/archive");
  return { ...res, batchId };
}

export async function undoBatch(batchId: string): Promise<{ ok?: string; error?: string }> {
  const user = await requireUser();
  const b = await prisma.legacyImport.findUnique({ where: { id: batchId }, select: { createdById: true, undoneAt: true } });
  if (!b) return { error: "Batch tidak ditemukan." };
  if (b.createdById !== user.id && !(await isNotary(user.id))) return { error: "Hanya pembuat batch atau Notaris yang bisa membatalkan." };
  const r = await undoImport(batchId);
  await writeAuditLog({ userId: user.id, action: "legacy_import_undone", entityType: "LegacyImport", entityId: batchId, newValue: r });
  revalidatePath("/", "layout");
  return { ok: `Batch dibatalkan: ${r.removed} data dihapus${r.kept ? `, ${r.kept} dibiarkan karena sudah dipakai data lain` : ""}.` };
}
