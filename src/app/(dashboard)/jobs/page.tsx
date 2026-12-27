import { KanbanBoard } from "@/components/jobs/KanbanBoard";
import { isNotary } from "@/lib/trash";
import { FilterForm } from "@/components/ui/FilterForm";
import Link from "next/link";
import { Plus } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { requirePermission } from "@/lib/session";
import { PERMISSIONS, userHasPermission } from "@/lib/permissions";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { classifyDeadline, formatDate, formatStatusLabel, getJakartaToday } from "@/lib/format";
import { JOB_STATUSES, boardTargets } from "@/lib/jobStatus";
import { cn } from "@/lib/utils";
import { unwrapProps, type Async } from "@/lib/pageProps";
import { getT } from "@/lib/i18n/server";
import { Pager } from "@/components/ui/Pager";
import type { Prisma } from "@prisma/client";

const PAGE_SIZE = 50;
/** Kanban menampilkan semua kolom sekaligus; dibatasi supaya tetap ringan. */
const KANBAN_LIMIT = 300;

export const dynamic = "force-dynamic";

interface JobsPageProps {
  searchParams: { view?: string; q?: string; status?: string; mine?: string; nopic?: string; late?: string; page?: string };
}

export default async function JobsPage(props: Async<JobsPageProps>) {
  const { tp } = await getT();
  const { searchParams } = await unwrapProps(props);
  const user = await requirePermission(PERMISSIONS.VIEW_JOBS);
  const canCreate = await userHasPermission(user.id, PERMISSIONS.CREATE_JOBS);
  const [canEdit, notary] = await Promise.all([userHasPermission(user.id, PERMISSIONS.EDIT_JOBS), isNotary(user.id)]);

  const view = searchParams.view === "kanban" ? "kanban" : "table";
  const q = searchParams.q?.trim() ?? "";
  const mine = searchParams.mine === "1";
  const statusFilter = JOB_STATUSES.find((s) => s === searchParams.status);
  const noPic = searchParams.nopic === "1";
  const late = searchParams.late === "1";
  const page = Math.max(1, Math.floor(Number(searchParams.page) || 1));

  const where: Prisma.JobWhereInput = {
      recordStatus: "ACTIVE",
      ...(mine ? { picId: user.id } : {}),
      ...(noPic || late ? { status: { notIn: ["COMPLETED", "CANCELLED"] } } : {}),
      ...(noPic ? { picId: null } : {}),
      ...(late ? { deadline: { lt: getJakartaToday() } } : {}),
      ...(statusFilter ? { status: statusFilter } : {}),
      ...(q
        ? {
            OR: [
              { jobNumber: { contains: q, mode: "insensitive" } },
              { description: { contains: q, mode: "insensitive" } },
              { client: { fullName: { contains: q, mode: "insensitive" } } },
              { parties: { some: { client: { fullName: { contains: q, mode: "insensitive" } } } } },
              { serviceType: { name: { contains: q, mode: "insensitive" } } },
              { pic: { name: { contains: q, mode: "insensitive" } } }
            ]
          }
        : {})
  };
  const open: Prisma.JobWhereInput = { recordStatus: "ACTIVE", status: { notIn: ["COMPLETED", "CANCELLED"] } };
  const [total, lateCount, noPicCount] = await Promise.all([
    prisma.job.count({ where }),
    prisma.job.count({ where: { ...open, deadline: { lt: getJakartaToday() } } }),
    prisma.job.count({ where: { ...open, picId: null } })
  ]);
  const totalPages = view === "kanban" ? 1 : Math.max(1, Math.ceil(total / PAGE_SIZE));
  const skip: number = view === "kanban" ? 0 : (Math.min(page, totalPages) - 1) * PAGE_SIZE;
  const take: number = view === "kanban" ? KANBAN_LIMIT : PAGE_SIZE;
  const jobs = await prisma.job.findMany({
    where,
    orderBy: late ? { deadline: "asc" } : { createdAt: "desc" },
    select: {
      id: true,
      jobNumber: true,
      description: true,
      status: true,
      deadline: true,
      client: { select: { id: true, fullName: true } },
      pic: { select: { name: true } },
      serviceType: { select: { name: true } }
    },
    skip,
    take
  });

  const qsSuffix = `${q ? `&q=${encodeURIComponent(q)}` : ""}${mine ? "&mine=1" : ""}${noPic ? "&nopic=1" : ""}${late ? "&late=1" : ""}${statusFilter ? `&status=${statusFilter}` : ""}`;
  const pageHref = (n: number) => `/jobs?view=table${qsSuffix}${n > 1 ? `&page=${n}` : ""}`;
  const filterLink = (opts: { mine?: boolean; status?: string; nopic?: boolean; late?: boolean }) => {
    const p = new URLSearchParams();
    if (view === "kanban") p.set("view", "kanban");
    if (q) p.set("q", q);
    if (opts.mine) p.set("mine", "1");
    if (opts.nopic) p.set("nopic", "1");
    if (opts.late) p.set("late", "1");
    if (opts.status) p.set("status", opts.status);
    const qs = p.toString();
    return `/jobs${qs ? `?${qs}` : ""}`;
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-foreground">{tp("Daftar Pekerjaan")}</h1>
          <p className="text-sm text-muted-foreground">{tp("Seluruh pekerjaan aktif kantor")}</p>
        </div>
        {canCreate && (
          <Link
            href="/clients/new" scroll={false}
            className="flex items-center gap-1.5 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:opacity-90"
          >
            <Plus className="h-4 w-4" />
            {tp("Tambah Klien & Pekerjaan")}
          </Link>
        )}
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <FilterForm className="w-full sm:max-w-xs">
          <input
            type="text"
            name="q"
            defaultValue={q}
            placeholder={tp("Cari nomor pekerjaan, klien, deskripsi...")}
            className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30"
          />
          {view === "kanban" && <input type="hidden" name="view" value="kanban" />}
          {mine && <input type="hidden" name="mine" value="1" />}
          {statusFilter && <input type="hidden" name="status" value={statusFilter} />}
          {noPic && <input type="hidden" name="nopic" value="1" />}
          {late && <input type="hidden" name="late" value="1" />}
        </FilterForm>

        <div className="flex flex-wrap gap-1 text-xs">
          {[
            { label: tp("Semua"), href: filterLink({}), active: !mine && !noPic && !late && !statusFilter },
            { label: tp("Job Saya"), href: filterLink({ mine: true }), active: mine && !statusFilter },
            { label: `${tp("Belum ada PIC")} (${noPicCount})`, href: filterLink({ nopic: true }), active: noPic && !statusFilter },
            { label: `${tp("Terlambat")} (${lateCount})`, href: filterLink({ late: true }), active: late && !statusFilter },
            { label: tp("Menunggu Persetujuan"), href: filterLink({ status: "REVIEW" }), active: statusFilter === "REVIEW" },
            { label: tp("Siap Tanda Tangan"), href: filterLink({ status: "READY_FOR_SIGNING" }), active: statusFilter === "READY_FOR_SIGNING" },
            // Filter status dari Dashboard tetap terlihat; klik untuk melepasnya.
            ...(statusFilter && statusFilter !== "REVIEW" && statusFilter !== "READY_FOR_SIGNING"
              ? [{ label: `${tp("Status")}: ${tp(formatStatusLabel(statusFilter))} ✕`, href: filterLink({}), active: true }]
              : [])
          ].map((f) => (
            <Link
              key={f.label}
              href={f.href}
              className={cn(
                "rounded-full border px-3 py-1",
                f.active ? "border-primary bg-primary/10 font-medium text-primary" : "border-border text-muted-foreground hover:bg-muted"
              )}
            >
              {f.label}
            </Link>
          ))}
        </div>

        <div className="flex gap-1 rounded-md bg-muted p-1 text-sm">
          <Link
            href={`/jobs?view=table${qsSuffix}`}
            className={cn("rounded px-3 py-1", view === "table" ? "bg-background font-medium text-foreground shadow-sm" : "text-muted-foreground")}
          >
            {tp("Tabel")}
          </Link>
          <Link
            href={`/jobs?view=kanban${qsSuffix}`}
            className={cn("rounded px-3 py-1", view === "kanban" ? "bg-background font-medium text-foreground shadow-sm" : "text-muted-foreground")}
          >
            {tp("Kanban")}
          </Link>
        </div>
      </div>

      {jobs.length === 0 ? (
        <Card>
          <EmptyState
            title={q || mine || noPic || late || statusFilter ? tp("Tidak ada pekerjaan untuk filter ini.") : tp("Belum ada pekerjaan.")}
            actionLabel={canCreate && !q && !mine && !noPic && !late && !statusFilter ? tp("Tambah Klien & Pekerjaan") : undefined}
            actionHref="/clients/new"
          />
        </Card>
      ) : view === "kanban" ? (
        <>
        {total > KANBAN_LIMIT && (
          <p className="text-xs text-muted-foreground">
            {tp("Menampilkan")} {KANBAN_LIMIT} {tp("pekerjaan terbaru dari")} {total}. {tp("Pakai tampilan Tabel atau pencarian untuk yang lebih lama.")}
          </p>
        )}
        <KanbanBoard
          columns={JOB_STATUSES.map((status) => ({ status, label: tp(formatStatusLabel(status)) }))}
          cards={jobs.map((job) => ({
            id: job.id,
            jobNumber: job.jobNumber,
            client: job.client.fullName,
            service: job.serviceType?.name ?? null,
            pic: job.pic?.name ?? null,
            status: job.status,
            tone: classifyDeadline(job.deadline, job.status),
            deadline: formatDate(job.deadline),
            targets: canEdit ? boardTargets(job.status, notary) : []
          }))}
        />
        </>
      ) : (
        <Card className="!p-0">
          <div className="overflow-x-auto">
            <table className="table-stack w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs uppercase tracking-wide text-muted-foreground">
                  <th className="px-4 py-3 font-medium">{tp("Pekerjaan")}</th>
                  <th className="px-4 py-3 font-medium">{tp("Klien")}</th>
                  <th className="px-4 py-3 font-medium">{tp("Layanan")}</th>
                  <th className="px-4 py-3 font-medium">{tp("Tenggat")}</th>
                  <th className="px-4 py-3 font-medium">{tp("Status")}</th>
                  <th className="px-4 py-3 font-medium">{tp("PIC")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {jobs.map((job) => (
                  <tr key={job.id} className="hover:bg-muted/50">
                    <td data-label={tp("Pekerjaan")} className="px-4 py-3">
                      <Link href={`/jobs/${job.id}`} className="font-medium text-foreground hover:underline">
                        {job.jobNumber}
                      </Link>
                      <p className="line-clamp-1 text-xs text-muted-foreground">{job.description}</p>
                    </td>
                    <td data-label={tp("Klien")} className="px-4 py-3">
                      <Link href={`/clients/${job.client.id}`} className="text-foreground hover:underline">
                        {job.client.fullName}
                      </Link>
                    </td>
                    <td data-label={tp("Layanan")} className="px-4 py-3 text-muted-foreground">{job.serviceType?.name ?? "-"}</td>
                    <td data-label={tp("Tenggat")} className="px-4 py-3">
                      <StatusBadge tone={classifyDeadline(job.deadline, job.status)} label={formatDate(job.deadline)} />
                    </td>
                    <td data-label={tp("Status")} className="px-4 py-3 text-muted-foreground">{tp(formatStatusLabel(job.status))}</td>
                    <td data-label={tp("PIC")} className="px-4 py-3 text-muted-foreground">{job.pic?.name ?? "-"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pager
            page={Math.min(page, totalPages)}
            totalPages={totalPages}
            summary={`${tp("Halaman")} ${Math.min(page, totalPages)} ${tp("dari")} ${totalPages} (${total} ${tp("pekerjaan")})`}
            prevLabel={tp("Sebelumnya")}
            nextLabel={tp("Berikutnya")}
            hrefFor={pageHref}
          />
        </Card>
      )}
    </div>
  );
}
