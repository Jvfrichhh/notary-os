import { prisma } from "@/lib/prisma";
import type { Company } from "@prisma/client";
import { writeAuditLog } from "@/lib/audit";

/**
 * Data Perseroan: satu sumber data badan usaha klien.
 *  - mengisi otomatis bagian "Data perseroan" + susunan pemegang saham pada draft akta;
 *  - setelah akta peralihan saham / perubahan PT disahkan, susunan pemegang saham (dan
 *    perubahan anggaran dasar terakhir) diperbarui otomatis. Semua perubahan tercatat di log audit.
 */
export interface Holder {
  nama: string;
  jumlah: number;
}
export interface Officer {
  jabatan: string;
  nama: string;
}

export const COMPANY_TYPES = ["PT", "CV", "Firma", "Yayasan", "Koperasi", "Perkumpulan"] as const;

const num = (v: unknown) => Number(String(v ?? "").replace(/[^\d]/g, "")) || 0;
const key = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ").replace(/^(tuan|nyonya|nona|tn\.?|ny\.?|nn\.?)\s+/, "");

export function holdersOf(v: unknown): Holder[] {
  return Array.isArray(v)
    ? v
        .map((h) => ({ nama: String((h as Holder)?.nama ?? "").trim(), jumlah: num((h as Holder)?.jumlah) }))
        .filter((h) => h.nama)
    : [];
}

export function officersOf(v: unknown): Officer[] {
  return Array.isArray(v) ? v.map((o) => ({ jabatan: String((o as Officer)?.jabatan ?? "").trim(), nama: String((o as Officer)?.nama ?? "").trim() })).filter((o) => o.nama) : [];
}

export const totalShares = (h: Holder[]) => h.reduce((n, x) => n + x.jumlah, 0);

/**
 * Susunan pemegang saham setelah peralihan. Nama dicocokkan tanpa membedakan huruf besar/kecil
 * dan sapaan (Tuan/Nyonya). Mengembalikan null bila ada penjual yang sahamnya tidak cukup.
 */
export function applyTransfers(holders: Holder[], transfers: { dari?: unknown; kepada?: unknown; jumlah?: unknown }[]): { holders: Holder[]; problem?: string } {
  const out = holders.map((h) => ({ ...h }));
  for (const t of transfers) {
    const dari = String(t.dari ?? "").trim();
    const kepada = String(t.kepada ?? "").trim();
    const n = num(t.jumlah);
    if (!dari || !kepada || !n) continue;
    const src = out.find((h) => key(h.nama) === key(dari));
    if (!src || src.jumlah < n) return { holders, problem: `Saham ${dari} di Data Perseroan tidak cukup untuk dialihkan ${n} saham.` };
    src.jumlah -= n;
    const dst = out.find((h) => key(h.nama) === key(kepada));
    if (dst) dst.jumlah += n;
    else out.push({ nama: kepada, jumlah: n });
  }
  return { holders: out.filter((h) => h.jumlah > 0) };
}

/** Isian awal draft akta dari Data Perseroan (kunci sama dengan bagian "Data perseroan" di templat). */
export function prefillFromCompany(c: Company): Record<string, unknown> {
  const holders = holdersOf(c.pemegangSaham);
  const out: Record<string, unknown> = {
    namaPt: c.nama,
    kedudukan: c.kedudukan ?? undefined,
    aktaPendirian: c.aktaPendirian ?? undefined,
    aktaPerubahan: c.aktaPerubahan ?? undefined,
    nominal: c.nilaiNominal ? String(Number(c.nilaiNominal)) : undefined
  };
  if (holders.length) {
    out.sahamTotal = String(totalShares(holders));
    out.pemegangSaham = holders.map((h) => ({ nama: h.nama, jumlah: String(h.jumlah) }));
  }
  for (const k of Object.keys(out)) if (out[k] === undefined || out[k] === "") delete out[k];
  return out;
}

/** Perbarui Data Perseroan setelah akta disahkan. Mengembalikan ringkasan perubahan (atau null). */
export async function updateCompanyAfterDeed(p: {
  companyId: string;
  templateKey: string;
  data: Record<string, unknown>;
  deedNumber: string;
  tanggalHuruf: string;
  notarisNama: string;
  userId: string;
}): Promise<string | null> {
  const c = await prisma.company.findUnique({ where: { id: p.companyId } });
  if (!c) return null;
  const changes: Record<string, unknown> = {};
  const nomor = p.deedNumber.split("/")[0];
  if (p.templateKey === "peralihan_saham" || p.templateKey === "perubahan_pt") {
    const list = (p.templateKey === "peralihan_saham" ? p.data.rincian : p.data.peralihan) as { dari?: unknown; kepada?: unknown; jumlah?: unknown }[] | undefined;
    const explicit = p.templateKey === "perubahan_pt" ? holdersOf(p.data.pemegangSaham) : [];
    if (explicit.length) changes.pemegangSaham = explicit;
    else if (Array.isArray(list) && list.length) {
      const r = applyTransfers(holdersOf(c.pemegangSaham), list);
      if (!r.problem) changes.pemegangSaham = r.holders;
    }
  }
  if (p.templateKey === "perubahan_pt") {
    changes.aktaPerubahan = `Akta Pernyataan Keputusan Pemegang Saham Nomor ${nomor} tanggal ${p.tanggalHuruf}, dibuat di hadapan ${p.notarisNama}`;
    const baru = (p.data.pengurusBaru as { jabatan?: string; orang?: { nama?: string } }[] | undefined) ?? [];
    const pengurus = baru.map((x) => ({ jabatan: String(x.jabatan ?? ""), nama: String(x.orang?.nama ?? "").trim() })).filter((x) => x.nama);
    if (pengurus.length) changes.pengurus = pengurus;
    if (typeof p.data.namaBaru === "string" && p.data.namaBaru.trim()) changes.nama = p.data.namaBaru.trim();
    if (typeof p.data.kedudukanBaru === "string" && p.data.kedudukanBaru.trim()) changes.kedudukan = p.data.kedudukanBaru.trim();
  }
  if (!Object.keys(changes).length) return null;
  await prisma.company.update({ where: { id: c.id }, data: changes as never });
  await writeAuditLog({
    userId: p.userId,
    action: "company_updated_from_deed",
    entityType: "Company",
    entityId: c.id,
    previousValue: { pemegangSaham: c.pemegangSaham, pengurus: c.pengurus, aktaPerubahan: c.aktaPerubahan, nama: c.nama, kedudukan: c.kedudukan },
    newValue: { ...changes, akta: p.deedNumber }
  });
  return Object.keys(changes).join(", ");
}

// ---------------------------------------------------------------------------
// Isian awal & pembaruan untuk semua jenis badan usaha (PT, CV, Firma, Yayasan, Perkumpulan, Koperasi).
// ---------------------------------------------------------------------------

/** Kunci nama badan di tiap templat. */
const NAME_KEY: Record<string, string> = {
  peralihan_saham: "namaPt",
  perubahan_pt: "namaPt",
  pendirian_pt: "namaPt",
  perubahan_cv: "namaCv",
  pendirian_cv: "namaCv",
  pendirian_firma: "namaFirma",
  perubahan_yayasan: "nama",
  perubahan_perkumpulan: "nama",
  pendirian_yayasan: "namaYayasan",
  pendirian_koperasi: "namaKoperasi"
};

const JENIS_OF: Record<string, string> = {
  pendirian_pt: "PT",
  pendirian_cv: "CV",
  pendirian_firma: "Firma",
  pendirian_yayasan: "Yayasan",
  pendirian_koperasi: "Koperasi"
};

/** Isian awal draft dari Data Perseroan, sesuai kunci templatnya. Kosong bila templat bukan akta badan usaha. */
export function prefillForTemplate(templateKey: string, c: Company): Record<string, unknown> {
  const nameKey = NAME_KEY[templateKey];
  if (!nameKey || templateKey.startsWith("pendirian_")) return {};
  if (templateKey === "peralihan_saham" || templateKey === "perubahan_pt") {
    const { pemegangSaham: _ps, sahamTotal, ...pt } = prefillFromCompany(c);
    return { ...pt, ...(templateKey === "perubahan_pt" && sahamTotal ? { sahamTotal } : {}) };
  }
  const out: Record<string, unknown> = { [nameKey]: c.nama };
  if (c.kedudukan) out.kedudukan = c.kedudukan;
  if (c.aktaPendirian) out.aktaPendirian = c.aktaPendirian;
  if (c.aktaPerubahan && (templateKey === "perubahan_yayasan" || templateKey === "perubahan_perkumpulan")) out.perubahanTerakhir = c.aktaPerubahan;
  return out;
}

const s = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const personName = (o: unknown) => s((o as { nama?: unknown } | undefined)?.nama);

/**
 * Setelah akta pendirian badan usaha disahkan: buat Data Perseroan baru dari isi akta dan hubungkan ke
 * pekerjaan. Mengembalikan id Data Perseroan yang dibuat (atau null).
 */
export async function createCompanyFromFounding(p: {
  jobId: string;
  clientId: string;
  templateKey: string;
  data: Record<string, unknown>;
  deedNumber: string;
  tanggalHuruf: string;
  notarisNama: string;
  userId: string;
}): Promise<string | null> {
  const jenis = JENIS_OF[p.templateKey];
  const nama = s(p.data[NAME_KEY[p.templateKey] ?? ""]);
  if (!jenis || !nama) return null;
  const nomor = p.deedNumber.split("/")[0];
  const nominal = num(p.data.nominal);
  const holders: Holder[] =
    p.templateKey === "pendirian_pt"
      ? (Array.isArray(p.data.pendiri) ? p.data.pendiri : []).map((x) => ({ nama: personName((x as { orang?: unknown }).orang), jumlah: num((x as { saham?: unknown }).saham) })).filter((h) => h.nama && h.jumlah)
      : [];
  const officerList = (key: string, fallback: string): Officer[] =>
    (Array.isArray(p.data[key]) ? (p.data[key] as unknown[]) : [])
      .map((x) => ({ jabatan: s((x as { jabatan?: unknown }).jabatan) || fallback, nama: personName((x as { orang?: unknown }).orang) }))
      .filter((o) => o.nama);
  const pengurus = [...officerList("direksi", "Direktur"), ...officerList("komisaris", "Komisaris"), ...officerList("pembina", "Pembina"), ...officerList("pengurus", "Pengurus")];
  const judul = { PT: "Akta Pendirian Perseroan Terbatas", CV: "Akta Pendirian Persekutuan Komanditer", Firma: "Akta Pendirian Firma", Yayasan: "Akta Pendirian Yayasan", Koperasi: "Akta Pendirian Koperasi" }[jenis];
  const c = await prisma.company.create({
    data: {
      jenis,
      nama,
      kedudukan: s(p.data.kedudukan) || null,
      alamat: s(p.data.alamat) || null,
      aktaPendirian: `${judul} Nomor ${nomor} tanggal ${p.tanggalHuruf}, dibuat di hadapan ${p.notarisNama}`,
      modalDasar: num(p.data.modalDasar) || null,
      modalDisetor: holders.length && nominal ? totalShares(holders) * nominal : null,
      nilaiNominal: nominal || null,
      pemegangSaham: holders as never,
      pengurus: pengurus as never,
      clientId: p.clientId,
      createdById: p.userId,
      notes: "Dibuat otomatis dari akta pendirian. Lengkapi SK pengesahan setelah terbit."
    }
  });
  await prisma.job.update({ where: { id: p.jobId }, data: { companyId: c.id } });
  await writeAuditLog({ userId: p.userId, action: "company_created_from_deed", entityType: "Company", entityId: c.id, newValue: { nama, jenis, akta: p.deedNumber } });
  return c.id;
}

/** Akta perubahan CV / yayasan / perkumpulan: catat perubahan terakhir, nama & kedudukan baru. */
export async function updateEntityAfterChange(p: { companyId: string; templateKey: string; data: Record<string, unknown>; deedNumber: string; tanggalHuruf: string; notarisNama: string; userId: string }) {
  if (!["perubahan_cv", "perubahan_yayasan", "perubahan_perkumpulan"].includes(p.templateKey)) return null;
  const c = await prisma.company.findUnique({ where: { id: p.companyId } });
  if (!c) return null;
  const changes: Record<string, unknown> = {
    aktaPerubahan: `akta Nomor ${p.deedNumber.split("/")[0]} tanggal ${p.tanggalHuruf}, dibuat di hadapan ${p.notarisNama}`
  };
  if (s(p.data.namaBaru)) changes.nama = s(p.data.namaBaru);
  if (s(p.data.kedudukanBaru)) changes.kedudukan = s(p.data.kedudukanBaru);
  await prisma.company.update({ where: { id: c.id }, data: changes as never });
  await writeAuditLog({ userId: p.userId, action: "company_updated_from_deed", entityType: "Company", entityId: c.id, previousValue: { nama: c.nama, kedudukan: c.kedudukan, aktaPerubahan: c.aktaPerubahan }, newValue: { ...changes, akta: p.deedNumber } });
  return Object.keys(changes).join(", ");
}
