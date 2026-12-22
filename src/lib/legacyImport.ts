import { prisma } from "@/lib/prisma";
import { normalizeClientName } from "@/lib/clientNames";
import { canonicalDeedNumber } from "@/lib/deeds/numbering";
import { getFileStorage } from "@/lib/storage";

/**
 * Impor Data Lama (data sebelum Nexora dipakai): klien, akta notaris (repertorium), akta PPAT,
 * legalisasi, waarmerking, wasiat, dan file Word akta.
 *  - Setiap baris diperiksa dulu ("Periksa"): tanggal, nomor ganda, klien yang sudah ada.
 *  - Nama klien dicocokkan ke klien yang sudah ada (tanpa sapaan/gelar, atau NIK); bila tidak
 *    ada, klien baru dibuat otomatis.
 *  - Satu kali simpan = satu batch yang bisa dibatalkan dari halaman Impor.
 */
export type ImportKind = "client" | "akta" | "ppat" | "legalisasi" | "waarmerking" | "wasiat";
export type Row = Record<string, string>;

export interface RowResult {
  /** ok = siap/tersimpan; error = tidak bisa; skip = sudah ada (dilewati). */
  status: "ok" | "error" | "skip";
  message: string;
}

const ymd = /^\d{4}-\d{2}-\d{2}$/;
const val = (r: Row, k: string) => String(r[k] ?? "").trim();

/** Tanggal dari isian: 2024-03-05, 05-03-2024, 5/3/2024, 05.03.2024 -> YYYY-MM-DD. */
export function parseTanggal(v: string): string | null {
  const s = v.trim();
  if (ymd.test(s)) return tanggalNyata(s);
  const m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(s);
  if (!m) return null;
  const d = m[1]!.padStart(2, "0");
  const mo = m[2]!.padStart(2, "0");
  return tanggalNyata(`${m[3]}-${mo}-${d}`);
}
/** Tolak tanggal yang tidak ada di kalender (31-02, 31-04, bulan 13). */
function tanggalNyata(s: string): string | null {
  const d = new Date(`${s}T00:00:00.000Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s ? s : null;
}
/** Kolom tanggal-saja disimpan UTC-midnight (lihat lib/format.ts); +07:00 membuatnya mundur sehari. */
const dateOf = (s: string) => new Date(`${s}T00:00:00.000Z`);

// ---------------------------------------------------------------------------
// Klien: cocokkan atau buat baru.
// ---------------------------------------------------------------------------
type ClientIndex = { byName: Map<string, { id: string; number: string }>; byNik: Map<string, { id: string; number: string }> };

async function clientIndex(): Promise<ClientIndex> {
  const all = await prisma.client.findMany({ where: { status: { not: "TRASHED" } }, select: { id: true, fullName: true, nik: true, clientNumber: true } });
  const byName = new Map<string, { id: string; number: string }>();
  const byNik = new Map<string, { id: string; number: string }>();
  for (const c of all) {
    const n = normalizeClientName(c.fullName);
    if (n && !byName.has(n)) byName.set(n, { id: c.id, number: c.clientNumber });
    const nik = String(c.nik ?? "").replace(/\D/g, "");
    if (nik.length >= 8) byNik.set(nik, { id: c.id, number: c.clientNumber });
  }
  return { byName, byNik };
}

function findClient(ix: ClientIndex, nama: string, nik?: string) {
  const k = String(nik ?? "").replace(/\D/g, "");
  if (k.length >= 8 && ix.byNik.has(k)) return ix.byNik.get(k)!;
  const n = normalizeClientName(nama);
  return n ? (ix.byName.get(n) ?? null) : null;
}

async function nextClientNumber(): Promise<string> {
  const rows = await prisma.$queryRaw<{ max: number | null }[]>`
    SELECT MAX(CAST(SUBSTRING("clientNumber" FROM '([0-9]+)$') AS INTEGER)) AS max FROM clients`;
  return `CLI-${String(Number(rows[0]?.max ?? 0) + 1).padStart(4, "0")}`;
}

async function createClientRow(data: { fullName: string; nik?: string; phone?: string; address?: string; city?: string; npwp?: string; occupation?: string; clientType?: string }, userId: string) {
  for (let i = 0; i < 5; i++) {
    try {
      return await prisma.client.create({
        data: {
          clientNumber: await nextClientNumber(),
          fullName: data.fullName,
          clientType: data.clientType || (/^(pt|cv|yayasan|koperasi|perkumpulan|firma)\b/i.test(data.fullName) ? "Badan Usaha" : "Perorangan"),
          nik: data.nik || null,
          phone: data.phone || null,
          address: data.address || null,
          city: data.city || null,
          npwp: data.npwp || null,
          occupation: data.occupation || null,
          notes: "Dimasukkan dari Impor Data Lama.",
          createdBy: userId
        }
      });
    } catch (e) {
      if ((e as { code?: string }).code !== "P2002") throw e;
    }
  }
  throw new Error("Gagal membuat nomor klien.");
}

// ---------------------------------------------------------------------------
// Pemeriksaan & penyimpanan per jenis.
// ---------------------------------------------------------------------------
interface Ctx {
  ix: ClientIndex;
  write: boolean;
  userId: string;
  created: { type: string; id: string }[];
  /** Kunci unik yang sudah dipakai baris sebelumnya di kiriman yang sama. */
  seen: Set<string>;
}

/** Cari/buat klien untuk sebuah nama; pesan menjelaskan mana yang terjadi. */
async function resolveClient(ctx: Ctx, nama: string, extra: { nik?: string } = {}): Promise<{ id: string | null; note: string }> {
  const hit = findClient(ctx.ix, nama, extra.nik);
  if (hit) return { id: hit.id, note: `klien ${hit.number}` };
  if (!ctx.write) return { id: null, note: "klien baru" };
  const c = await createClientRow({ fullName: nama, nik: extra.nik }, ctx.userId);
  ctx.created.push({ type: "client", id: c.id });
  const entry = { id: c.id, number: c.clientNumber };
  ctx.ix.byName.set(normalizeClientName(nama), entry);
  return { id: c.id, note: `klien baru ${c.clientNumber}` };
}

async function handleClient(r: Row, ctx: Ctx): Promise<RowResult> {
  const nama = val(r, "nama");
  if (!nama) return { status: "error", message: "Nama wajib diisi." };
  const nik = val(r, "nik").replace(/\s/g, "");
  if (nik && !/^\d{16}$/.test(nik)) return { status: "error", message: "NIK harus 16 angka." };
  const key = `c:${normalizeClientName(nama)}:${nik}`;
  if (ctx.seen.has(key)) return { status: "error", message: "Baris ganda di tabel ini." };
  ctx.seen.add(key);
  const hit = findClient(ctx.ix, nama, nik);
  if (hit) return { status: "skip", message: `Sudah ada (${hit.number}), dilewati.` };
  if (!ctx.write) return { status: "ok", message: "Klien baru." };
  const c = await createClientRow({ fullName: nama, nik, phone: val(r, "hp"), address: val(r, "alamat"), city: val(r, "kota"), npwp: val(r, "npwp"), occupation: val(r, "pekerjaan") }, ctx.userId);
  ctx.created.push({ type: "client", id: c.id });
  ctx.ix.byName.set(normalizeClientName(nama), { id: c.id, number: c.clientNumber });
  return { status: "ok", message: `Tersimpan ${c.clientNumber}.` };
}

async function handleAkta(r: Row, ctx: Ctx): Promise<RowResult> {
  const tanggal = parseTanggal(val(r, "tanggal"));
  const jenis = val(r, "jenis");
  const nama = val(r, "penghadap");
  if (!tanggal) return { status: "error", message: "Tanggal akta tidak terbaca (contoh 05-03-2024)." };
  const deedNumber = canonicalDeedNumber(val(r, "nomor"), tanggal);
  if (!deedNumber) return { status: "error", message: "Nomor akta harus angka." };
  if (!jenis) return { status: "error", message: "Jenis/sifat akta wajib diisi." };
  if (!nama) return { status: "error", message: "Nama penghadap/klien wajib diisi." };
  const year = Number(tanggal.slice(0, 4));
  const urut = val(r, "urut") ? Number(val(r, "urut").replace(/\D/g, "")) : null;
  if (val(r, "urut") && !urut) return { status: "error", message: "No. urut repertorium harus angka." };
  if (ctx.seen.has(`d:${deedNumber}`)) return { status: "error", message: `Nomor ${deedNumber} dua kali di tabel ini.` };
  if (urut && ctx.seen.has(`r:${year}:${urut}`)) return { status: "error", message: `No. urut ${urut}/${year} dua kali di tabel ini.` };
  ctx.seen.add(`d:${deedNumber}`);
  if (urut) ctx.seen.add(`r:${year}:${urut}`);
  const ada = await prisma.deed.findUnique({ where: { deedNumber }, select: { recordStatus: true } });
  if (ada?.recordStatus === "TRASHED") return { status: "error", message: `Akta ${deedNumber} ada di Sampah. Pulihkan atau hapus permanen dulu.` };
  if (ada) return { status: "skip", message: `Akta ${deedNumber} sudah ada, dilewati.` };
  if (urut && (await prisma.repertorium.findUnique({ where: { year_sequenceNumber: { year, sequenceNumber: urut } }, select: { id: true } })))
    return { status: "error", message: `No. urut repertorium ${urut}/${year} sudah dipakai akta lain.` };
  const cl = await resolveClient(ctx, nama);
  if (!ctx.write) return { status: "ok", message: `Siap (${cl.note}${urut ? `, repertorium ${urut}/${year}` : ""}).` };
  const deed = await prisma.deed.create({ data: { deedNumber, deedDate: dateOf(tanggal), deedType: jenis, clientId: cl.id!, status: "DONE" } });
  ctx.created.push({ type: "deed", id: deed.id });
  if (urut) {
    const rep = await prisma.repertorium.create({ data: { sequenceNumber: urut, year, deedId: deed.id, deedDate: dateOf(tanggal), appearerName: nama, deedType: jenis, clientId: cl.id, createdBy: ctx.userId } });
    ctx.created.push({ type: "repertorium", id: rep.id });
    // Penghitung nomor urut tahun itu tidak boleh di bawah nomor yang diimpor.
    await prisma.$executeRaw`INSERT INTO repertorium_counters (year, value) VALUES (${year}, ${urut}) ON CONFLICT (year) DO UPDATE SET value = GREATEST(repertorium_counters.value, ${urut})`;
  }
  return { status: "ok", message: `Tersimpan (${cl.note}).` };
}

async function handlePpat(r: Row, ctx: Ctx): Promise<RowResult> {
  const tanggal = parseTanggal(val(r, "tanggal"));
  if (!tanggal) return { status: "error", message: "Tanggal akta tidak terbaca." };
  const year = Number(tanggal.slice(0, 4));
  const urut = Number(val(r, "urut").replace(/\D/g, ""));
  if (!urut) return { status: "error", message: "No. urut akta PPAT wajib angka." };
  const jenis = val(r, "jenis");
  const pihak1 = val(r, "pihak1");
  const pihak2 = val(r, "pihak2");
  if (!jenis || !pihak1 || !pihak2) return { status: "error", message: "Jenis akta, pihak pertama, dan pihak kedua wajib diisi." };
  const deedNumber = val(r, "nomor") || `${urut}/${year}`;
  if (ctx.seen.has(`p:${year}:${urut}`) || ctx.seen.has(`pn:${deedNumber}`)) return { status: "error", message: "Nomor dua kali di tabel ini." };
  ctx.seen.add(`p:${year}:${urut}`);
  ctx.seen.add(`pn:${deedNumber}`);
  const dup = await prisma.ppatDeed.findFirst({ where: { OR: [{ deedNumber }, { year, sequence: urut }] }, select: { id: true } });
  if (dup) return { status: "skip", message: `Akta PPAT ${deedNumber} sudah ada, dilewati.` };
  const cl = await resolveClient(ctx, val(r, "klien") || pihak2);
  if (!ctx.write) return { status: "ok", message: `Siap (${cl.note}).` };
  const p = await prisma.ppatDeed.create({
    data: { year, sequence: urut, deedNumber, deedDate: dateOf(tanggal), deedType: jenis, partyFrom: pihak1, partyTo: pihak2, location: val(r, "letak") || null, nop: val(r, "nop") || null, clientId: cl.id, createdById: ctx.userId }
  });
  ctx.created.push({ type: "ppatDeed", id: p.id });
  return { status: "ok", message: `Tersimpan (${cl.note}).` };
}

async function handleSurat(kind: "legalisasi" | "waarmerking", r: Row, ctx: Ctx): Promise<RowResult> {
  const number = val(r, "nomor");
  const tanggal = parseTanggal(val(r, "tanggal"));
  const nama = val(r, "nama");
  if (!number) return { status: "error", message: "Nomor wajib diisi." };
  if (!tanggal) return { status: "error", message: "Tanggal tidak terbaca." };
  if (!nama) return { status: "error", message: "Nama klien wajib diisi." };
  if (ctx.seen.has(`${kind}:${number}`)) return { status: "error", message: "Nomor dua kali di tabel ini." };
  ctx.seen.add(`${kind}:${number}`);
  const dup = kind === "legalisasi" ? await prisma.legalisasi.findUnique({ where: { number }, select: { id: true } }) : await prisma.waarmerking.findUnique({ where: { number }, select: { id: true } });
  if (dup) return { status: "skip", message: `Nomor ${number} sudah ada, dilewati.` };
  const cl = await resolveClient(ctx, nama);
  if (!ctx.write) return { status: "ok", message: `Siap (${cl.note}).` };
  const data = { number, date: dateOf(tanggal), clientId: cl.id!, serviceType: val(r, "jenis") || null, notes: val(r, "keterangan") || null, status: "DONE" as const };
  const rec = kind === "legalisasi" ? await prisma.legalisasi.create({ data }) : await prisma.waarmerking.create({ data });
  ctx.created.push({ type: kind, id: rec.id });
  return { status: "ok", message: `Tersimpan (${cl.note}).` };
}

async function handleWasiat(r: Row, ctx: Ctx): Promise<RowResult> {
  const tanggal = parseTanggal(val(r, "tanggal"));
  const nama = val(r, "nama");
  if (!tanggal) return { status: "error", message: "Tanggal tidak terbaca." };
  if (!nama) return { status: "error", message: "Nama pewasiat wajib diisi." };
  const nomor = val(r, "nomor");
  if (nomor && ctx.seen.has(`w:${nomor}:${tanggal.slice(0, 7)}`)) return { status: "error", message: "Nomor dua kali di tabel ini." };
  if (nomor) ctx.seen.add(`w:${nomor}:${tanggal.slice(0, 7)}`);
  if (nomor && (await prisma.wasiat.findFirst({ where: { deedNumber: nomor, date: dateOf(tanggal) }, select: { id: true } }))) return { status: "skip", message: "Wasiat ini sudah ada, dilewati." };
  const cl = await resolveClient(ctx, nama);
  if (!ctx.write) return { status: "ok", message: `Siap (${cl.note}).` };
  const w = await prisma.wasiat.create({
    data: { clientId: cl.id!, deedNumber: nomor || null, date: dateOf(tanggal), wasiatType: val(r, "jenis") || null, status: val(r, "dilaporkan").toLowerCase().startsWith("y") ? "DILAPORKAN" : "DIBUAT", notes: "Dimasukkan dari Impor Data Lama." }
  });
  ctx.created.push({ type: "wasiat", id: w.id });
  return { status: "ok", message: `Tersimpan (${cl.note}).` };
}

/** Periksa (write=false) atau simpan (write=true) baris impor. */
export async function runImport(kind: ImportKind, rows: Row[], write: boolean, userId: string) {
  const ctx: Ctx = { ix: await clientIndex(), write, userId, created: [], seen: new Set() };
  const results: RowResult[] = [];
  for (const r of rows) {
    try {
      results.push(
        kind === "client"
          ? await handleClient(r, ctx)
          : kind === "akta"
            ? await handleAkta(r, ctx)
            : kind === "ppat"
              ? await handlePpat(r, ctx)
              : kind === "wasiat"
                ? await handleWasiat(r, ctx)
                : await handleSurat(kind, r, ctx)
      );
    } catch (e) {
      console.error("[impor]", e);
      results.push({ status: "error", message: "Gagal menyimpan baris ini. Coba lagi." });
    }
  }
  let batchId: string | null = null;
  if (write && ctx.created.length) {
    const b = await prisma.legacyImport.create({ data: { kind, items: ctx.created as never, count: results.filter((r) => r.status === "ok").length, createdById: userId } });
    batchId = b.id;
  }
  return { results, batchId };
}

/** Batalkan satu batch impor: hapus data yang dibuatnya (yang belum dipakai data lain). */
export async function undoImport(batchId: string) {
  const b = await prisma.legacyImport.findUnique({ where: { id: batchId } });
  if (!b || b.undoneAt) return { removed: 0, kept: 0 };
  const items = (b.items as { type: string; id: string }[]).slice().reverse();
  let removed = 0;
  let kept = 0;
  const storage = getFileStorage();
  /** Nomor urut repertorium tertinggi yang terhapus, per tahun. */
  const removedSeq = new Map<number, number>();
  for (const it of items) {
    try {
      switch (it.type) {
        case "minuta":
          await prisma.minuta.delete({ where: { id: it.id } });
          break;
        case "salinan":
          await prisma.salinan.delete({ where: { id: it.id } });
          break;
        case "document": {
          const d = await prisma.document.delete({ where: { id: it.id } });
          await storage.delete(d.storageKey).catch(() => undefined);
          break;
        }
        case "repertorium": {
          const r = await prisma.repertorium.delete({ where: { id: it.id } });
          removedSeq.set(r.year, Math.max(removedSeq.get(r.year) ?? 0, r.sequenceNumber));
          break;
        }
        case "deed":
          await prisma.deed.delete({ where: { id: it.id } });
          break;
        case "ppatDeed":
          await prisma.ppatDeed.delete({ where: { id: it.id } });
          break;
        case "legalisasi":
          await prisma.legalisasi.delete({ where: { id: it.id } });
          break;
        case "waarmerking":
          await prisma.waarmerking.delete({ where: { id: it.id } });
          break;
        case "wasiat":
          await prisma.wasiat.delete({ where: { id: it.id } });
          break;
        case "client":
          await prisma.client.delete({ where: { id: it.id } });
          break;
      }
      removed++;
    } catch {
      // Sudah dipakai data lain (mis. klien yang kini punya pekerjaan) atau sudah terhapus: biarkan.
      kept++;
    }
  }
  // Penghitung yang dinaikkan impor ini dikembalikan ke nomor tertinggi yang tersisa, supaya nomor
  // berikutnya tidak meloncat. Bila sudah ada akta lebih baru (penghitung lebih tinggi), dibiarkan.
  for (const [year, seq] of Array.from(removedSeq)) {
    await prisma.$executeRaw`
      UPDATE repertorium_counters SET value = COALESCE((SELECT MAX("sequenceNumber") FROM repertorium WHERE year = ${year}), 0)
      WHERE year = ${year} AND value = ${seq}`;
  }
  await prisma.legacyImport.update({ where: { id: batchId }, data: { undoneAt: new Date() } });
  return { removed, kept };
}

// ---------------------------------------------------------------------------
// File Word akta lama: simpan file ke Document Vault dan kaitkan ke akta (dibuat bila belum ada).
// ---------------------------------------------------------------------------
export interface WordDeedMeta {
  nomor: string;
  tanggal: string;
  jenis: string;
  penghadap: string;
  variant: "minuta" | "salinan";
}

export async function importWordDeed(file: { name: string; buffer: Buffer }, meta: WordDeedMeta, userId: string, created: { type: string; id: string }[]): Promise<RowResult> {
  const tanggal = parseTanggal(meta.tanggal);
  if (!tanggal) return { status: "error", message: "Tanggal akta tidak terbaca." };
  const deedNumber = canonicalDeedNumber(meta.nomor, tanggal);
  if (!deedNumber) return { status: "error", message: "Nomor akta harus angka." };
  let deed = await prisma.deed.findUnique({ where: { deedNumber }, select: { id: true, clientId: true, jobId: true, recordStatus: true } });
  if (deed?.recordStatus === "TRASHED") return { status: "error", message: `Akta ${deedNumber} ada di Sampah. Pulihkan atau hapus permanen dulu.` };
  let note = "dilampirkan ke akta yang sudah ada";
  if (!deed) {
    if (!meta.jenis.trim() || !meta.penghadap.trim()) return { status: "error", message: "Jenis akta dan nama penghadap wajib diisi." };
    const ctx: Ctx = { ix: await clientIndex(), write: true, userId, created, seen: new Set() };
    const cl = await resolveClient(ctx, meta.penghadap.trim());
    const d = await prisma.deed.create({ data: { deedNumber, deedDate: dateOf(tanggal), deedType: meta.jenis.trim(), clientId: cl.id!, status: "DONE" } });
    created.push({ type: "deed", id: d.id });
    deed = { id: d.id, clientId: d.clientId, jobId: null, recordStatus: d.recordStatus };
    note = `akta baru, ${cl.note}`;
  } else {
    // File yang sama (nama & ukuran) sudah terlampir sebagai lembar yang sama: jangan digandakan.
    const same = { deedId: deed.id, document: { fileName: file.name, fileSize: file.buffer.length } };
    const ada = meta.variant === "minuta" ? await prisma.minuta.findFirst({ where: same, select: { id: true } }) : await prisma.salinan.findFirst({ where: same, select: { id: true } });
    if (ada) return { status: "skip", message: `File ini sudah terlampir di akta ${deedNumber}, dilewati.` };
  }
  const { storageKey } = await getFileStorage().upload({
    buffer: file.buffer,
    fileName: file.name,
    contentType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    folder: `clients/${deed.clientId}`
  });
  const doc = await prisma.document.create({
    data: {
      fileName: file.name,
      fileType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      fileSize: file.buffer.length,
      category: "FINAL_DOCUMENT",
      clientId: deed.clientId,
      jobId: deed.jobId,
      uploadedBy: userId,
      storageKey,
      description: `${meta.variant === "minuta" ? "Minuta" : "Salinan"} akta ${deedNumber} (impor data lama)`
    }
  });
  await prisma.documentVersion.create({
    data: { documentId: doc.id, versionNumber: 1, isCurrent: true, storageKey, fileName: file.name, fileType: doc.fileType, fileSize: file.buffer.length, uploadedBy: userId, notes: "Impor data lama" }
  });
  created.push({ type: "document", id: doc.id });
  if (meta.variant === "minuta") {
    const m = await prisma.minuta.create({ data: { deedId: deed.id, documentId: doc.id, notes: "Impor data lama" } });
    created.push({ type: "minuta", id: m.id });
  } else {
    const s = await prisma.salinan.create({ data: { deedId: deed.id, documentId: doc.id, createdBy: userId } });
    created.push({ type: "salinan", id: s.id });
  }
  return { status: "ok", message: `Tersimpan (${note}).` };
}
