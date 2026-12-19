import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requirePermission } from "@/lib/session";
import { PERMISSIONS, userHasPermission } from "@/lib/permissions";
import { getT } from "@/lib/i18n/server";
import { TarifForm } from "@/components/payments/TarifForm";

export const dynamic = "force-dynamic";

/** Daftar Tarif: honorarium & biaya instansi standar per jenis layanan (mengisi awal tagihan baru). */
export default async function TarifPage() {
  const user = await requirePermission(PERMISSIONS.VIEW_FINANCE);
  const canEdit = await userHasPermission(user.id, PERMISSIONS.EDIT_FINANCE);
  const { tp } = await getT();
  const types = await prisma.serviceType.findMany({
    where: { isActive: true },
    orderBy: [{ category: "asc" }, { name: "asc" }],
    select: { id: true, name: true, category: true, feeDefault: true, agencyFeeDefault: true, defaultDeadlineDays: true, _count: { select: { jobs: true } } }
  });
  return (
    <div className="max-w-4xl space-y-5">
      <div>
        <Link href="/payments" className="text-xs text-muted-foreground hover:text-foreground">
          ← {tp("Pembayaran")}
        </Link>
        <h1 className="text-2xl font-extrabold tracking-tight text-foreground">{tp("Daftar Tarif")}</h1>
        <p className="text-sm text-muted-foreground">
          {tp("Honorarium dan biaya instansi standar per jenis layanan. Saat membuat pekerjaan dan tagihan, biaya dan target selesai terisi otomatis dari sini (tetap bisa diubah). Tenggat kosong = 14 hari.")}
        </p>
      </div>
      <TarifForm
        canEdit={canEdit}
        rows={types.map((t) => ({
          id: t.id,
          name: t.name,
          category: t.category,
          fee: t.feeDefault ? Number(t.feeDefault) : null,
          agency: t.agencyFeeDefault ? Number(t.agencyFeeDefault) : null,
          days: t.defaultDeadlineDays,
          jobs: t._count.jobs
        }))}
      />
    </div>
  );
}
