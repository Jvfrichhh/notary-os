import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requirePermission } from "@/lib/session";
import { PERMISSIONS, userHasPermission } from "@/lib/permissions";
import { unwrapProps, type Async } from "@/lib/pageProps";
import { getT } from "@/lib/i18n/server";
import { Card } from "@/components/ui/Card";
import { CompanyForm } from "@/components/companies/CompanyForm";
import { companyToForm } from "@/lib/companyForm";
import { formatDate, formatStatusLabel } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function CompanyPage(props: Async<{ params: { id: string } }>) {
  const { params } = await unwrapProps(props);
  const user = await requirePermission(PERMISSIONS.VIEW_CLIENTS);
  const canEdit = await userHasPermission(user.id, PERMISSIONS.EDIT_CLIENTS);
  const { tp } = await getT();
  const c = await prisma.company.findUnique({
    where: { id: params.id },
    include: { jobs: { where: { recordStatus: "ACTIVE" }, orderBy: { createdAt: "desc" }, take: 30, select: { id: true, jobNumber: true, status: true, createdAt: true, serviceType: { select: { name: true } } } } }
  });
  if (!c || c.recordStatus === "TRASHED") notFound();
  const clients = canEdit ? await prisma.client.findMany({ where: { status: "ACTIVE" }, orderBy: { fullName: "asc" }, take: 1000, select: { id: true, fullName: true } }) : [];
  const history = await prisma.auditLog.findMany({ where: { entityType: "Company", entityId: c.id }, orderBy: { timestamp: "desc" }, take: 10, include: { user: { select: { name: true } } } });
  return (
    <div className="max-w-4xl space-y-5">
      <Link href="/companies" className="text-xs text-muted-foreground hover:text-foreground">
        ← {tp("Data Perseroan")}
      </Link>
      <h1 className="text-2xl font-extrabold tracking-tight text-foreground">
        {c.jenis} {c.nama}
      </h1>
      <Card>
        {canEdit ? (
          <CompanyForm initial={companyToForm(c)} clients={clients.map((x) => ({ id: x.id, name: x.fullName }))} />
        ) : (
          <p className="text-sm text-muted-foreground">{tp("Anda hanya bisa melihat data ini.")}</p>
        )}
      </Card>
      <Card>
        <h2 className="mb-3 text-base font-bold text-foreground">{tp("Pekerjaan")}</h2>
        {c.jobs.length ? (
          <ul className="divide-y divide-border text-sm">
            {c.jobs.map((j) => (
              <li key={j.id} className="flex justify-between gap-3 py-2">
                <Link href={`/jobs/${j.id}`} className="font-medium text-foreground hover:text-primary">
                  {j.serviceType?.name ?? j.jobNumber}
                </Link>
                <span className="text-muted-foreground">
                  {j.jobNumber} · {tp(formatStatusLabel(j.status))} · {formatDate(j.createdAt)}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">{tp("Belum ada pekerjaan yang dihubungkan.")}</p>
        )}
      </Card>
      {history.length > 0 && (
        <Card>
          <h2 className="mb-3 text-base font-bold text-foreground">{tp("Riwayat perubahan")}</h2>
          <ul className="space-y-1 text-sm text-muted-foreground">
            {history.map((h) => (
              <li key={h.id}>
                {formatDate(h.timestamp)} · {h.action === "company_updated_from_deed" ? tp("Diperbarui otomatis dari akta") : h.action === "company_created" ? tp("Dibuat") : tp("Diubah")}
                {h.user?.name ? ` · ${h.user.name}` : ""}
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
