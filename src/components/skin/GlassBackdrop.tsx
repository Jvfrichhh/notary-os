/**
 * Latar untuk skin Liquid Glass (disembunyikan CSS pada skin Klasik).
 * <i> = cahaya warna yang lembut; <b> = bentuk bertepi tegas (bola, cincin, pita, kisi)
 * yang membuat pembiasan di tepi kaca terlihat jelas. Semua bernuansa hijau logo Nexora.
 */
export function GlassBackdrop() {
  return (
    <div className="glass-bg" aria-hidden="true">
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
    </div>
  );
}
