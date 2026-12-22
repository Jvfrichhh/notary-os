import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requirePermission } from "@/lib/session";
import { PERMISSIONS } from "@/lib/permissions";
import { unwrapProps, type Async } from "@/lib/pageProps";
import { getT } from "@/lib/i18n/server";
import { Card } from "@/components/ui/Card";
import { CompanyForm } from "@/components/companies/CompanyForm";
import { companyToForm } from "@/lib/companyForm";

export const dynamic = "force-dynamic";

export default async function NewCompanyPage(props: Async<{ searchParams: { job?: string } }>) {
  const { searchParams } = await unwrapProps(props);
  await requirePermission(PERMISSIONS.EDIT_CLIENTS);
  const { tp } = await getT();
  const job = searchParams.job
    ? await prisma.job.findUnique({ where: { id: searchParams.job }, select: { id: true, client: { select: { id: true, fullName: true, companyName: true, city: true } } } })
    : null;
  const clients = await prisma.client.findMany({ where: { status: "ACTIVE" }, orderBy: { fullName: "asc" }, take: 1000, select: { id: true, fullName: true } });
  const guess = job?.client.companyName ?? "";
  const jenis = /^cv\b/i.test(guess) ? "CV" : /yayasan/i.test(guess) ? "Yayasan" : /koperasi/i.test(guess) ? "Koperasi" : "PT";
  return (
    <div className="max-w-3xl space-y-4">
      <Link data-page-back href={job ? `/jobs/${job.id}` : "/companies"} className="text-xs text-muted-foreground hover:text-foreground">
        ← {job ? tp("Kembali ke pekerjaan") : tp("Data Perseroan")}
      </Link>
      <h1 className="text-2xl font-extrabold tracking-tight text-foreground">{tp("Tambah Data Perseroan")}</h1>
      <Card>
        <CompanyForm
          initial={companyToForm(null, { nama: guess.replace(/^(pt|cv)\.?\s+/i, ""), jenis, clientId: job?.client.id ?? "", kedudukan: job?.client.city ?? "" })}
          clients={clients.map((c) => ({ id: c.id, name: c.fullName }))}
          linkJobId={job?.id}
        />
      </Card>
    </div>
  );
}
