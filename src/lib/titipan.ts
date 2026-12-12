/** Jenis uang titipan klien di Buku Titipan. */
export const TITIPAN_KINDS = ["BPHTB", "PPh", "PNBP AHU", "PNBP BPN", "Lainnya"] as const;

export function saldoTitipan(rows: { direction: string; amount: unknown; voidedAt?: Date | null }[]): { masuk: number; keluar: number; saldo: number } {
  let masuk = 0;
  let keluar = 0;
  for (const r of rows) {
    if (r.voidedAt) continue;
    if (r.direction === "IN") masuk += Number(r.amount);
    else keluar += Number(r.amount);
  }
  return { masuk, keluar, saldo: masuk - keluar };
}
