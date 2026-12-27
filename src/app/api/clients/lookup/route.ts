import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { PERMISSIONS, userHasPermission } from "@/lib/permissions";

export const dynamic = "force-dynamic";

/** Cari klien terdaftar untuk dipilih (nama, nomor klien, perusahaan, NIK, telepon). */
export async function GET(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user || session.user.kind === "client" || session.user.revoked) return NextResponse.json({ error: "Anda harus login." }, { status: 401 });
  if (!(await userHasPermission(session.user.id, PERMISSIONS.VIEW_CLIENTS))) return NextResponse.json({ error: "Akses ditolak." }, { status: 403 });
  const q = (req.nextUrl.searchParams.get("q") ?? "").trim().slice(0, 80);
  if (q.length < 2) return NextResponse.json({ results: [] });
  const digits = q.replace(/[\s.-]/g, "");
  const ci = { contains: q, mode: "insensitive" as const };
  const rows = await prisma.client.findMany({
    where: {
      status: "ACTIVE",
      OR: [
        { fullName: ci },
        { clientNumber: ci },
        { companyName: ci },
        ...(/^\d{4,}$/.test(digits) ? [{ nik: { contains: digits } }, { phone: { contains: digits } }] : [])
      ]
    },
    orderBy: { fullName: "asc" },
    take: 12,
    select: { id: true, fullName: true, clientNumber: true, companyName: true, nik: true, city: true }
  });
  return NextResponse.json(
    {
      results: rows.map((c) => ({
        id: c.id,
        name: c.fullName,
        detail: [c.clientNumber, c.companyName, c.nik ? `NIK …${c.nik.slice(-4)}` : null, c.city].filter(Boolean).join(" · ")
      }))
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
