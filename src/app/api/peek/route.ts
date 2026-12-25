import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { PERMISSIONS, userHasPermission } from "@/lib/permissions";
import { classifyDeadline, formatDate, formatStatusLabel } from "@/lib/format";
import { getT } from "@/lib/i18n/server";

export const dynamic = "force-dynamic";

/** Ringkasan singkat klien / pekerjaan untuk kartu intip saat tautannya disorot kursor. */
export async function GET(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user || session.user.kind === "client" || session.user.revoked) return NextResponse.json({ error: "Anda harus login." }, { status: 401 });
  const type = req.nextUrl.searchParams.get("type");
  const id = req.nextUrl.searchParams.get("id") ?? "";
  if ((type !== "job" && type !== "client") || !/^[a-z0-9]{10,40}$/i.test(id)) return NextResponse.json({ error: "Parameter tidak valid." }, { status: 400 });
  if (!(await userHasPermission(session.user.id, type === "job" ? PERMISSIONS.VIEW_JOBS : PERMISSIONS.VIEW_CLIENTS))) return NextResponse.json({ error: "Akses ditolak." }, { status: 403 });
  const { tp } = await getT();
  const headers = { "Cache-Control": "no-store" };

  if (type === "job") {
    const j = await prisma.job.findFirst({
      where: { id, recordStatus: { not: "TRASHED" } },
      select: {
        jobNumber: true,
        status: true,
        deadline: true,
        serviceType: { select: { name: true } },
        client: { select: { fullName: true } },
        pic: { select: { name: true } },
        tasks: { where: { status: { not: "DONE" } }, orderBy: [{ dueDate: { sort: "asc", nulls: "last" } }], select: { title: true } }
      }
    });
    if (!j) return NextResponse.json({ error: "Tidak ditemukan." }, { status: 404 });
    return NextResponse.json(
      {
        title: j.client.fullName,
        subtitle: `${j.jobNumber}${j.serviceType ? ` · ${j.serviceType.name}` : ""}`,
        badge: tp(formatStatusLabel(j.status)),
        tone: classifyDeadline(j.deadline, j.status),
        rows: [
          [tp("PIC"), j.pic?.name ?? tp("Belum ada PIC")],
          [tp("Tenggat"), j.deadline ? formatDate(j.deadline) : "-"],
          [tp("Tugas terbuka"), j.tasks.length ? `${j.tasks.length} · ${j.tasks[0]!.title}` : tp("Tidak ada")]
        ]
      },
      { headers }
    );
  }
  const c = await prisma.client.findFirst({
    where: { id, status: { not: "TRASHED" } },
    select: {
      fullName: true,
      clientNumber: true,
      companyName: true,
      phone: true,
      city: true,
      jobs: { where: { recordStatus: "ACTIVE", status: { notIn: ["COMPLETED", "CANCELLED"] } }, orderBy: { createdAt: "desc" }, select: { jobNumber: true, serviceType: { select: { name: true } } } }
    }
  });
  if (!c) return NextResponse.json({ error: "Tidak ditemukan." }, { status: 404 });
  return NextResponse.json(
    {
      title: c.fullName,
      subtitle: [c.clientNumber, c.companyName].filter(Boolean).join(" · "),
      badge: c.jobs.length ? tp("{0} pekerjaan berjalan", [c.jobs.length]) : tp("Tidak ada pekerjaan berjalan"),
      tone: "on-track",
      rows: [
        [tp("Telepon"), c.phone || "-"],
        [tp("Kota"), c.city || "-"],
        [tp("Terbaru"), c.jobs[0] ? (c.jobs[0].serviceType?.name ?? c.jobs[0].jobNumber) : "-"]
      ]
    },
    { headers }
  );
}
