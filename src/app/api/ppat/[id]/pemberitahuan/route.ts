import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { PERMISSIONS, userHasPermission } from "@/lib/permissions";
import { buildSimpleDocx, type DocBlock } from "@/lib/office/simpleDocx";
import { NOTARIS, PPAT } from "@/lib/deeds/common";
import { signature, tanggalPanjang } from "@/lib/compliance/monthly";
import { unwrapProps, type Async } from "@/lib/pageProps";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Surat pemberitahuan kepada para pihak bahwa akta sudah disampaikan ke Kantor Pertanahan (PP 24/1997 Pasal 40 ayat 2). */
export async function GET(_req: Request, ctx: Async<{ params: { id: string } }>) {
  const { params } = await unwrapProps(ctx);
  const session = await getServerSession(authOptions);
  if (!session?.user || session.user.kind === "client" || session.user.revoked) return NextResponse.json({ error: "Anda harus login." }, { status: 401 });
  if (!(await userHasPermission(session.user.id, PERMISSIONS.VIEW_REPERTORIUM))) return NextResponse.json({ error: "Akses ditolak." }, { status: 403 });
  const d = await prisma.ppatDeed.findUnique({ where: { id: params.id } });
  if (!d || d.recordStatus === "TRASHED") return NextResponse.json({ error: "Tidak ditemukan." }, { status: 404 });
  if (!d.submittedToBpnAt) return NextResponse.json({ error: "Tandai dulu bahwa akta sudah disampaikan ke Kantor Pertanahan." }, { status: 409 });
  const blocks: DocBlock[] = [
    { t: "p", text: `**PEJABAT PEMBUAT AKTA TANAH ${NOTARIS.namaSingkat}**`, align: "center", spaceAfter: 0, size: 13 },
    { t: "p", text: `Daerah kerja ${PPAT.daerahKerja}`, align: "center", spaceAfter: 0 },
    { t: "p", text: `${PPAT.alamatSurat} · Telp. ${PPAT.telepon}`, align: "center", spaceAfter: 240, size: 10 },
    { t: "p", text: "Kepada Yth.", spaceAfter: 0 },
    { t: "p", text: `1. ${d.partyFrom}`, spaceAfter: 0 },
    { t: "p", text: `2. ${d.partyTo}`, spaceAfter: 0 },
    { t: "p", text: "di Tempat", spaceAfter: 240 },
    { t: "p", text: "Perihal: Pemberitahuan penyampaian akta ke Kantor Pertanahan", bold: true, spaceAfter: 240 },
    { t: "p", text: "Dengan hormat,", spaceAfter: 120 },
    {
      t: "p",
      align: "both",
      text: `Bersama surat ini kami beritahukan bahwa Akta ${d.deedType} Nomor ${d.deedNumber} tanggal ${tanggalPanjang(d.deedDate)}${d.rightType ? ` atas ${d.rightType}` : ""}${d.location ? ` yang terletak di ${d.location}` : ""} beserta dokumen pendukungnya telah kami sampaikan kepada Kantor Pertanahan ${NOTARIS.kota} pada tanggal ${tanggalPanjang(d.submittedToBpnAt)} untuk didaftar.`
    },
    { t: "p", align: "both", text: "Proses selanjutnya berada pada Kantor Pertanahan. Kami akan menghubungi Bapak/Ibu bila ada dokumen yang perlu dilengkapi atau setelah prosesnya selesai.", spaceAfter: 360 },
    ...signature("Pejabat Pembuat Akta Tanah")
  ];
  return new NextResponse(new Uint8Array(buildSimpleDocx(blocks, { title: `Pemberitahuan akta PPAT ${d.deedNumber}` })), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "Content-Disposition": `attachment; filename="Pemberitahuan_Akta_PPAT_${d.deedNumber.replace(/\//g, "-")}.docx"`,
      "Cache-Control": "no-store"
    }
  });
}
