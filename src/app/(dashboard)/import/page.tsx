import { prisma } from "@/lib/prisma";
import { requirePermission } from "@/lib/session";
import { PERMISSIONS } from "@/lib/permissions";
import { unwrapProps, type Async } from "@/lib/pageProps";
import { getT } from "@/lib/i18n/server";
import { isNotary } from "@/lib/trash";
import { ImportGrid, type Col } from "@/components/import/ImportGrid";
import { WordDeedImport } from "@/components/import/WordDeedImport";
import { BatchList } from "@/components/import/BatchList";

export const dynamic = "force-dynamic";

const TABS: { key: string; label: string; hint?: string; cols?: Col[] }[] = [
  {
    key: "akta",
    label: "Akta Notaris",
    hint: "Salin dari buku repertorium. Satu baris = satu akta. Nomor akta cukup angkanya; tanggal boleh 05-03-2024. Nama penghadap dicocokkan ke klien yang sudah ada, kalau belum ada dibuat otomatis. No. urut repertorium boleh dikosongkan.",
    cols: [
      { key: "urut", label: "No. urut repertorium", width: 110, placeholder: "12" },
      { key: "nomor", label: "No. akta", width: 80, placeholder: "5", required: true },
      { key: "tanggal", label: "Tanggal akta", width: 120, placeholder: "05-03-2024", required: true },
      { key: "jenis", label: "Sifat / jenis akta", width: 280, placeholder: "Pendirian PT Maju Jaya", required: true },
      { key: "penghadap", label: "Nama penghadap / klien", width: 220, placeholder: "Budi Santoso", required: true }
    ]
  },
  {
    key: "client",
    label: "Klien",
    hint: "Salin dari buku klien. Klien yang sudah ada (nama atau NIK sama) dilewati otomatis.",
    cols: [
      { key: "nama", label: "Nama", width: 220, placeholder: "Budi Santoso", required: true },
      { key: "nik", label: "NIK", width: 160 },
      { key: "hp", label: "No. HP", width: 130 },
      { key: "alamat", label: "Alamat", width: 260 },
      { key: "kota", label: "Kota", width: 120 },
      { key: "npwp", label: "NPWP", width: 150 },
      { key: "pekerjaan", label: "Pekerjaan", width: 140 }
    ]
  },
  {
    key: "ppat",
    label: "Akta PPAT",
    hint: "Salin dari Buku Daftar Akta PPAT. Nomor akta otomatis no. urut/tahun bila dikosongkan. Klien = pihak kedua bila kolom klien kosong.",
    cols: [
      { key: "urut", label: "No. urut", width: 80, placeholder: "3", required: true },
      { key: "nomor", label: "No. akta (opsional)", width: 110, placeholder: "3/2024" },
      { key: "tanggal", label: "Tanggal akta", width: 120, placeholder: "12-04-2024", required: true },
      { key: "jenis", label: "Jenis akta", width: 160, placeholder: "Jual Beli", required: true },
      { key: "pihak1", label: "Pihak pertama", width: 180, required: true },
      { key: "pihak2", label: "Pihak kedua", width: 180, required: true },
      { key: "letak", label: "Letak tanah", width: 180 },
      { key: "nop", label: "NOP", width: 160 },
      { key: "klien", label: "Klien (opsional)", width: 160 }
    ]
  },
  {
    key: "legalisasi",
    label: "Legalisasi",
    hint: "Salin dari buku daftar legalisasi.",
    cols: [
      { key: "nomor", label: "Nomor", width: 160, placeholder: "12/L/III/2024", required: true },
      { key: "tanggal", label: "Tanggal", width: 120, required: true },
      { key: "nama", label: "Nama klien", width: 220, required: true },
      { key: "jenis", label: "Jenis surat", width: 240 },
      { key: "keterangan", label: "Keterangan", width: 220 }
    ]
  },
  {
    key: "waarmerking",
    label: "Waarmerking",
    hint: "Salin dari buku daftar waarmerking.",
    cols: [
      { key: "nomor", label: "Nomor", width: 160, placeholder: "8/W/III/2024", required: true },
      { key: "tanggal", label: "Tanggal", width: 120, required: true },
      { key: "nama", label: "Nama klien", width: 220, required: true },
      { key: "jenis", label: "Jenis surat", width: 240 },
      { key: "keterangan", label: "Keterangan", width: 220 }
    ]
  },
  {
    key: "wasiat",
    label: "Wasiat",
    hint: "Salin dari daftar akta wasiat. Kolom Dilaporkan: isi \"ya\" bila sudah dilaporkan ke Daftar Pusat Wasiat.",
    cols: [
      { key: "nomor", label: "No. akta", width: 90 },
      { key: "tanggal", label: "Tanggal", width: 120, required: true },
      { key: "nama", label: "Nama pewasiat", width: 220, required: true },
      { key: "jenis", label: "Jenis wasiat", width: 200 },
      { key: "dilaporkan", label: "Dilaporkan (ya/tidak)", width: 140 }
    ]
  },
  { key: "word", label: "File Word Akta" },
  { key: "riwayat", label: "Riwayat Impor" }
];

/** Impor Data Lama: masukkan data sebelum Nexora dipakai (buku & file Word). */
export default async function ImportPage(props: Async<{ searchParams: { tab?: string } }>) {
  const { searchParams } = await unwrapProps(props);
  const user = await requirePermission(PERMISSIONS.EDIT_MINUTA);
  const { tp } = await getT();
  const tab = TABS.find((t) => t.key === searchParams.tab) ?? TABS[0]!;
  const notary = await isNotary(user.id);
  const batches =
    tab.key === "riwayat"
      ? await prisma.legacyImport.findMany({ orderBy: { createdAt: "desc" }, take: 100 })
      : [];
  const users = batches.length ? await prisma.user.findMany({ where: { id: { in: batches.map((b) => b.createdById).filter(Boolean) as string[] } }, select: { id: true, name: true } }) : [];
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-extrabold tracking-tight text-foreground">{tp("Impor Data Lama")}</h1>
        <p className="max-w-3xl text-sm text-muted-foreground">
          {tp("Masukkan data sebelum Nexora dipakai: ketik atau tempel (Ctrl+V) dari Excel/Word ke tabel, klik Periksa untuk melihat baris yang bermasalah, lalu Simpan. Setiap kali simpan tercatat di Riwayat Impor dan bisa dibatalkan.")}
        </p>
      </div>
      <div className="flex max-w-full gap-1 overflow-x-auto whitespace-nowrap rounded-lg bg-muted p-1 text-sm">
        {TABS.map((t) => (
          <a key={t.key} href={`/import?tab=${t.key}`} className={`rounded-md px-3 py-1.5 ${t.key === tab.key ? "bg-background font-semibold text-foreground shadow-sm" : "text-muted-foreground"}`}>
            {tp(t.label)}
          </a>
        ))}
      </div>
      {tab.cols && <ImportGrid key={tab.key} kind={tab.key} cols={tab.cols} hint={tab.hint ?? ""} />}
      {tab.key === "word" && <WordDeedImport />}
      {tab.key === "riwayat" && (
        <BatchList
          batches={batches.map((b) => ({
            id: b.id,
            kind: b.kind,
            count: b.count,
            createdAt: b.createdAt.toISOString(),
            by: users.find((u) => u.id === b.createdById)?.name ?? null,
            undone: !!b.undoneAt,
            canUndo: notary || b.createdById === user.id
          }))}
        />
      )}
    </div>
  );
}
