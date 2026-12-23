import type { Block } from "./layout";
import type { DeedData, Person, SectionDef } from "./schema";
import type { PBlock, PpatSignature, PpatVariant, ThumbSheet } from "./ppatDoc";

export interface DeedTemplate {
  key: string;
  title: string;
  description: string;
  /** Bagian form khusus akta ini (bagian umum: data akta & saksi ditambahkan otomatis). */
  sections: SectionDef[];
  /** Isi akta lengkap dari judul sampai penutup. */
  build(data: DeedData, variant: "minuta" | "salinan"): Block[];
  /** Penghadap yang menandatangani (blok tanda tangan minuta). */
  signers(data: DeedData): Person[];
  /** Label di atas tanda tangan tiap penghadap ("Penghadap,", "Pihak Pertama,", ...). Bawaan: "Penghadap,". */
  signerLabels?(data: DeedData): string[];
  /** Obyek akta untuk lembar tambahan sidik jari (mis. nama PT, letak tanah). */
  subject?(data: DeedData): string;
  /** Catatan penyusunan khusus akta ini (halaman catatan minuta). */
  notes?(data: DeedData): string[];
  /** Isian awal dari data klien/job. */
  prefill?(ctx: PrefillContext): DeedData;
  /**
   * Akta PPAT: dicetak dengan format akta kantor yang sama (build), tetapi
   * kedua lembar asli bergaris hitam dengan blok tanda tangan PPAT, dan saat
   * disahkan didaftarkan di Buku Daftar Akta PPAT.
   */
  ppat?: {
    /** Jenis perbuatan hukum (PPAT_DEED_TYPES). */
    deedType: string;
    /** Data untuk Buku Daftar Akta PPAT. */
    register(data: DeedData): PpatRegisterData;
    /** Isi akta dengan templat AJB kantor (Bookman, A4). Judul huruf besar, mis. "AKTA JUAL BELI". */
    document(
      data: DeedData,
      variant: PpatVariant
    ): { title: string; blocks: PBlock[]; signature: PpatSignature; thumbRows: ThumbSheet["rows"] };
  };
}

export interface PpatRegisterData {
  partyFrom: string;
  partyTo: string;
  rightType: string | null;
  location: string | null;
  landArea: string | null;
  buildingArea: string | null;
  transactionValue: number | null;
  njopValue: number | null;
  nop: string | null;
  sspDate: string | null;
  sspAmount: number | null;
  sspdDate: string | null;
  sspdAmount: number | null;
  /** SKMHT: tanah sudah terdaftar? */
  landRegistered?: boolean | null;
}

export interface PrefillContext {
  client: {
    fullName: string;
    nik: string | null;
    address: string | null;
    city: string | null;
    companyName: string | null;
    clientType: string | null;
    /** Pekerjaan sesuai KTP & NPWP dari data klien (ikut tersalin ke identitas penghadap). */
    occupation?: string | null;
    npwp?: string | null;
    birthPlace?: string | null;
    birthDate?: Date | null;
    nationality?: string | null;
    /** Hasil baca KTP klien oleh AI (bila ada), untuk melengkapi identitas. */
    ktp?: Partial<Person>;
  };
  job: { description: string | null; ptChanges?: string[] };
}

/** Orang dari data klien (untuk prefill), dilengkapi hasil baca KTP bila ada. */
export function personFromClient(c: PrefillContext["client"]): Person {
  const base: Person = {
    nama: c.fullName,
    nik: c.nik ?? "",
    alamat: c.address ?? "",
    kota: c.city ?? "",
    tempatLahir: c.birthPlace ?? "",
    tanggalLahir: c.birthDate ? new Date(c.birthDate).toISOString().slice(0, 10) : "",
    kewarganegaraan: c.nationality || "Indonesia",
    pekerjaan: c.occupation ?? "",
    npwp: c.npwp ?? ""
  };
  const out: Person = { ...base };
  for (const [k, v] of Object.entries(c.ktp ?? {}) as [keyof Person, string | undefined][]) {
    // Data klien yang sudah diisi kantor diutamakan; KTP hanya mengisi yang kosong.
    if (v && !out[k]) out[k] = v;
  }
  return out;
}
