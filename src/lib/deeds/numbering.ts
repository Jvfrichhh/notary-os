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
