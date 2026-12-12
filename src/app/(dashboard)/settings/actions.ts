"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/session";
import { writeAuditLog } from "@/lib/audit";
import { getFileStorage } from "@/lib/storage";
import { isNotary } from "@/lib/trash";
import { setPengganti } from "@/lib/officeSettings";
import { AVATAR_MAX_BYTES, BACKGROUND_MAX_BYTES, DEFAULT_BACKGROUND, isBackgroundPreset } from "@/lib/userAppearance";

export interface ProfileState {
  /** Kunci kamus i18n (diterjemahkan di klien). */
  ok?: string;
  error?: string;
}

/** Pengguna mengubah nama tampilannya sendiri (email & peran hanya admin). */
export async function updateOwnProfile(_prev: ProfileState, formData: FormData): Promise<ProfileState> {
  const user = await requireUser();
  const name = String(formData.get("name") ?? "").trim().replace(/\s+/g, " ");
  if (name.length < 2) return { error: "settings.nameTooShort" };
  if (name.length > 80) return { error: "settings.nameTooLong" };
  const before = await prisma.user.findUnique({ where: { id: user.id }, select: { name: true } });
  if (!before) return { error: "settings.accountMissing" };
  if (before.name === name) return { ok: "settings.noChange" };
  await prisma.user.update({ where: { id: user.id }, data: { name } });
  await writeAuditLog({ userId: user.id, action: "user_profile_updated", entityType: "User", entityId: user.id, previousValue: { name: before.name }, newValue: { name } });
  revalidatePath("/settings");
  revalidatePath("/", "layout");
  return { ok: "settings.saved" };
}

/** Keluar dari semua perangkat lain: sesi lama digugurkan (sesi ini ikut gugur, diarahkan login lagi). */
export async function signOutEverywhere(): Promise<{ ok: true }> {
  const user = await requireUser();
  await prisma.user.update({ where: { id: user.id }, data: { activeSessionId: null } });
  await writeAuditLog({ userId: user.id, action: "user_sessions_revoked", entityType: "User", entityId: user.id });
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Tampilan pribadi: foto profil & latar aplikasi.
// Gambar sudah diperkecil & diubah ke JPEG di browser (sekaligus membuang data EXIF
// seperti lokasi); server hanya menerima JPEG yang valid dan berukuran wajar.
// ---------------------------------------------------------------------------

export interface ImageState {
  ok?: string;
  error?: string;
}

async function readJpeg(formData: FormData, maxBytes: number): Promise<Buffer | { error: string }> {
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) return { error: "settings.imageMissing" };
  if (file.size > maxBytes) return { error: "settings.imageTooLarge" };
  const buf = Buffer.from(await file.arrayBuffer());
  if (!(buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff)) return { error: "settings.imageInvalid" };
  return buf;
}

async function replaceUserImage(userId: string, kind: "avatar" | "background", buf: Buffer) {
  const storage = getFileStorage();
  const before = await prisma.user.findUnique({ where: { id: userId }, select: { avatarKey: true, backgroundKey: true } });
  const { storageKey } = await storage.upload({ buffer: buf, fileName: `${kind}.jpg`, contentType: "image/jpeg", folder: `users/${userId}` });
  await prisma.user.update({
    where: { id: userId },
    data: kind === "avatar" ? { avatarKey: storageKey, appearanceVersion: { increment: 1 } } : { backgroundKey: storageKey, backgroundPreset: "foto", appearanceVersion: { increment: 1 } }
  });
  const old = kind === "avatar" ? before?.avatarKey : before?.backgroundKey;
  if (old && old !== storageKey) await storage.delete(old).catch(() => undefined);
}

export async function saveAvatar(_prev: ImageState, formData: FormData): Promise<ImageState> {
  const user = await requireUser();
  const buf = await readJpeg(formData, AVATAR_MAX_BYTES);
  if (!Buffer.isBuffer(buf)) return buf;
  await replaceUserImage(user.id, "avatar", buf);
  await writeAuditLog({ userId: user.id, action: "user_avatar_updated", entityType: "User", entityId: user.id });
  revalidatePath("/", "layout");
  return { ok: "settings.avatarSaved" };
}

export async function removeAvatar(): Promise<ImageState> {
  const user = await requireUser();
  const row = await prisma.user.findUnique({ where: { id: user.id }, select: { avatarKey: true } });
  if (row?.avatarKey) {
    await prisma.user.update({ where: { id: user.id }, data: { avatarKey: null, appearanceVersion: { increment: 1 } } });
    await getFileStorage().delete(row.avatarKey).catch(() => undefined);
    await writeAuditLog({ userId: user.id, action: "user_avatar_removed", entityType: "User", entityId: user.id });
  }
  revalidatePath("/", "layout");
  return { ok: "settings.avatarRemoved" };
}

export async function saveBackgroundImage(_prev: ImageState, formData: FormData): Promise<ImageState> {
  const user = await requireUser();
  const buf = await readJpeg(formData, BACKGROUND_MAX_BYTES);
  if (!Buffer.isBuffer(buf)) return buf;
  await replaceUserImage(user.id, "background", buf);
  revalidatePath("/", "layout");
  return { ok: "settings.backgroundSaved" };
}

/** Pilih latar bawaan, atau "foto" (bila sudah pernah mengunggah). */
export async function setBackgroundPreset(preset: string): Promise<ImageState> {
  const user = await requireUser();
  if (!isBackgroundPreset(preset)) return { error: "settings.imageInvalid" };
  const row = await prisma.user.findUnique({ where: { id: user.id }, select: { backgroundKey: true } });
  if (preset === "foto" && !row?.backgroundKey) return { error: "settings.imageMissing" };
  await prisma.user.update({ where: { id: user.id }, data: { backgroundPreset: preset } });
  revalidatePath("/", "layout");
  return { ok: "settings.backgroundSaved" };
}

/** Hapus foto latar yang diunggah dan kembali ke latar bawaan. */
export async function removeBackgroundImage(): Promise<ImageState> {
  const user = await requireUser();
  const row = await prisma.user.findUnique({ where: { id: user.id }, select: { backgroundKey: true, backgroundPreset: true } });
  if (row?.backgroundKey) {
    await prisma.user.update({
      where: { id: user.id },
      data: { backgroundKey: null, backgroundPreset: row.backgroundPreset === "foto" ? DEFAULT_BACKGROUND : row.backgroundPreset, appearanceVersion: { increment: 1 } }
    });
    await getFileStorage().delete(row.backgroundKey).catch(() => undefined);
  }
  revalidatePath("/", "layout");
  return { ok: "settings.backgroundRemoved" };
}

// ---------------------------------------------------------------------------
// Notaris Pengganti (khusus Notaris): dipakai otomatis di kepala & tanda tangan akta yang
// tanggalnya jatuh di masa cuti.
// ---------------------------------------------------------------------------
export async function savePengganti(_prev: ImageState, formData: FormData): Promise<ImageState> {
  const user = await requireUser();
  if (!(await isNotary(user.id))) return { error: "settings.notaryOnly" };
  const f = (k: string) => String(formData.get(k) ?? "").trim();
  const v = {
    aktif: formData.get("aktif") === "on",
    mulai: f("mulai"),
    selesai: f("selesai"),
    nama: f("nama"),
    gelarLengkap: f("gelarLengkap"),
    gelarSingkat: f("gelarSingkat"),
    skPejabat: f("skPejabat"),
    skNomor: f("skNomor"),
    skTanggal: f("skTanggal")
  };
  const ymd = /^\d{4}-\d{2}-\d{2}$/;
  if (v.aktif && (!v.nama || !ymd.test(v.mulai) || !ymd.test(v.selesai) || v.selesai < v.mulai)) return { error: "settings.penggantiInvalid" };
  await setPengganti(v, user.id);
  await writeAuditLog({ userId: user.id, action: "notaris_pengganti_saved", entityType: "OfficeSetting", entityId: "notarisPengganti", newValue: { aktif: v.aktif, mulai: v.mulai, selesai: v.selesai, nama: v.nama } });
  revalidatePath("/settings");
  return { ok: "settings.penggantiSaved" };
}
