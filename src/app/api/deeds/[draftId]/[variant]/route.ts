import { withOfficeIdentity } from "@/lib/officeSettings";
import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { userHasPermission } from "@/lib/permissions";
import { PERMISSIONS } from "@/lib/permissionKeys";
import { getDeedTemplate, variantLabels } from "@/lib/deeds/registry";
import { renderDeed } from "@/lib/deeds/render";
import type { DeedData } from "@/lib/deeds/schema";
import { unwrapProps, type Async } from "@/lib/pageProps";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Unduh draft akta sebagai .docx (minuta = garis hitam, salinan = garis merah). */
export async function GET(_req: Request, ctx: Async<{ params: { draftId: string; variant: string } }>) {
  const { params } = await unwrapProps(ctx);
  const session = await getServerSession(authOptions);
  if (!session?.user || session.user.kind === "client" || session.user.revoked) return NextResponse.json({ error: "Akses ditolak." }, { status: 401 });
  if (!(await userHasPermission(session.user.id, PERMISSIONS.VIEW_JOBS))) {
    return NextResponse.json({ error: "Akses ditolak." }, { status: 403 });
  }
  const variant = params.variant === "salinan" || params.variant === "minuta" || params.variant === "lembar-salinan" ? params.variant : null;
  if (!variant) return NextResponse.json({ error: "Varian tidak dikenal." }, { status: 400 });

  const draft = await prisma.deedDraft.findUnique({
    where: { id: params.draftId },
    select: { templateKey: true, data: true, deedId: true, ppatDeedId: true, job: { select: { jobNumber: true } } }
  });
  const template = draft ? getDeedTemplate(draft.templateKey) : null;
  if (!draft || !template) return NextResponse.json({ error: "Draft tidak ditemukan." }, { status: 404 });
  if (variant === "lembar-salinan" && !template.ppat) return NextResponse.json({ error: "Varian tidak dikenal." }, { status: 400 });
  // Draft yang sudah disahkan = akta resmi -> hanya pemegang izin view_minuta.
  if ((draft.deedId || draft.ppatDeedId) && !(await userHasPermission(session.user.id, PERMISSIONS.VIEW_MINUTA))) {
    return NextResponse.json({ error: "Akta yang sudah disahkan hanya bisa diunduh oleh Notaris." }, { status: 403 });
  }

  const { buffer } = renderDeed(template, await withOfficeIdentity((draft.data ?? {}) as DeedData), variant);
  const label = (variantLabels(template)[variant] ?? "Salinan").replace(/ /g, "_");
  const fileName = `${label}_${template.title.replace(/[^A-Za-z0-9]+/g, "_")}_${draft.job.jobNumber}.docx`;
  return new NextResponse(new Uint8Array(buffer), {
    headers: {
      "content-type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "content-disposition": `attachment; filename="${fileName}"`,
      "cache-control": "no-store"
    }
  });
}
