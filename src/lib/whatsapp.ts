/**
 * Pesan WhatsApp siap kirim (klik -> WhatsApp terbuka dengan pesan terisi; staf tinggal menekan
 * Kirim dari nomor kantor). Tidak memakai layanan berbayar dan tidak ada yang terkirim otomatis.
 */
export const KANTOR = "Kantor Notaris & PPAT Ari Yudani Aprianti, S.H., M.Kn.";

/** Nomor Indonesia -> format wa.me (62...). null bila tidak valid. */
export function waNumber(phone: string | null | undefined): string | null {
  const d = String(phone ?? "").replace(/\D/g, "");
  if (d.length < 8) return null;
  if (d.startsWith("62")) return d;
  if (d.startsWith("0")) return `62${d.slice(1)}`;
  if (d.startsWith("8")) return `62${d}`;
  return d;
}

export function waLink(phone: string | null | undefined, text: string): string | null {
  const n = waNumber(phone);
  return n ? `https://wa.me/${n}?text=${encodeURIComponent(text)}` : null;
}

export interface WaTemplate {
  key: string;
  label: string;
  text: string;
}

const rupiah = (n: number) => `Rp ${Math.round(n).toLocaleString("id-ID")}`;

/** Template pesan untuk satu pekerjaan. */
export function jobTemplates(p: {
  sapaan: string;
  layanan: string;
  nomor: string;
  dokumenKurang: string[];
  jadwal?: { judul: string; tanggal: string; jam?: string | null } | null;
  sisaTagihan?: number | null;
  portalUrl?: string | null;
}): WaTemplate[] {
  const head = `Yth. ${p.sapaan},\n\n`;
  const foot = `\n\nTerima kasih.\n${KANTOR}`;
  const ref = `${p.layanan} (No. ${p.nomor})`;
  const out: WaTemplate[] = [];
  if (p.dokumenKurang.length)
    out.push({
      key: "dokumen",
      label: "Minta dokumen yang kurang",
      text: `${head}Untuk pengurusan ${ref}, kami masih memerlukan dokumen berikut:\n${p.dokumenKurang.map((d) => `- ${d}`).join("\n")}\n\nMohon dapat dikirimkan (foto/scan jelas) atau dibawa ke kantor.${p.portalUrl ? `\nDokumen juga bisa diunggah lewat portal klien: ${p.portalUrl}` : ""}${foot}`
    });
  if (p.jadwal)
    out.push({
      key: "jadwal",
      label: "Ingatkan jadwal",
      text: `${head}Mengingatkan jadwal ${p.jadwal.judul.toLowerCase()} untuk ${ref} pada ${p.jadwal.tanggal}${p.jadwal.jam ? ` pukul ${p.jadwal.jam} WIB` : ""} di kantor kami.\n\nMohon membawa KTP asli${p.layanan.toLowerCase().includes("pt") ? " dan dokumen perseroan asli" : ""}. Bila berhalangan, mohon kabari kami.${foot}`
    });
  out.push({
    key: "proses",
    label: "Kabar progres",
    text: `${head}Kami informasikan bahwa ${ref} sedang kami proses. Kami akan mengabari kembali bila ada dokumen yang diperlukan atau sudah selesai.${foot}`
  });
  out.push({
    key: "selesai",
    label: "Akta/dokumen selesai",
    text: `${head}Kami informasikan bahwa ${ref} sudah selesai dan dokumennya dapat diambil di kantor kami pada jam kerja (Senin–Jumat).${p.sisaTagihan && p.sisaTagihan > 0 ? `\n\nSisa biaya yang belum dibayar: ${rupiah(p.sisaTagihan)}.` : ""}${foot}`
  });
  if (p.sisaTagihan && p.sisaTagihan > 0)
    out.push({
      key: "tagihan",
      label: "Ingatkan pembayaran",
      text: `${head}Mengingatkan sisa biaya untuk ${ref} sebesar ${rupiah(p.sisaTagihan)}. Mohon konfirmasi bila sudah melakukan pembayaran.${foot}`
    });
  return out;
}
