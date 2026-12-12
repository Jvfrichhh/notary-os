import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requirePermission } from "@/lib/session";
import { PERMISSIONS } from "@/lib/permissions";
import { getT } from "@/lib/i18n/server";
import { saldoTitipan } from "@/lib/titipan";

export const dynamic = "force-dynamic";

const rp = (n: number) => `Rp ${Math.round(n).toLocaleString("id-ID")}`;

/** Rekap Buku Titipan: uang klien yang masih dipegang kantor per tagihan. */
export default async function TitipanPage() {
  await requirePermission(PERMISSIONS.VIEW_FINANCE);
  const { tp } = await getT();
  const entries = await prisma.titipanEntry.findMany({ where: { voidedAt: null }, select: { paymentId: true, direction: true, amount: true, kind: true } });
  const byPay = new Map<string, typeof entries>();
  for (const e of entries) byPay.set(e.paymentId, [...(byPay.get(e.paymentId) ?? []), e]);
  // Tagihan dengan titipan di rincian tapi belum tercatat diterima juga ditampilkan.
  const payments = await prisma.payment.findMany({
    where: { recordStatus: "ACTIVE", OR: [{ id: { in: [...byPay.keys()] } }, { taxDepositAmount: { gt: 0 } }, { agencyFeeAmount: { gt: 0 } }] },
    select: { id: true, invoiceNumber: true, taxDepositAmount: true, agencyFeeAmount: true, client: { select: { fullName: true } }, job: { select: { jobNumber: true } } },
    take: 1000
  });
  const rows = payments
    .map((p) => ({ ...p, ...saldoTitipan(byPay.get(p.id) ?? []), expected: Number(p.taxDepositAmount ?? 0) + Number(p.agencyFeeAmount ?? 0) }))
    .filter((r) => r.saldo !== 0 || r.masuk < r.expected)
    .sort((a, b) => b.saldo - a.saldo);
  const total = rows.reduce((n, r) => n + r.saldo, 0);
  const perKind = new Map<string, number>();
  for (const e of entries) perKind.set(e.kind, (perKind.get(e.kind) ?? 0) + (e.direction === "IN" ? 1 : -1) * Number(e.amount));

  return (
    <div className="space-y-5">
      <div>
        <Link href="/payments" className="text-xs text-muted-foreground hover:text-foreground">
          ← {tp("Pembayaran")}
        </Link>
        <h1 className="text-2xl font-extrabold tracking-tight text-foreground">{tp("Buku Titipan")}</h1>
        <p className="text-sm text-muted-foreground">{tp("Uang titipan klien (pajak, PNBP) yang masih dipegang kantor, dan titipan di tagihan yang belum tercatat diterima.")}</p>
      </div>
      <div className="flex flex-wrap gap-3">
        <div className="surface rounded-xl border border-border px-4 py-3">
          <p className="text-xs text-muted-foreground">{tp("Total dipegang kantor")}</p>
          <p className="text-xl font-extrabold text-foreground">{rp(total)}</p>
        </div>
        {[...perKind.entries()]
          .filter(([, v]) => v !== 0)
          .map(([k, v]) => (
            <div key={k} className="surface rounded-xl border border-border px-4 py-3">
              <p className="text-xs text-muted-foreground">{k}</p>
              <p className="text-lg font-bold text-foreground">{rp(v)}</p>
            </div>
          ))}
      </div>
      <div className="surface overflow-x-auto rounded-xl border border-border">
        <table className="w-full min-w-[720px] text-sm">
          <thead>
            <tr className="border-b border-border text-left text-xs uppercase tracking-wide text-muted-foreground">
              <th className="px-4 py-2">{tp("Tagihan")}</th>
              <th className="px-4 py-2">{tp("Klien")}</th>
              <th className="px-4 py-2 text-right">{tp("Di tagihan")}</th>
              <th className="px-4 py-2 text-right">{tp("Diterima")}</th>
              <th className="px-4 py-2 text-right">{tp("Disetor")}</th>
              <th className="px-4 py-2 text-right">{tp("Saldo")}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-b border-border last:border-0">
                <td className="px-4 py-2">
                  <Link href={`/payments/${r.id}`} className="font-semibold text-foreground hover:text-primary">
                    {r.invoiceNumber ?? tp("Tagihan")}
                  </Link>
                  {r.job && <div className="text-xs text-muted-foreground">{r.job.jobNumber}</div>}
                </td>
                <td className="px-4 py-2">{r.client.fullName}</td>
                <td className="px-4 py-2 text-right">{rp(r.expected)}</td>
                <td className="px-4 py-2 text-right">{rp(r.masuk)}</td>
                <td className="px-4 py-2 text-right">{rp(r.keluar)}</td>
                <td className="px-4 py-2 text-right font-semibold">{rp(r.saldo)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length && <p className="p-6 text-center text-sm text-muted-foreground">{tp("Tidak ada uang titipan yang masih dipegang kantor.")}</p>}
      </div>
    </div>
  );
}
