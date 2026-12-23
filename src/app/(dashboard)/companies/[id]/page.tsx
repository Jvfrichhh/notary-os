import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requirePermission } from "@/lib/session";
import { PERMISSIONS, userHasPermission } from "@/lib/permissions";
import { unwrapProps, type Async } from "@/lib/pageProps";
import { getT } from "@/lib/i18n/server";
import { Card } from "@/components/ui/Card";
import { Popup } from "@/components/popup/Popup";
import { Facts } from "@/components/ui/Facts";
import { holdersOf, officersOf } from "@/lib/companies";
import { CompanyForm } from "@/components/companies/CompanyForm";
import { companyToForm } from "@/lib/companyForm";
import { formatCurrency, formatDate, formatStatusLabel, getJakartaToday } from "@/lib/format";
import { companyDuties } from "@/lib/companyCompliance";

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
  const client = c.clientId ? await prisma.client.findUnique({ where: { id: c.clientId }, select: { id: true, fullName: true } }) : null;
  const holders = holdersOf(c.pemegangSaham);
  const total = holders.reduce((n, h) => n + h.jumlah, 0);
  const history = await prisma.auditLog.findMany({ where: { entityType: "Company", entityId: c.id }, orderBy: { timestamp: "desc" }, take: 10, include: { user: { select: { name: true } } } });
  return (
    <div className="max-w-4xl space-y-5">
      <Link href="/companies" className="text-xs text-muted-foreground hover:text-foreground">
        ← {tp("Data Perseroan")}
      </Link>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="break-words text-2xl font-extrabold tracking-tight text-foreground">
          {c.jenis} {c.nama}
        </h1>
        {canEdit && (
          <Popup trigger={tp("Edit")} title={`${tp("Edit")} ${c.jenis} ${c.nama}`} wide>
            <CompanyForm initial={companyToForm(c)} clients={clients.map((x) => ({ id: x.id, name: x.fullName }))} />
          </Popup>
        )}
      </div>
      <Card>
        <Facts
          items={[
            { label: tp("Tempat kedudukan"), value: c.kedudukan },
            {
              label: tp("Klien terkait"),
              value: client && (
                <Link href={`/clients/${client.id}`} className="text-primary hover:underline">
                  {client.fullName}
                </Link>
              )
            },
            { label: tp("Alamat"), value: c.alamat, wide: true },
            { label: "NPWP", value: c.npwp },
            { label: "NIB", value: c.nib },
            { label: tp("Akta pendirian & pengesahannya"), value: c.aktaPendirian, wide: true },
            { label: tp("Perubahan anggaran dasar terakhir"), value: c.aktaPerubahan, wide: true },
            { label: tp("Modal dasar"), value: c.modalDasar && formatCurrency(c.modalDasar) },
            { label: tp("Modal disetor"), value: c.modalDisetor && formatCurrency(c.modalDisetor) },
            { label: tp("Nilai nominal per saham"), value: c.nilaiNominal && formatCurrency(c.nilaiNominal) },
            { label: tp("Pemegang saham"), value: holders.map((h) => `${h.nama} — ${h.jumlah.toLocaleString("id-ID")} ${tp("saham")}${total ? ` (${((h.jumlah / total) * 100).toFixed(1)}%)` : ""}`).join("\n"), wide: true },
            { label: tp("Pengurus"), value: officersOf(c.pengurus).map((o) => `${o.jabatan}: ${o.nama}`).join("\n"), wide: true },
            { label: tp("Kewajiban tahunan"), value: companyDuties(c, getJakartaToday()).map((d) => tp(d.text, d.args)).join("\n"), wide: true },
            { label: tp("Catatan"), value: c.notes, wide: true }
          ]}
        />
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
