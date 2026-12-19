import { randomUUID } from "crypto";
import { prisma } from "@/lib/prisma";
import { getFileStorage } from "@/lib/storage";
import { userHasPermission, PERMISSIONS } from "@/lib/permissions";

/**
 * Tempat Sampah.
 *  - "Hapus" memindahkan data ke Tempat Sampah: status data diset TRASHED (hilang dari daftar,
 *    pencarian, laporan) dan dicatat di trash_items. Data yang menempel ikut dipindahkan dalam
 *    satu grup (mis. klien dobel + pekerjaan + dokumennya), sehingga dipulihkan bersama.
 *  - Data yang sudah menjadi catatan resmi tidak bisa dihapus lewat induknya (klien yang sudah
 *    punya akta, pekerjaan yang aktanya sudah bernomor, tagihan yang sudah ada kuitansi): pesan
 *    menjelaskan apa yang harus dibereskan dulu.
 *  - "Hapus permanen" hanya Notaris: data dan file-nya dihapus dari database & penyimpanan.
 */

export type TrashType =
  | "client"
  | "job"
  | "document"
  | "payment"
  | "appointment"
  | "legalisasi"
  | "waarmerking"
  | "wasiat"
  | "deed"
  | "minuta"
  | "salinan"
  | "grosse"
  | "kutipan"
  | "repertorium"
  | "ppatDeed";

export const TRASH_TYPE_LABEL: Record<TrashType, string> = {
  client: "Klien",
  job: "Pekerjaan",
  document: "Dokumen",
  payment: "Tagihan",
  appointment: "Jadwal",
  legalisasi: "Legalisasi",
  waarmerking: "Waarmerking",
  wasiat: "Wasiat",
  deed: "Akta",
  minuta: "Minuta",
  salinan: "Salinan",
  grosse: "Grosse",
  kutipan: "Kutipan",
  repertorium: "Repertorium",
  ppatDeed: "Akta PPAT"
};

/** Izin yang dibutuhkan untuk memindahkan data ke Tempat Sampah. */
const TRASH_PERMISSION: Record<TrashType, string> = {
  client: PERMISSIONS.DELETE_CLIENTS,
  job: PERMISSIONS.DELETE_JOBS,
  document: PERMISSIONS.DELETE_DOCUMENTS,
  payment: PERMISSIONS.EDIT_FINANCE,
  appointment: PERMISSIONS.EDIT_JOBS,
  legalisasi: PERMISSIONS.EDIT_LEGALISASI,
  waarmerking: PERMISSIONS.EDIT_WAARMERKING,
  wasiat: PERMISSIONS.EDIT_WASIAT,
  deed: PERMISSIONS.EDIT_MINUTA,
  minuta: PERMISSIONS.EDIT_MINUTA,
  salinan: PERMISSIONS.EDIT_MINUTA,
  grosse: PERMISSIONS.EDIT_MINUTA,
  kutipan: PERMISSIONS.EDIT_MINUTA,
  repertorium: PERMISSIONS.EDIT_REPERTORIUM,
  ppatDeed: PERMISSIONS.EDIT_REPERTORIUM
};

/** Halaman daftar tujuan setelah data dihapus. */
export const TRASH_LIST_HREF: Record<TrashType, string> = {
  client: "/clients",
  job: "/jobs",
  document: "/documents",
  payment: "/payments",
  appointment: "/calendar",
  legalisasi: "/legalisasi",
  waarmerking: "/waarmerking",
  wasiat: "/wasiat",
  deed: "/archive",
  minuta: "/archive",
  salinan: "/archive",
  grosse: "/archive",
  kutipan: "/archive",
  repertorium: "/notary-record",
  ppatDeed: "/ppat"
};

export function isTrashType(v: unknown): v is TrashType {
  return typeof v === "string" && v in TRASH_TYPE_LABEL;
}

export class TrashError extends Error {}

/**
 * Catatan resmi bernomor (akta, minuta, buku legalisasi/waarmerking, wasiat,
 * repertorium, akta PPAT) hanya boleh dipindah ke Tempat Sampah oleh Notaris,
 * walaupun staf punya izin mengedit catatan tersebut.
 */
export const NOTARY_ONLY_TRASH: ReadonlySet<TrashType> = new Set<TrashType>([
  "deed", "minuta", "salinan", "grosse", "kutipan", "legalisasi", "waarmerking", "wasiat", "repertorium", "ppatDeed"
]);

export async function canTrash(userId: string, type: TrashType) {
  if (NOTARY_ONLY_TRASH.has(type) && !(await isNotary(userId))) return false;
  return userHasPermission(userId, TRASH_PERMISSION[type]);
}

/** Hanya Notaris (peran NOTARY) yang boleh menghapus permanen. Dicek dari database, bukan sesi. */
export async function isNotary(userId: string): Promise<boolean> {
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { isActive: true, role: { select: { name: true } } } });
  return !!u?.isActive && u.role.name === "NOTARY";
}

type Row = { type: TrashType; id: string; label: string; detail?: string | null; prev: string; root?: boolean };

const fmtDate = (d: Date | null | undefined) => (d ? d.toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Jakarta" }) : "");

/** Tulis status (status / recordStatus) untuk satu data. */
async function setStatus(type: TrashType, id: string, status: "ACTIVE" | "ARCHIVED" | "TRASHED") {
  const s = status as never;
  switch (type) {
    case "client":
      return prisma.client.update({ where: { id }, data: { status: s } });
    case "document":
      return prisma.document.update({ where: { id }, data: { status: s } });
    case "job":
      return prisma.job.update({ where: { id }, data: { recordStatus: s } });
    case "payment":
      return prisma.payment.update({ where: { id }, data: { recordStatus: s } });
    case "appointment":
      return prisma.appointment.update({ where: { id }, data: { recordStatus: s } });
    case "legalisasi":
      return prisma.legalisasi.update({ where: { id }, data: { recordStatus: s } });
    case "waarmerking":
      return prisma.waarmerking.update({ where: { id }, data: { recordStatus: s } });
    case "wasiat":
      return prisma.wasiat.update({ where: { id }, data: { recordStatus: s } });
    case "deed":
      return prisma.deed.update({ where: { id }, data: { recordStatus: s } });
    case "minuta":
      return prisma.minuta.update({ where: { id }, data: { recordStatus: s } });
    case "salinan":
      return prisma.salinan.update({ where: { id }, data: { recordStatus: s } });
    case "grosse":
      return prisma.grosse.update({ where: { id }, data: { recordStatus: s } });
    case "kutipan":
      return prisma.kutipan.update({ where: { id }, data: { recordStatus: s } });
    case "repertorium":
      return prisma.repertorium.update({ where: { id }, data: { recordStatus: s } });
    case "ppatDeed":
      return prisma.ppatDeed.update({ where: { id }, data: { recordStatus: s } });
  }
}

const notTrashed = { not: "TRASHED" as const };

async function documentsOf(where: { jobId?: string; clientId?: string }): Promise<Row[]> {
  const docs = await prisma.document.findMany({ where: { ...where, status: notTrashed }, select: { id: true, fileName: true, status: true } });
  return docs.map((d) => ({ type: "document", id: d.id, label: d.fileName, prev: d.status }));
}

async function paymentsOf(where: { jobId?: string; clientId?: string }): Promise<Row[]> {
  const pays = await prisma.payment.findMany({
    where: { ...where, recordStatus: notTrashed },
    select: { id: true, invoiceNumber: true, recordStatus: true, receipts: { where: { voidedAt: null }, select: { id: true } } }
  });
  if (pays.some((p) => p.receipts.length)) throw new TrashError("Masih ada tagihan dengan kuitansi yang sah. Batalkan kuitansinya dulu di halaman Pembayaran.");
  if (pays.length && (await prisma.titipanEntry.count({ where: { paymentId: { in: pays.map((p) => p.id) }, voidedAt: null } })))
    throw new TrashError("Masih ada tagihan dengan catatan Buku Titipan. Batalkan catatan titipannya dulu.");
  return pays.map((p) => ({ type: "payment", id: p.id, label: p.invoiceNumber ?? "Tagihan", prev: p.recordStatus }));
}

async function appointmentsOf(where: { jobId?: string; clientId?: string }): Promise<Row[]> {
  const rows = await prisma.appointment.findMany({ where: { ...where, recordStatus: notTrashed }, select: { id: true, title: true, date: true, recordStatus: true } });
  return rows.map((a) => ({ type: "appointment", id: a.id, label: a.title, detail: fmtDate(a.date), prev: a.recordStatus }));
}

/** Kumpulkan data yang dihapus + yang ikut terhapus. Melempar TrashError bila tidak boleh. */
async function collect(type: TrashType, id: string): Promise<Row[]> {
  switch (type) {
    case "client": {
      const c = await prisma.client.findUnique({
        where: { id },
        select: {
          id: true,
          fullName: true,
          clientNumber: true,
          status: true,
          _count: {
            select: {
              deeds: { where: { recordStatus: notTrashed } },
              ppatDeeds: { where: { recordStatus: notTrashed } },
              wasiat: { where: { recordStatus: notTrashed } },
              legalisasi: { where: { recordStatus: notTrashed } },
              waarmerking: { where: { recordStatus: notTrashed } },
              repertoriums: { where: { recordStatus: notTrashed } }
            }
          }
        }
      });
      if (!c || c.status === "TRASHED") throw new TrashError("Klien tidak ditemukan.");
      const k = c._count;
      if (k.deeds + k.ppatDeeds + k.wasiat + k.legalisasi + k.waarmerking + k.repertoriums > 0)
        throw new TrashError("Klien ini sudah punya akta / catatan resmi (akta, akta PPAT, wasiat, legalisasi, waarmerking, atau repertorium), jadi tidak bisa dihapus. Bila kliennya dobel, pindahkan dulu catatannya ke klien yang benar.");
      const jobs = await prisma.job.findMany({ where: { clientId: id, recordStatus: notTrashed }, select: { id: true } });
      const rows: Row[] = [{ type: "client", id: c.id, label: c.fullName, detail: c.clientNumber, prev: c.status, root: true }];
      for (const j of jobs) rows.push(...(await collect("job", j.id)).map((r) => ({ ...r, root: false })));
      const have = new Set(rows.map((r) => `${r.type}:${r.id}`));
      for (const r of [...(await documentsOf({ clientId: id })), ...(await paymentsOf({ clientId: id })), ...(await appointmentsOf({ clientId: id }))])
        if (!have.has(`${r.type}:${r.id}`)) rows.push(r);
      return rows;
    }
    case "job": {
      const j = await prisma.job.findUnique({
        where: { id },
        select: {
          id: true,
          jobNumber: true,
          recordStatus: true,
          client: { select: { fullName: true } },
          serviceType: { select: { name: true } },
          _count: { select: { deeds: { where: { recordStatus: notTrashed } }, ppatDeeds: { where: { recordStatus: notTrashed } }, wasiat: { where: { recordStatus: notTrashed } } } }
        }
      });
      if (!j || j.recordStatus === "TRASHED") throw new TrashError("Pekerjaan tidak ditemukan.");
      if (j._count.deeds + j._count.ppatDeeds + j._count.wasiat > 0)
        throw new TrashError("Pekerjaan ini sudah punya akta bernomor (akta, akta PPAT, atau wasiat), jadi tidak bisa dihapus. Batalkan pekerjaannya saja, atau hapus aktanya dulu dari Lemari Arsip.");
      return [
        { type: "job", id: j.id, label: `${j.serviceType?.name ?? "Pekerjaan"} — ${j.client.fullName}`, detail: j.jobNumber, prev: j.recordStatus, root: true },
        ...(await documentsOf({ jobId: id })),
        ...(await paymentsOf({ jobId: id })),
        ...(await appointmentsOf({ jobId: id }))
      ];
    }
    case "document": {
      const d = await prisma.document.findUnique({ where: { id }, select: { id: true, fileName: true, status: true, client: { select: { fullName: true } } } });
      if (!d || d.status === "TRASHED") throw new TrashError("Dokumen tidak ditemukan.");
      return [{ type: "document", id, label: d.fileName, detail: d.client?.fullName, prev: d.status, root: true }];
    }
    case "payment": {
      const p = await prisma.payment.findUnique({
        where: { id },
        select: { id: true, invoiceNumber: true, recordStatus: true, client: { select: { fullName: true } }, receipts: { where: { voidedAt: null }, select: { id: true } } }
      });
      if (!p || p.recordStatus === "TRASHED") throw new TrashError("Tagihan tidak ditemukan.");
      if (p.receipts.length) throw new TrashError("Tagihan ini sudah punya kuitansi yang sah. Batalkan kuitansinya dulu (nomor kuitansi tidak boleh hilang begitu saja).");
      if (await prisma.titipanEntry.count({ where: { paymentId: id, voidedAt: null } }))
        throw new TrashError("Tagihan ini punya catatan di Buku Titipan. Batalkan catatan titipannya dulu.");
      return [{ type: "payment", id, label: p.invoiceNumber ?? "Tagihan", detail: p.client.fullName, prev: p.recordStatus, root: true }];
    }
    case "appointment": {
      const a = await prisma.appointment.findUnique({ where: { id }, select: { id: true, title: true, date: true, recordStatus: true } });
      if (!a || a.recordStatus === "TRASHED") throw new TrashError("Jadwal tidak ditemukan.");
      return [{ type: "appointment", id, label: a.title, detail: fmtDate(a.date), prev: a.recordStatus, root: true }];
    }
    case "legalisasi":
    case "waarmerking": {
      const r =
        type === "legalisasi"
          ? await prisma.legalisasi.findUnique({ where: { id }, select: { number: true, recordStatus: true, client: { select: { fullName: true } } } })
          : await prisma.waarmerking.findUnique({ where: { id }, select: { number: true, recordStatus: true, client: { select: { fullName: true } } } });
      if (!r || r.recordStatus === "TRASHED") throw new TrashError("Data tidak ditemukan.");
      return [{ type, id, label: `${TRASH_TYPE_LABEL[type]} ${r.number}`, detail: r.client.fullName, prev: r.recordStatus, root: true }];
    }
    case "wasiat": {
      const w = await prisma.wasiat.findUnique({ where: { id }, select: { deedNumber: true, recordStatus: true, client: { select: { fullName: true } } } });
      if (!w || w.recordStatus === "TRASHED") throw new TrashError("Wasiat tidak ditemukan.");
      return [{ type, id, label: `Wasiat ${w.deedNumber ?? ""}`.trim(), detail: w.client.fullName, prev: w.recordStatus, root: true }];
    }
    case "deed": {
      const d = await prisma.deed.findUnique({
        where: { id },
        select: {
          deedNumber: true,
          deedType: true,
          recordStatus: true,
          client: { select: { fullName: true } },
          minuta: { where: { recordStatus: notTrashed }, select: { id: true, recordStatus: true } },
          salinan: { where: { recordStatus: notTrashed }, select: { id: true, recordStatus: true } },
          grosse: { where: { recordStatus: notTrashed }, select: { id: true, recordStatus: true } },
          kutipan: { where: { recordStatus: notTrashed }, select: { id: true, recordStatus: true } },
          repertorium: { select: { id: true, recordStatus: true } }
        }
      });
      if (!d || d.recordStatus === "TRASHED") throw new TrashError("Akta tidak ditemukan.");
      const rows: Row[] = [{ type: "deed", id, label: `Akta No. ${d.deedNumber} — ${d.deedType}`, detail: d.client.fullName, prev: d.recordStatus, root: true }];
      for (const m of d.minuta) rows.push({ type: "minuta", id: m.id, label: `Minuta akta ${d.deedNumber}`, prev: m.recordStatus });
      for (const m of d.salinan) rows.push({ type: "salinan", id: m.id, label: `Salinan akta ${d.deedNumber}`, prev: m.recordStatus });
      for (const m of d.grosse) rows.push({ type: "grosse", id: m.id, label: `Grosse akta ${d.deedNumber}`, prev: m.recordStatus });
      for (const m of d.kutipan) rows.push({ type: "kutipan", id: m.id, label: `Kutipan akta ${d.deedNumber}`, prev: m.recordStatus });
      if (d.repertorium && d.repertorium.recordStatus !== "TRASHED")
        rows.push({ type: "repertorium", id: d.repertorium.id, label: `Repertorium akta ${d.deedNumber}`, prev: d.repertorium.recordStatus });
      return rows;
    }
    case "minuta":
    case "salinan":
    case "grosse":
    case "kutipan": {
      const sel = { select: { recordStatus: true, deed: { select: { deedNumber: true } } }, where: { id } };
      const r =
        type === "minuta"
          ? await prisma.minuta.findUnique(sel)
          : type === "salinan"
            ? await prisma.salinan.findUnique(sel)
            : type === "grosse"
              ? await prisma.grosse.findUnique(sel)
              : await prisma.kutipan.findUnique(sel);
      if (!r || r.recordStatus === "TRASHED") throw new TrashError("Data tidak ditemukan.");
      return [{ type, id, label: `${TRASH_TYPE_LABEL[type]} akta ${r.deed.deedNumber}`, prev: r.recordStatus, root: true }];
    }
    case "repertorium": {
      const r = await prisma.repertorium.findUnique({ where: { id }, select: { sequenceNumber: true, year: true, appearerName: true, recordStatus: true } });
      if (!r || r.recordStatus === "TRASHED") throw new TrashError("Data tidak ditemukan.");
      return [{ type, id, label: `Repertorium ${r.sequenceNumber}/${r.year}`, detail: r.appearerName, prev: r.recordStatus, root: true }];
    }
    case "ppatDeed": {
      const p = await prisma.ppatDeed.findUnique({ where: { id }, select: { deedNumber: true, deedType: true, recordStatus: true, partyFrom: true, partyTo: true } });
      if (!p || p.recordStatus === "TRASHED") throw new TrashError("Akta PPAT tidak ditemukan.");
      return [{ type, id, label: `${p.deedType} No. ${p.deedNumber}`, detail: `${p.partyFrom} → ${p.partyTo}`, prev: p.recordStatus, root: true }];
    }
  }
}

/** Ringkasan sebelum menghapus (dipakai dialog konfirmasi). */
export async function previewTrash(type: TrashType, id: string) {
  const rows = await collect(type, id);
  const extra: Record<string, number> = {};
  for (const r of rows) if (!r.root) extra[TRASH_TYPE_LABEL[r.type]] = (extra[TRASH_TYPE_LABEL[r.type]] ?? 0) + 1;
  return { label: rows.find((r) => r.root)?.label ?? "", extra };
}

/** Pindahkan ke Tempat Sampah. Mengembalikan groupId. */
export async function moveToTrash(type: TrashType, id: string, userId: string): Promise<{ groupId: string; count: number; label: string }> {
  if (!(await canTrash(userId, type))) throw new TrashError("Anda tidak punya izin menghapus data ini.");
  const rows = await collect(type, id);
  const groupId = randomUUID();
  await prisma.$transaction(async (tx) => {
    for (const r of rows) {
      await tx.trashItem.create({
        data: { groupId, entityType: r.type, entityId: r.id, label: r.label.slice(0, 300), detail: r.detail?.slice(0, 300) ?? null, prevStatus: r.prev, isRoot: !!r.root, trashedById: userId }
      });
    }
  });
  // Status diubah setelah dicatat (bila gagal di tengah, item tetap bisa dipulihkan dari Tempat Sampah).
  for (const r of rows) await setStatus(r.type, r.id, "TRASHED");
  return { groupId, count: rows.length, label: rows.find((r) => r.root)?.label ?? "" };
}

/** Pulihkan satu grup. Ditolak bila induknya (klien / akta) masih di Tempat Sampah di grup lain. */
export async function restoreGroup(groupId: string, userId: string) {
  const items = await prisma.trashItem.findMany({ where: { groupId } });
  if (!items.length) throw new TrashError("Data sudah tidak ada di Tempat Sampah.");
  const root = items.find((i) => i.isRoot) ?? items[0]!;
  if (!(await canTrash(userId, root.entityType as TrashType))) throw new TrashError("Anda tidak punya izin memulihkan data ini.");
  if (root.entityType === "job" || root.entityType === "document" || root.entityType === "payment" || root.entityType === "appointment") {
    const ref =
      root.entityType === "job"
        ? await prisma.job.findUnique({ where: { id: root.entityId }, select: { client: { select: { status: true, fullName: true } } } })
        : root.entityType === "document"
          ? await prisma.document.findUnique({ where: { id: root.entityId }, select: { client: { select: { status: true, fullName: true } } } })
          : root.entityType === "payment"
            ? await prisma.payment.findUnique({ where: { id: root.entityId }, select: { client: { select: { status: true, fullName: true } } } })
            : await prisma.appointment.findUnique({ where: { id: root.entityId }, select: { client: { select: { status: true, fullName: true } } } });
    if (ref?.client?.status === "TRASHED") throw new TrashError(`Kliennya (${ref.client.fullName}) juga ada di Tempat Sampah. Pulihkan kliennya dulu.`);
  }
  for (const i of items) {
    const prev = i.prevStatus === "ARCHIVED" ? "ARCHIVED" : "ACTIVE";
    try {
      await setStatus(i.entityType as TrashType, i.entityId, prev);
    } catch {
      // Data sudah tidak ada: lewati.
    }
  }
  await prisma.trashItem.deleteMany({ where: { groupId } });
  return { label: root.label, type: root.entityType as TrashType, id: root.entityId };
}

/** Urutan hapus permanen: anak dulu, induk terakhir. */
const PURGE_ORDER: TrashType[] = ["appointment", "payment", "minuta", "salinan", "grosse", "kutipan", "repertorium", "document", "deed", "ppatDeed", "wasiat", "legalisasi", "waarmerking", "job", "client"];

async function purgeOne(type: TrashType, id: string, storageKeys: string[]) {
  switch (type) {
    case "appointment":
      return prisma.appointment.delete({ where: { id } });
    case "payment":
      await prisma.paymentRefund.deleteMany({ where: { paymentId: id } });
      await prisma.titipanEntry.deleteMany({ where: { paymentId: id } });
      return prisma.payment.delete({ where: { id } });
    case "minuta":
      return prisma.minuta.delete({ where: { id } });
    case "salinan":
      return prisma.salinan.delete({ where: { id } });
    case "grosse":
      return prisma.grosse.delete({ where: { id } });
    case "kutipan":
      return prisma.kutipan.delete({ where: { id } });
    case "repertorium":
      await prisma.minuta.updateMany({ where: { repertoriumId: id }, data: { repertoriumId: null } });
      return prisma.repertorium.delete({ where: { id } });
    case "document": {
      const d = await prisma.document.findUnique({ where: { id }, select: { storageKey: true, versions: { select: { storageKey: true } } } });
      if (d) storageKeys.push(d.storageKey, ...d.versions.map((v) => v.storageKey));
      return prisma.document.delete({ where: { id } });
    }
    case "deed":
      await prisma.deedCorrection.deleteMany({ where: { deedId: id } });
      // Anak akta yang tidak ikut di Tempat Sampah (mis. sudah diarsipkan) ikut dihapus.
      await prisma.minuta.deleteMany({ where: { deedId: id } });
      await prisma.salinan.deleteMany({ where: { deedId: id } });
      await prisma.grosse.deleteMany({ where: { deedId: id } });
      await prisma.kutipan.deleteMany({ where: { deedId: id } });
      await prisma.repertorium.deleteMany({ where: { deedId: id } });
      return prisma.deed.delete({ where: { id } });
    case "ppatDeed":
      return prisma.ppatDeed.delete({ where: { id } });
    case "wasiat":
      return prisma.wasiat.delete({ where: { id } });
    case "legalisasi":
      return prisma.legalisasi.delete({ where: { id } });
    case "waarmerking":
      return prisma.waarmerking.delete({ where: { id } });
    case "job":
      return prisma.job.delete({ where: { id } });
    case "client":
      await prisma.clientNotification.deleteMany({ where: { clientId: id } });
      await prisma.clientAccount.deleteMany({ where: { clientId: id } });
      await prisma.visit.deleteMany({ where: { clientId: id } });
      return prisma.client.delete({ where: { id } });
  }
}

/** Isi Tempat Sampah dihapus permanen otomatis setelah sekian hari (oleh pengecekan harian). */
export const TRASH_RETENTION_DAYS = 30;

/** Hapus permanen grup yang sudah lebih dari TRASH_RETENTION_DAYS di Tempat Sampah. */
export async function purgeExpired(): Promise<{ purged: number; failed: number }> {
  const cutoff = new Date(Date.now() - TRASH_RETENTION_DAYS * 86400000);
  const roots = await prisma.trashItem.findMany({ where: { trashedAt: { lt: cutoff } }, distinct: ["groupId"], select: { groupId: true }, take: 200 });
  let purged = 0;
  let failed = 0;
  for (const r of roots) {
    try {
      await purgeGroup(r.groupId, null);
      purged++;
    } catch (e) {
      failed++;
      console.error("[trash] gagal hapus otomatis", r.groupId, e);
    }
  }
  return { purged, failed };
}

/** Hapus permanen satu grup (Notaris; userId null = sistem, dari pengecekan harian). */
export async function purgeGroup(groupId: string, userId: string | null) {
  if (userId !== null && !(await isNotary(userId))) throw new TrashError("Hapus permanen hanya bisa dilakukan Notaris.");
  const items = await prisma.trashItem.findMany({ where: { groupId } });
  if (!items.length) throw new TrashError("Data sudah tidak ada di Tempat Sampah.");
  const root = items.find((i) => i.isRoot) ?? items[0]!;
  const sorted = [...items].sort((a, b) => PURGE_ORDER.indexOf(a.entityType as TrashType) - PURGE_ORDER.indexOf(b.entityType as TrashType));
  const storageKeys: string[] = [];
  try {
    for (const i of sorted) {
      const exists = await purgeOne(i.entityType as TrashType, i.entityId, storageKeys).catch((e: unknown) => {
        // Sudah terhapus sebelumnya: lewati. Selain itu teruskan.
        if ((e as { code?: string }).code === "P2025") return null;
        throw e;
      });
      void exists;
    }
  } catch (e) {
    if ((e as { code?: string }).code === "P2003")
      throw new TrashError(`"${root.label}" masih dipakai oleh data lain yang tidak ikut dihapus, jadi belum bisa dihapus permanen. Hapus atau pindahkan data itu dulu.`);
    throw e;
  }
  await prisma.trashItem.deleteMany({ where: { groupId } });
  const storage = getFileStorage();
  for (const k of storageKeys) await storage.delete(k).catch(() => undefined);
  return { label: root.label, count: items.length };
}
