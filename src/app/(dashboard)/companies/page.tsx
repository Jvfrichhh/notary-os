import { FilterForm } from "@/components/ui/FilterForm";
import Link from "next/link";
import { Plus } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { requirePermission } from "@/lib/session";
import { PERMISSIONS, userHasPermission } from "@/lib/permissions";
import { unwrapProps, type Async } from "@/lib/pageProps";
import { getT } from "@/lib/i18n/server";
import { getJakartaToday } from "@/lib/format";
import { companyDuties, DUTY_TONE } from "@/lib/companyCompliance";
import { holdersOf, officersOf, totalShares } from "@/lib/companies";

export const dynamic = "force-dynamic";

export default async function CompaniesPage(props: Async<{ searchParams: { q?: string } }>) {
  const { searchParams } = await unwrapProps(props);
  const user = await requirePermission(PERMISSIONS.VIEW_CLIENTS);
  const canEdit = await userHasPermission(user.id, PERMISSIONS.EDIT_CLIENTS);
  const { tp } = await getT();
  const q = searchParams.q?.trim() ?? "";
  const today = getJakartaToday();
  const rows = await prisma.company.findMany({
    where: { recordStatus: "ACTIVE", ...(q ? { OR: [{ nama: { contains: q, mode: "insensitive" } }, { npwp: { contains: q } }, { nib: { contains: q } }] } : {}) },
    orderBy: { nama: "asc" },
    take: 300,
    include: { _count: { select: { jobs: { where: { recordStatus: "ACTIVE" } } } } }
  });
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-foreground">{tp("Data Perseroan")}</h1>
          <p className="text-sm text-muted-foreground">{tp("Data badan usaha klien: akta pendirian, SK, modal, pemegang saham, pengurus. Mengisi otomatis draft PKR & peralihan saham, dan diperbarui setelah aktanya disahkan.")}</p>
        </div>
        {canEdit && (
          <Link href="/companies/new" scroll={false} className="flex items-center gap-1.5 rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:opacity-90">
            <Plus className="h-4 w-4" /> {tp("Tambah")}
          </Link>
        )}
      </div>
      <FilterForm className="max-w-sm">
        <input name="q" defaultValue={q} placeholder={tp("Cari nama, NPWP, NIB...")} className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm" />
      </FilterForm>
      <div className="surface overflow-x-auto rounded-xl border border-border">
        <table className="w-full min-w-[900px] text-sm">
          <thead>
            <tr className="border-b border-border text-left text-xs uppercase tracking-wide text-muted-foreground">
              <th className="px-4 py-2">{tp("Nama")}</th>
              <th className="px-4 py-2">{tp("Kedudukan")}</th>
              <th className="px-4 py-2">{tp("Pemegang saham")}</th>
              <th className="px-4 py-2">{tp("Pengurus")}</th>
              <th className="px-4 py-2">{tp("Kewajiban tahunan")}</th>
              <th className="px-4 py-2">{tp("Pekerjaan")}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((c) => {
              const h = holdersOf(c.pemegangSaham);
              const o = officersOf(c.pengurus);
              return (
                <tr key={c.id} className="border-b border-border last:border-0">
                  <td className="px-4 py-2">
                    <Link href={`/companies/${c.id}`} className="font-semibold text-foreground hover:text-primary">
                      {c.jenis} {c.nama}
                    </Link>
                  </td>
                  <td className="px-4 py-2 text-muted-foreground">{c.kedudukan ?? "—"}</td>
                  <td className="px-4 py-2 text-muted-foreground">{h.length ? `${h.length} ${tp("orang")} · ${totalShares(h).toLocaleString("id-ID")} ${tp("saham")}` : "—"}</td>
                  <td className="px-4 py-2 text-muted-foreground">{o.map((x) => `${x.nama} (${x.jabatan})`).join(", ") || "—"}</td>
                  <td className="px-4 py-2">
                    <div className="flex flex-col items-start gap-1">
                      {companyDuties(c, today).map((d) => (
                        <span key={d.text} className={`rounded-full px-2 py-0.5 text-xs font-medium ${DUTY_TONE[d.tone]}`}>
                          {tp(d.text, d.args)}
                        </span>
                      ))}
                    </div>
                  </td>
                  <td className="px-4 py-2 text-muted-foreground">{c._count.jobs}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!rows.length && <p className="p-6 text-center text-sm text-muted-foreground">{q ? tp("Tidak ada yang cocok.") : tp("Belum ada Data Perseroan. Tambahkan dari sini atau dari halaman pekerjaan.")}</p>}
      </div>
    </div>
  );
}
