import { FilterForm } from "@/components/ui/FilterForm";
import Link from "next/link";
import { Plus, Search } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { requirePermission } from "@/lib/session";
import { PERMISSIONS, userHasPermission } from "@/lib/permissions";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { unwrapProps, type Async } from "@/lib/pageProps";
import { getT } from "@/lib/i18n/server";
import { Pager } from "@/components/ui/Pager";
import type { Prisma } from "@prisma/client";

const PAGE_SIZE = 50;

export const dynamic = "force-dynamic";

interface ClientsPageProps {
  searchParams: { q?: string; status?: string; page?: string };
}

export default async function ClientsPage(props: Async<ClientsPageProps>) {
  const { tp } = await getT();
  const { searchParams } = await unwrapProps(props);
  const user = await requirePermission(PERMISSIONS.VIEW_CLIENTS);
  const canCreate = await userHasPermission(user.id, PERMISSIONS.CREATE_CLIENTS);

  const q = searchParams.q?.trim() ?? "";
  const statusFilter = searchParams.status === "ARCHIVED" ? "ARCHIVED" : "ACTIVE";

  const page = Math.max(1, Math.floor(Number(searchParams.page) || 1));
  const where: Prisma.ClientWhereInput = {
      status: statusFilter,
      ...(q
        ? {
            OR: [
              { fullName: { contains: q, mode: "insensitive" } },
              { clientNumber: { contains: q, mode: "insensitive" } },
              { phone: { contains: q, mode: "insensitive" } },
              { email: { contains: q, mode: "insensitive" } },
              { companyName: { contains: q, mode: "insensitive" } }
            ]
          }
        : {})
  };
  const total = await prisma.client.count({ where });
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const current = Math.min(page, totalPages);
  const pageHref = (n: number) => {
    const p = new URLSearchParams();
    if (q) p.set("q", q);
    if (statusFilter === "ARCHIVED") p.set("status", "ARCHIVED");
    if (n > 1) p.set("page", String(n));
    const qs = p.toString();
    return `/clients${qs ? `?${qs}` : ""}`;
  };
  const clients = await prisma.client.findMany({
    where,
    orderBy: { createdAt: "desc" },
    skip: (current - 1) * PAGE_SIZE,
    take: PAGE_SIZE,
    include: { _count: { select: { jobs: { where: { recordStatus: { not: "TRASHED" } } }, visits: true } } }
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-foreground">{tp("Klien")}</h1>
          <p className="text-sm text-muted-foreground">{tp("Daftar klien kantor notaris")}</p>
        </div>
        {canCreate && (
          <Link
            href="/clients/new" scroll={false}
            className="flex items-center gap-1.5 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:opacity-90"
          >
            <Plus className="h-4 w-4" />
            {tp("Tambah Klien")}
          </Link>
        )}
      </div>

      <Card className="!p-0">
        <div className="flex flex-col gap-3 border-b border-border p-4 sm:flex-row sm:items-center sm:justify-between">
          <FilterForm className="relative w-full sm:max-w-xs">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              type="text"
              name="q"
              defaultValue={q}
              placeholder={tp("Cari nama, no. klien, telepon, email...")}
              className="w-full rounded-md border border-border bg-background py-2 pl-8 pr-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30"
            />
            {statusFilter === "ARCHIVED" && <input type="hidden" name="status" value="ARCHIVED" />}
          </FilterForm>

          <div className="flex gap-1 rounded-md bg-muted p-1 text-sm">
            <Link
              href={`/clients${q ? `?q=${encodeURIComponent(q)}` : ""}`}
              className={`rounded px-3 py-1 ${
                statusFilter === "ACTIVE" ? "bg-background font-medium text-foreground shadow-sm" : "text-muted-foreground"
              }`}
            >
              {tp("Aktif")}
            </Link>
            <Link
              href={`/clients?status=ARCHIVED${q ? `&q=${encodeURIComponent(q)}` : ""}`}
              className={`rounded px-3 py-1 ${
                statusFilter === "ARCHIVED" ? "bg-background font-medium text-foreground shadow-sm" : "text-muted-foreground"
              }`}
            >
              {tp("Arsip")}
            </Link>
          </div>
        </div>

        {clients.length === 0 ? (
          <div className="p-6">
            <EmptyState title={q ? tp("Tidak ada klien yang cocok dengan \"{0}\".", [q]) : tp("Belum ada klien.")} />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="table-stack w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs uppercase tracking-wide text-muted-foreground">
                  <th className="px-4 py-3 font-medium">{tp("No. Klien")}</th>
                  <th className="px-4 py-3 font-medium">{tp("Nama")}</th>
                  <th className="px-4 py-3 font-medium">{tp("Tipe")}</th>
                  <th className="px-4 py-3 font-medium">{tp("Kontak")}</th>
                  <th className="px-4 py-3 font-medium">{tp("Kota")}</th>
                  <th className="px-4 py-3 font-medium">{tp("Pekerjaan")}</th>
                  <th className="px-4 py-3 font-medium"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {clients.map((c) => (
                  <tr key={c.id} className="hover:bg-muted/50">
                    <td data-label={tp("No. Klien")} className="px-4 py-3 font-medium text-foreground">{c.clientNumber}</td>
                    <td data-label={tp("Nama")} className="px-4 py-3">
                      <Link href={`/clients/${c.id}`} className="font-medium text-foreground hover:underline">
                        {c.fullName}
                      </Link>
                      {c.companyName && <p className="text-xs text-muted-foreground">{c.companyName}</p>}
                    </td>
                    <td data-label={tp("Tipe")} className="px-4 py-3 text-muted-foreground">{c.clientType ?? "-"}</td>
                    <td data-label={tp("Kontak")} className="px-4 py-3 text-muted-foreground">
                      <p>{c.phone ?? "-"}</p>
                      <p className="break-all text-xs">{c.email ?? ""}</p>
                    </td>
                    <td data-label={tp("Kota")} className="px-4 py-3 text-muted-foreground">{c.city ?? "-"}</td>
                    <td data-label={tp("Pekerjaan")} className="px-4 py-3 text-muted-foreground">{c._count.jobs}</td>
                    <td className="px-4 py-3 text-right">
                      {statusFilter === "ARCHIVED" ? (
                        <StatusBadge tone="archived" />
                      ) : (
                        <Link href={`/clients/${c.id}`} className="text-xs font-medium text-primary hover:underline">
                          {tp("Detail")}
                        </Link>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <Pager
          page={current}
          totalPages={totalPages}
          summary={`${tp("Halaman")} ${current} ${tp("dari")} ${totalPages} (${total} ${tp("klien")})`}
          prevLabel={tp("Sebelumnya")}
          nextLabel={tp("Berikutnya")}
          hrefFor={pageHref}
        />
      </Card>
    </div>
  );
}
