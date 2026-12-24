import type { Prisma } from "@prisma/client";
import { Pager } from "@/components/ui/Pager";
import { FilterForm } from "@/components/ui/FilterForm";
import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requirePermission } from "@/lib/session";
import { PERMISSIONS, userHasPermission } from "@/lib/permissions";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { formatDate, formatCurrency, formatStatusLabel } from "@/lib/format";
import { archivePayment, restorePayment } from "@/app/(dashboard)/payments/actions";
import { unwrapProps, type Async } from "@/lib/pageProps";
import { getT } from "@/lib/i18n/server";

export const dynamic = "force-dynamic";

const PAGE_SIZE = 50;

interface PageProps {
  searchParams: { q?: string; status?: string; recordStatus?: string; page?: string };
}

export default async function PaymentsPage(props: Async<PageProps>) {
  const { tp } = await getT();
  const { searchParams } = await unwrapProps(props);
  const user = await requirePermission(PERMISSIONS.VIEW_FINANCE);
  const canEdit = await userHasPermission(user.id, PERMISSIONS.EDIT_FINANCE);

  const q = searchParams.q?.trim() ?? "";
  const recordStatus = searchParams.recordStatus === "ARCHIVED" ? "ARCHIVED" : "ACTIVE";

  const status = (["UNPAID", "PARTIALLY_PAID", "PAID", "REFUNDED"] as const).find((x) => x === searchParams.status);
  const where = {
    recordStatus,
    ...(status ? { status } : {}),
    ...(q
      ? {
          OR: [
            { client: { fullName: { contains: q, mode: "insensitive" } } },
            { paymentMethod: { contains: q, mode: "insensitive" } },
            { job: { jobNumber: { contains: q, mode: "insensitive" } } },
            { invoiceNumber: { contains: q, mode: "insensitive" } }
          ]
        }
      : {})
  } satisfies Prisma.PaymentWhereInput;
  const total = await prisma.payment.count({ where });
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const page = Math.min(totalPages, Math.max(1, Math.floor(Number(searchParams.page)) || 1));
  const pageHref = (n: number) =>
    `/payments?${new URLSearchParams({ ...(q ? { q } : {}), ...(status ? { status } : {}), ...(recordStatus === "ARCHIVED" ? { recordStatus } : {}), ...(n > 1 ? { page: String(n) } : {}) })}`;

  const payments = await prisma.payment.findMany({
    where,
    include: { client: true, job: true },
    orderBy: { createdAt: "desc" },
    skip: (page - 1) * PAGE_SIZE,
    take: PAGE_SIZE
  });

  const piutang = await prisma.payment.aggregate({
    where: { recordStatus: "ACTIVE", status: { in: ["UNPAID", "PARTIALLY_PAID"] } },
    _sum: { remainingAmount: true }
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-foreground">{tp("Pembayaran")}</h1>
          <p className="text-sm text-muted-foreground">
            {tp("Tagihan per pekerjaan; setiap uang masuk dibuatkan kuitansi bernomor. Piutang berjalan:")}{" "}
            <span className="font-medium text-foreground">{formatCurrency(piutang._sum.remainingAmount ?? 0)}</span>
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/payments/titipan" className="rounded-md border border-border px-4 py-2 text-sm font-medium text-foreground hover:bg-muted">
            {tp("Buku Titipan")}
          </Link>
          <Link href="/payments/tarif" className="rounded-md border border-border px-4 py-2 text-sm font-medium text-foreground hover:bg-muted">
            {tp("Daftar Tarif")}
          </Link>
          {canEdit && (
            <Link href="/payments/new" scroll={false} className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:opacity-90">
              {tp("+ Buat Tagihan")}
            </Link>
          )}
        </div>
      </div>

      <Card className="!p-0">
        <div className="flex flex-col gap-3 border-b border-border p-4 sm:flex-row sm:items-center sm:justify-between">
          <FilterForm className="flex w-full flex-wrap gap-2 sm:max-w-xl">
            <input
              type="text"
              name="q"
              defaultValue={q}
              placeholder={tp("Cari klien, nomor pekerjaan, metode...")}
              className="min-w-[200px] flex-1 rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30"
            />
            <select name="status" defaultValue={searchParams.status ?? ""} className="rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground">
              <option value="">{tp("Semua Status")}</option>
              <option value="UNPAID">{tp("Belum Bayar")}</option>
              <option value="PARTIALLY_PAID">{tp("Bayar Sebagian")}</option>
              <option value="PAID">{tp("Lunas")}</option>
              <option value="REFUNDED">{tp("Refund")}</option>
            </select>
            {recordStatus === "ARCHIVED" && <input type="hidden" name="recordStatus" value="ARCHIVED" />}
          </FilterForm>

          <div className="flex gap-1 rounded-md bg-muted p-1 text-sm">
            <Link
              href={`/payments${q ? `?q=${encodeURIComponent(q)}` : ""}`}
              className={`rounded px-3 py-1 ${recordStatus === "ACTIVE" ? "bg-background font-medium text-foreground shadow-sm" : "text-muted-foreground"}`}
            >
              {tp("Aktif")}
            </Link>
            <Link
              href={`/payments?recordStatus=ARCHIVED${q ? `&q=${encodeURIComponent(q)}` : ""}`}
              className={`rounded px-3 py-1 ${recordStatus === "ARCHIVED" ? "bg-background font-medium text-foreground shadow-sm" : "text-muted-foreground"}`}
            >
              {tp("Arsip")}
            </Link>
          </div>
        </div>

        {payments.length === 0 ? (
          <div className="p-6">
            <EmptyState title={tp("Belum ada tagihan.")} />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="table-stack w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs uppercase tracking-wide text-muted-foreground">
                  <th className="px-4 py-3 font-medium">{tp("No. Tagihan")}</th>
                  <th className="px-4 py-3 font-medium">{tp("Klien")}</th>
                  <th className="px-4 py-3 font-medium">{tp("Pekerjaan")}</th>
                  <th className="px-4 py-3 font-medium">{tp("Total")}</th>
                  <th className="px-4 py-3 font-medium">{tp("Dibayar")}</th>
                  <th className="px-4 py-3 font-medium">{tp("Sisa")}</th>
                  <th className="px-4 py-3 font-medium">{tp("Tanggal")}</th>
                  <th className="px-4 py-3 font-medium">{tp("Status")}</th>
                  <th className="px-4 py-3 font-medium"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {payments.map((p) => (
                  <tr key={p.id} className="hover:bg-muted/50">
                    <td data-label={tp("No. Tagihan")} className="px-4 py-3">
                      <Link href={`/payments/${p.id}`} className="font-medium text-primary hover:underline">
                        {p.invoiceNumber ?? tp("Lihat")}
                      </Link>
                    </td>
                    <td data-label={tp("Klien")} className="px-4 py-3">
                      <Link href={`/clients/${p.client.id}`} className="font-medium text-foreground hover:underline">
                        {p.client.fullName}
                      </Link>
                    </td>
                    <td data-label={tp("Pekerjaan")} className="px-4 py-3 text-muted-foreground">
                      {p.job ? (
                        <Link href={`/jobs/${p.job.id}`} className="hover:underline">
                          {p.job.jobNumber}
                        </Link>
                      ) : (
                        "-"
                      )}
                    </td>
                    <td data-label={tp("Total")} className="px-4 py-3 text-foreground">{formatCurrency(p.totalAmount)}</td>
                    <td data-label={tp("Dibayar")} className="px-4 py-3 text-foreground">{formatCurrency(p.paidAmount)}</td>
                    <td data-label={tp("Sisa")} className="px-4 py-3 text-foreground">{formatCurrency(p.remainingAmount)}</td>
                    <td data-label={tp("Tanggal")} className="px-4 py-3 text-muted-foreground">{formatDate(p.paymentDate)}</td>
                    <td data-label={tp("Status")} className="px-4 py-3">
                      <span className="rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium text-foreground">
                        {tp(formatStatusLabel(p.status))}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      {canEdit && (
                        <div className="flex items-center justify-end gap-3 text-xs">
                          <Link href={`/payments/${p.id}`} className="font-medium text-primary hover:underline">
                            {tp("Catat bayar / kuitansi")}
                          </Link>
                          {recordStatus === "ACTIVE" ? (
                            <form action={archivePayment.bind(null, p.id)}>
                              <button type="submit" className="font-medium text-status-overdue hover:underline">
                                {tp("Arsipkan")}
                              </button>
                            </form>
                          ) : (
                            <form action={restorePayment.bind(null, p.id)}>
                              <button type="submit" className="font-medium text-foreground hover:underline">
                                {tp("Pulihkan")}
                              </button>
                            </form>
                          )}
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <Pager
          page={page}
          totalPages={totalPages}
          summary={`${tp("Halaman")} ${page} ${tp("dari")} ${totalPages} (${total} ${tp("data")})`}
          prevLabel={tp("Sebelumnya")}
          nextLabel={tp("Berikutnya")}
          hrefFor={pageHref}
        />
      </Card>
    </div>
  );
}
