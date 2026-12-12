import { redirect } from "next/navigation";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/session";
import { isNotary } from "@/lib/trash";
import { unwrapProps, type Async } from "@/lib/pageProps";
import { getT } from "@/lib/i18n/server";
import { CleanupJobs, type CleanupJob } from "@/components/cleanup/CleanupJobs";
import { CleanupPhones } from "@/components/cleanup/CleanupPhones";

export const dynamic = "force-dynamic";

interface Props {
  searchParams: { tab?: string; missing?: string; service?: string; idle?: string; q?: string };
}

/** Rapikan Data (khusus Notaris): pekerjaan yang datanya belum lengkap & klien tanpa nomor HP. */
export default async function CleanupPage(props: Async<Props>) {
  const { searchParams } = await unwrapProps(props);
  const user = await requireUser();
  if (!(await isNotary(user.id))) redirect("/dashboard?denied=1");
  const { tp } = await getT();
  const tab = searchParams.tab === "phones" ? "phones" : "jobs";

  const openJobs: Prisma.JobWhereInput = { recordStatus: "ACTIVE", status: { notIn: ["COMPLETED", "CANCELLED"] } };
  const [noPic, noDeadline, noPhone] = await Promise.all([
    prisma.job.count({ where: { ...openJobs, picId: null } }),
    prisma.job.count({ where: { ...openJobs, deadline: null } }),
    prisma.client.count({ where: { status: "ACTIVE", OR: [{ phone: null }, { phone: "" }] } })
  ]);

  const tabs = (
    <div className="flex gap-1 rounded-lg bg-muted p-1 text-sm">
      <a href="/cleanup" className={`rounded-md px-3 py-1.5 ${tab === "jobs" ? "bg-background font-semibold text-foreground shadow-sm" : "text-muted-foreground"}`}>
        {tp("Pekerjaan")} ({Math.max(noPic, noDeadline)})
      </a>
      <a href="/cleanup?tab=phones" className={`rounded-md px-3 py-1.5 ${tab === "phones" ? "bg-background font-semibold text-foreground shadow-sm" : "text-muted-foreground"}`}>
        {tp("Klien tanpa nomor HP")} ({noPhone})
      </a>
    </div>
  );

  const header = (
    <div className="space-y-3">
      <div>
        <h1 className="text-2xl font-extrabold tracking-tight text-foreground">{tp("Rapikan Data")}</h1>
        <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
          {tp("Khusus Notaris. Bereskan pekerjaan lama yang statusnya belum sesuai kenyataan (mis. sudah selesai tapi masih Diproses), isi PIC & tenggat, dan lengkapi nomor HP klien, supaya dashboard, pengingat, dan laporan bisa dipercaya. Perubahan massal tidak mengirim pemberitahuan ke klien; semuanya tercatat di log audit.")}
        </p>
      </div>
      {tabs}
    </div>
  );

  if (tab === "phones") {
    const clients = await prisma.client.findMany({
      where: {
        status: "ACTIVE",
        OR: [{ phone: null }, { phone: "" }],
        ...(searchParams.q ? { fullName: { contains: searchParams.q, mode: "insensitive" as const } } : {})
      },
      orderBy: { fullName: "asc" },
      take: 300,
      select: { id: true, fullName: true, clientNumber: true, companyName: true, _count: { select: { jobs: true } } }
    });
    return (
      <div className="space-y-5">
        {header}
        <CleanupPhones clients={clients.map((c) => ({ id: c.id, name: c.fullName, number: c.clientNumber, company: c.companyName, jobs: c._count.jobs }))} total={noPhone} />
      </div>
    );
  }

  const missing = searchParams.missing === "pic" || searchParams.missing === "deadline" || searchParams.missing === "all" ? searchParams.missing : "any";
  const idle = Number(searchParams.idle) > 0 ? Number(searchParams.idle) : 0;
  const where: Prisma.JobWhereInput = {
    ...openJobs,
    ...(missing === "pic" ? { picId: null } : missing === "deadline" ? { deadline: null } : missing === "any" ? { OR: [{ picId: null }, { deadline: null }] } : {}),
    ...(searchParams.service ? { serviceTypeId: searchParams.service } : {}),
    ...(idle ? { updatedAt: { lt: new Date(Date.now() - idle * 86400000) } } : {}),
    ...(searchParams.q
      ? {
          AND: [
            {
              OR: [
                { jobNumber: { contains: searchParams.q, mode: "insensitive" as const } },
                { description: { contains: searchParams.q, mode: "insensitive" as const } },
                { client: { fullName: { contains: searchParams.q, mode: "insensitive" as const } } }
              ]
            }
          ]
        }
      : {})
  };
  const [jobs, total, services, staff] = await Promise.all([
    prisma.job.findMany({
      where,
      orderBy: [{ createdAt: "asc" }],
      take: 300,
      select: {
        id: true,
        jobNumber: true,
        description: true,
        status: true,
        createdAt: true,
        updatedAt: true,
        deadline: true,
        client: { select: { fullName: true } },
        serviceType: { select: { name: true } },
        pic: { select: { name: true } },
        _count: { select: { documents: true, deeds: true, deedDrafts: true } }
      }
    }),
    prisma.job.count({ where }),
    prisma.serviceType.findMany({ where: { jobs: { some: openJobs } }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    prisma.user.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } })
  ]);

  const rows: CleanupJob[] = jobs.map((j) => ({
    id: j.id,
    number: j.jobNumber,
    title: j.serviceType?.name ?? j.description ?? "—",
    description: j.serviceType ? j.description : null,
    client: j.client.fullName,
    status: j.status,
    pic: j.pic?.name ?? null,
    deadline: j.deadline?.toISOString() ?? null,
    createdAt: j.createdAt.toISOString(),
    updatedAt: j.updatedAt.toISOString(),
    docs: j._count.documents,
    deeds: j._count.deeds,
    drafts: j._count.deedDrafts
  }));

  return (
    <div className="space-y-5">
      {header}
      <CleanupJobs
        rows={rows}
        total={total}
        services={services}
        staff={staff}
        filters={{ missing, service: searchParams.service ?? "", idle: idle ? String(idle) : "", q: searchParams.q ?? "" }}
        counts={{ noPic, noDeadline }}
      />
    </div>
  );
}
