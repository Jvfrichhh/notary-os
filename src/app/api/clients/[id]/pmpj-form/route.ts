import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { PERMISSIONS, userHasPermission } from "@/lib/permissions";
import { buildSimpleDocx, type DocBlock } from "@/lib/office/simpleDocx";
import { NOTARIS } from "@/lib/deeds/common";
import { unwrapProps, type Async } from "@/lib/pageProps";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const BULAN = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];
const TITIK = "..............................................";
const kotak = (on: boolean) => (on ? "[X]" : "[  ]");

/**
 * Formulir Customer Due Diligence / Prinsip Mengenali Pengguna Jasa (PMPJ)
 * untuk ditandatangani pengguna jasa. Terisi awal dari data klien; yang
 * kosong diisi tangan.
 */
export async function GET(req: Request, ctx: Async<{ params: { id: string } }>) {
  const { params } = await unwrapProps(ctx);
  const session = await getServerSession(authOptions);
  if (!session?.user || session.user.kind === "client" || session.user.revoked) return NextResponse.json({ error: "Akses ditolak." }, { status: 401 });
  if (!(await userHasPermission(session.user.id, PERMISSIONS.VIEW_CLIENTS))) return NextResponse.json({ error: "Akses ditolak." }, { status: 403 });
  const c = await prisma.client.findUnique({ where: { id: params.id } });
  if (!c) return NextResponse.json({ error: "Klien tidak ditemukan." }, { status: 404 });

  // ?job=ID -> bagian transaksi & pemeriksaan terisi dari PMPJ pekerjaan itu.
  const jobId = new URL(req.url).searchParams.get("job");
  const job = jobId
    ? await prisma.job.findFirst({
        where: { id: jobId, OR: [{ clientId: c.id }, { parties: { some: { clientId: c.id } } }] },
        select: { jobNumber: true, serviceType: { select: { name: true } }, pmpjChecks: { where: { clientId: c.id } } }
      })
    : null;
  const p = job?.pmpjChecks[0] ?? null;

  const now = new Date(Date.now() + 7 * 3600 * 1000);
  const tgl = `${now.getUTCDate()} ${BULAN[now.getUTCMonth()]} ${now.getUTCFullYear()}`;
  const kota = NOTARIS.kota.replace(/^Kota |^Kabupaten /, "");
  const badan = c.clientType === "Perusahaan";
  const isi = (v: string | null | undefined) => (v && v.trim() ? v : TITIK);
  const risiko = p?.riskLevel ?? (job ? "" : c.riskLevel) ?? "";
  const hari = (d: Date | null | undefined) => (d ? `${d.getUTCDate()} ${BULAN[d.getUTCMonth()]} ${d.getUTCFullYear()}` : TITIK);
  const wakil = p ? p.actingFor !== "SENDIRI" : badan || !!c.beneficialOwner;
  const pep = p?.isPep ?? c.isPep;

  const blocks: DocBlock[] = [
    { t: "p", text: `**KANTOR NOTARIS / PPAT ${NOTARIS.namaSingkat}**`, align: "center", spaceAfter: 0, size: 12 },
    { t: "p", text: "FORMULIR PENGENALAN PENGGUNA JASA", bold: true, align: "center", size: 13, spaceAfter: 0 },
    { t: "p", text: "(Prinsip Mengenali Pengguna Jasa — Permenkum 10/2026 dan Permen ATR/KBPN 21/2022)", align: "center", spaceAfter: 240, size: 10 },
    { t: "p", text: `A. IDENTITAS PENGGUNA JASA (${badan ? "KORPORASI" : "ORANG PERSEORANGAN"})`, bold: true, spaceAfter: 60 },
    {
      t: "table",
      header: ["", ""],
      noHeader: true,
      widths: [3.5, 6.5],
      rows: badan
        ? [
            ["Nama korporasi", isi(c.companyName ?? c.fullName)],
            ["NPWP", isi(c.npwp)],
            ["Alamat kedudukan", isi([c.address, c.city].filter(Boolean).join(", "))],
            ["Bidang usaha", isi(c.businessField)],
            ["Nomor & tanggal akta pendirian / perubahan terakhir", TITIK],
            ["Nomor izin usaha / NIB", isi(c.businessLicense)],
            ["Pengurus / kuasa yang bertindak (nama & jabatan)", isi(c.representative)],
            ["NIK pengurus / kuasa", isi(c.nik)],
            ["Telepon / email", isi([c.phone, c.email].filter(Boolean).join(" / "))]
          ]
        : [
            ["Nama lengkap", isi(c.fullName)],
            ["NIK / nomor paspor", isi(c.nik)],
            ["Tempat & tanggal lahir", c.birthPlace || c.birthDate ? `${c.birthPlace ?? TITIK}, ${hari(c.birthDate)}` : TITIK],
            ["Kewarganegaraan", isi(c.nationality)],
            ["Alamat sesuai identitas", isi([c.address, c.city].filter(Boolean).join(", "))],
            ["Alamat tempat tinggal (bila berbeda)", isi(c.currentAddress)],
            ["Pekerjaan", isi(c.occupation)],
            ["Status perkawinan", isi(c.maritalStatus)],
            ["NPWP", isi(c.npwp)],
            ["Telepon / email", isi([c.phone, c.email].filter(Boolean).join(" / "))]
          ]
    },
    { t: "p", text: "B. TRANSAKSI", bold: true, spaceAfter: 60 },
    {
      t: "table",
      header: ["", ""],
      noHeader: true,
      widths: [3.5, 6.5],
      rows: [
        ["Jenis transaksi / jasa yang diminta", isi(job?.serviceType?.name)],
        ["Tujuan transaksi", isi(p?.transactionPurpose ?? c.transactionPurpose)],
        ["Nilai transaksi (Rp)", p?.transactionValue ? Number(p.transactionValue).toLocaleString("id-ID") : TITIK],
        ["Sumber dana", isi(p?.sourceOfFunds ?? c.sourceOfFunds)],
        ["Sumber kekayaan (khusus risiko tinggi / PEP)", isi(p?.sourceOfWealth)],
        ["Bertindak untuk", `${kotak(!wakil)} diri sendiri    ${kotak(wakil)} pihak lain / pemilik manfaat`]
      ]
    },
    { t: "p", text: "C. PEMILIK MANFAAT (BENEFICIAL OWNER) — diisi bila bertindak untuk pihak lain atau korporasi", bold: true, spaceAfter: 60 },
    {
      t: "table",
      header: ["", ""],
      noHeader: true,
      widths: [3.5, 6.5],
      rows: [
        ["Nama pemilik manfaat", isi(p?.beneficialOwner ?? c.beneficialOwner)],
        ["NIK / nomor identitas", isi(p?.beneficialOwnerId)],
        ["Alamat", TITIK],
        ["Hubungan dengan pengguna jasa", TITIK]
      ]
    },
    { t: "p", text: "D. PERNYATAAN", bold: true, spaceAfter: 60 },
    {
      t: "p",
      align: "both",
      text: `Apakah Anda, keluarga, atau pihak terkait Anda merupakan pejabat publik / orang yang populer secara politis, baik masih maupun pernah menjabat (Politically Exposed Person)?   ${kotak(pep)} Ya    ${kotak(!pep)} Tidak. Bila ya, sebutkan jabatannya: ${TITIK}`
    },
    {
      t: "p",
      align: "both",
      text: "Saya menyatakan bahwa seluruh keterangan di atas benar dan dokumen yang saya serahkan adalah sah, dana yang digunakan dalam transaksi ini tidak berasal dari dan tidak ditujukan untuk tindak pidana pencucian uang atau pendanaan terorisme, dan saya bersedia memberikan keterangan atau dokumen tambahan bila diminta.",
      spaceAfter: 240
    },
    { t: "p", text: `${kota}, ${tgl}`, align: "right", spaceAfter: 0 },
    { t: "p", text: "Pengguna jasa,", align: "right", spaceAfter: 1000 },
    { t: "p", text: `(${badan ? isi(c.representative) : c.fullName})`, bold: true, align: "right", spaceAfter: 360 },
    { t: "p", text: "E. DIISI KANTOR", bold: true, spaceAfter: 60 },
    {
      t: "table",
      header: ["", ""],
      noHeader: true,
      widths: [3.5, 6.5],
      rows: [
        ["Nomor klien / pekerjaan", `${c.clientNumber}${job ? ` / ${job.jobNumber}` : ""}`],
        ["Bertemu langsung (tanggal & tempat)", p?.metAt ? `${hari(p.metAt)}${p.metPlace ? `, ${p.metPlace}` : ""}` : TITIK],
        ["Daftar terduga teroris & proliferasi dicek tanggal", hari(p?.screenedAt)],
        ["Dokumen identitas diperiksa & difotokopi", `${kotak(false)} Ya    ${kotak(false)} Belum`],
        ["Profil risiko", `${kotak(risiko === "RENDAH")} Rendah    ${kotak(risiko === "SEDANG")} Sedang    ${kotak(risiko === "TINGGI")} Tinggi`],
        ["Analisis kewajaran transaksi", isi(p?.analysis)],
        ["Catatan / tindak lanjut", TITIK],
        ["Petugas & paraf", TITIK]
      ]
    }
  ];
  const buffer = buildSimpleDocx(blocks, { title: `Formulir PMPJ ${c.clientNumber}` });
  return new NextResponse(new Uint8Array(buffer), {
    headers: {
      "content-type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "content-disposition": `attachment; filename="Formulir_PMPJ_${c.clientNumber}.docx"`,
      "cache-control": "no-store"
    }
  });
}
