import Link from "next/link";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requirePermission } from "@/lib/session";
import { PERMISSIONS } from "@/lib/permissions";
import { unwrapProps, type Async } from "@/lib/pageProps";
import { getT } from "@/lib/i18n/server";
import { OldDeedsTable } from "@/components/archive/OldDeedsTable";

export const dynamic = "force-dynamic";

/** Input Akta Lama: isi nomor & tanggal akta untuk banyak pekerjaan sekaligus. */
export default async function OldDeedsPage(props: Async<{ searchParams: { service?: string; q?: string; status?: string } }>) {
  const { searchParams } = await unwrapProps(props);
  await requirePermission(PERMISSIONS.EDIT_MINUTA);
  const { tp } = await getT();
  const q = searchParams.q?.trim() ?? "";
  const where: Prisma.JobWhereInput = {
    recordStatus: "ACTIVE",
    status: searchParams.status === "all" ? undefined : { not: "CANCELLED" },
    deeds: { none: { recordStatus: { not: "TRASHED" } } },
    ppatDeeds: { none: {} },
    ...(searchParams.service ? { serviceTypeId: searchParams.service } : {}),
    ...(q
      ? {
          OR: [
            { jobNumber: { contains: q, mode: "insensitive" } },
            { description: { contains: q, mode: "insensitive" } },
            { client: { fullName: { contains: q, mode: "insensitive" } } },
            { client: { companyName: { contains: q, mode: "insensitive" } } }
          ]
        }
      : {})
  };
  const [jobs, total, services] = await Promise.all([
    prisma.job.findMany({
      where,
      orderBy: { createdAt: "asc" },
      take: 200,
      select: { id: true, jobNumber: true, description: true, status: true, createdAt: true, client: { select: { fullName: true } }, serviceType: { select: { name: true } } }
    }),
    prisma.job.count({ where }),
    prisma.serviceType.findMany({ where: { jobs: { some: { recordStatus: "ACTIVE" } } }, orderBy: { name: "asc" }, select: { id: true, name: true } })
  ]);
  return (
    <div className="space-y-5">
      <div>
        <Link href="/archive" className="text-xs text-muted-foreground hover:text-foreground">
          ← {tp("Lemari Arsip")}
        </Link>
        <h1 className="text-2xl font-extrabold tracking-tight text-foreground">{tp("Input Akta Lama")}</h1>
        <p className="max-w-3xl text-sm text-muted-foreground">
          {tp("Daftar pekerjaan yang belum punya nomor akta. Isi nomor dan tanggal akta dari buku repertorium/minuta, lalu Simpan sekali. Baris yang dibiarkan kosong tidak disimpan. Akta yang sudah tersimpan hilang dari daftar ini dan muncul di halaman klien, pekerjaan, dan Lemari Arsip.")}
        </p>
      </div>
      <form method="get" className="flex flex-wrap items-end gap-2">
        <label className="text-xs text-muted-foreground">
          {tp("Jenis layanan")}
          <select name="service" defaultValue={searchParams.service ?? ""} className="mt-1 block h-10 rounded-md border border-input bg-background px-3 text-sm">
            <option value="">{tp("Semua")}</option>
            {services.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs text-muted-foreground">
          {tp("Cari")}
          <input name="q" defaultValue={q} placeholder={tp("Klien / no. pekerjaan")} className="mt-1 block h-10 w-56 rounded-md border border-input bg-background px-3 text-sm" />
        </label>
        <button type="submit" className="h-10 rounded-md border border-border px-4 text-sm font-medium hover:bg-muted">
          {tp("Saring")}
        </button>
      </form>
      <OldDeedsTable
        total={total}
        rows={jobs.map((j) => ({
          id: j.id,
          number: j.jobNumber,
          client: j.client.fullName,
          service: j.serviceType?.name ?? "",
          description: j.description,
          open: j.status !== "COMPLETED" && j.status !== "CANCELLED",
          createdAt: j.createdAt.toISOString()
        }))}
      />
    </div>
  );
}
