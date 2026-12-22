import { DEFAULT_BACKGROUND, type BackgroundPreset } from "@/lib/userAppearance";

/**
 * Latar untuk skin Liquid Glass (disembunyikan CSS pada skin Klasik).
 * <i> = cahaya warna yang lembut; <b> = bentuk bertepi tegas (bola, cincin, pita, kisi)
 * di pinggir layar, supaya pembiasan di tepi kaca terlihat tanpa mengganggu konten.
 * Warnanya mengikuti latar pilihan pengguna (Pengaturan > Tampilan); "foto" = gambar sendiri.
 */
export function GlassBackdrop({ preset = DEFAULT_BACKGROUND, imageUrl }: { preset?: BackgroundPreset; imageUrl?: string | null }) {
  const foto = preset === "foto" && !!imageUrl;
  const bg = preset === "foto" && !foto ? DEFAULT_BACKGROUND : preset;
  return (
    <div className="glass-bg" data-bg={bg} aria-hidden="true">
      {foto ? (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="gb-photo" src={imageUrl!} alt="" decoding="async" />
          <b className="gb-photo-veil" />
        </>
      ) : bg === "malam" ? (
        // Aurora Malam: satu gambar diam (gelap/terang dipilih CSS, hanya yang dipakai yang diunduh).
        <b className="gb-scene" />
      ) : (
        <>
          <i />
          <i />
          <i />
          <i />
          <b className="gb-grid" />
          <b className="gb-band" />
          <b className="gb-orb" />
          <b className="gb-orb2" />
          <b className="gb-ring" />
          <b className="gb-ring2" />
        </>
      )}
    </div>
  );
}
