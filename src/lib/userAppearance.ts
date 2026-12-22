/**
 * Tampilan pribadi pengguna (foto profil & latar). Modul data murni: dipakai server & klien.
 */
export const BACKGROUND_PRESETS = ["malam", "nexora", "aurora", "senja", "laut", "polos"] as const;
export type BackgroundPreset = (typeof BACKGROUND_PRESETS)[number] | "foto";
export const DEFAULT_BACKGROUND: Exclude<BackgroundPreset, "foto"> = "malam";

export const isBackgroundPreset = (v: unknown): v is BackgroundPreset =>
  v === "foto" || (typeof v === "string" && (BACKGROUND_PRESETS as readonly string[]).includes(v));

/** Batas ukuran file setelah diperkecil di browser (JPEG). */
export const AVATAR_MAX_BYTES = 400 * 1024;
export const BACKGROUND_MAX_BYTES = 3 * 1024 * 1024;

/** URL gambar milik user yang sedang login (versi dipakai untuk memperbarui cache). */
export function userImageUrl(kind: "avatar" | "background", version: number): string {
  return `/api/me/image/${kind}?v=${version}`;
}
