import { prisma } from "@/lib/prisma";

/**
 * Nomor akta berikutnya untuk bulan tanggal `ymd` (YYYY-MM-DD). Nomor akta
 * berulang tiap bulan dan disimpan sebagai "nomor/MM/YYYY".
 */
export async function nextDeedNumber(ymd: string): Promise<string> {
  const [y, m] = ymd.split("-");
  if (!y || !m) return "";
  const rows = await prisma.deed.findMany({ where: { deedNumber: { endsWith: `/${m}/${y}` } }, select: { deedNumber: true } });
  const max = rows.reduce((acc, r) => Math.max(acc, Number(r.deedNumber.split("/")[0]) || 0), 0);
  return String(max + 1);
}

/**
 * Nomor akta notaris dalam bentuk baku "nomor/MM/YYYY" dari isian bebas + tanggal akta.
 * "15", "15/2026", "15/12/2026", "Nomor 15" -> "15/12/2026" (bulan & tahun selalu dari tanggal akta).
 * Kosong / bukan angka -> null.
 */
export function canonicalDeedNumber(input: string, ymd: string): string | null {
  const m = /(\d+)/.exec(String(input ?? "").replace(/^\s*(no\.?|nomor)\s*/i, ""));
  const [y, mo] = ymd.split("-");
  if (!m || !y || !mo) return null;
  const n = Number(m[1]);
  if (!Number.isInteger(n) || n < 1 || n > 99999) return null;
  return `${n}/${mo.padStart(2, "0")}/${y}`;
}

/** "15" -> pesan bila nomor meloncat atau tanggalnya tidak berurutan dengan akta lain; kosong = urut. */
function orderIssues(n: number, date: Date, others: { n: number; date: Date }[], unit: string): string[] {
  const out: string[] = [];
  const max = others.reduce((m, o) => Math.max(m, o.n), 0);
  if (n > max + 1) out.push(max ? `nomor meloncat: nomor terakhir ${unit} adalah ${max}` : `belum ada akta lain ${unit}, tetapi nomornya bukan 1`);
  const before = others.filter((o) => o.n < n && o.date > date).sort((a, b) => b.n - a.n)[0];
  const after = others.filter((o) => o.n > n && o.date < date).sort((a, b) => a.n - b.n)[0];
  const tgl = (d: Date) => d.toISOString().slice(0, 10).split("-").reverse().join("-");
  if (before) out.push(`nomor ${before.n} (lebih kecil) bertanggal ${tgl(before.date)}, setelah akta ini`);
  if (after) out.push(`nomor ${after.n} (lebih besar) bertanggal ${tgl(after.date)}, sebelum akta ini`);
  return out;
}

/** Nomor akta notaris berurut per bulan, mengikuti tanggalnya. */
export async function deedOrderIssues(nomor: number, ymd: string): Promise<string[]> {
  const [y, m] = ymd.split("-");
  const rows = await prisma.deed.findMany({ where: { deedNumber: { endsWith: `/${m}/${y}` } }, select: { deedNumber: true, deedDate: true } });
  return orderIssues(nomor, new Date(`${ymd}T00:00:00.000Z`), rows.map((r) => ({ n: Number(r.deedNumber.split("/")[0]) || 0, date: r.deedDate })), "bulan ini");
}

/** Nomor akta PPAT berurut per tahun untuk semua jenis akta (PP 37/1998 Pasal 21). */
export async function ppatOrderIssues(seq: number, ymd: string): Promise<string[]> {
  const rows = await prisma.ppatDeed.findMany({ where: { year: Number(ymd.slice(0, 4)) }, select: { sequence: true, deedDate: true } });
  return orderIssues(seq, new Date(`${ymd}T00:00:00.000Z`), rows.map((r) => ({ n: r.sequence, date: r.deedDate })), "tahun ini");
}
