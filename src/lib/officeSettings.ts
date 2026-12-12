import { prisma } from "@/lib/prisma";
import type { DeedData } from "@/lib/deeds/schema";
import type { NotarisPengganti } from "@/lib/deeds/common";

/** Notaris Pengganti selama Notaris cuti (Pengaturan > Notaris Pengganti). */
export interface PenggantiSetting extends NotarisPengganti {
  aktif: boolean;
  /** YYYY-MM-DD, inklusif. */
  mulai: string;
  selesai: string;
}

export async function getPengganti(): Promise<PenggantiSetting | null> {
  const row = await prisma.officeSetting.findUnique({ where: { key: "notarisPengganti" } }).catch(() => null);
  const v = row?.value as PenggantiSetting | undefined;
  return v && typeof v === "object" && v.nama ? v : null;
}

export async function setPengganti(v: PenggantiSetting, userId: string) {
  await prisma.officeSetting.upsert({
    where: { key: "notarisPengganti" },
    create: { key: "notarisPengganti", value: v as never, updatedById: userId },
    update: { value: v as never, updatedById: userId }
  });
}

/** Pengganti yang berlaku pada tanggal (YYYY-MM-DD), atau null. */
export function penggantiOn(s: PenggantiSetting | null, ymd: string): NotarisPengganti | null {
  if (!s?.aktif || !ymd || !s.mulai || !s.selesai) return null;
  if (ymd < s.mulai || ymd > s.selesai) return null;
  const { nama, gelarLengkap, gelarSingkat, skPejabat, skNomor, skTanggal } = s;
  return { nama, gelarLengkap, gelarSingkat, skPejabat, skNomor, skTanggal };
}

/**
 * Data akta + identitas pejabat yang berwenang pada tanggal akta: bila tanggal akta jatuh di
 * masa cuti Notaris, kepala akta & tanda tangan memakai Notaris Pengganti.
 */
export async function withOfficeIdentity(data: DeedData): Promise<DeedData> {
  if (data.notarisPengganti) return data;
  const tgl = typeof data.tanggalAkta === "string" ? data.tanggalAkta.slice(0, 10) : "";
  const p = penggantiOn(await getPengganti(), tgl);
  return p ? { ...data, notarisPengganti: p } : data;
}
