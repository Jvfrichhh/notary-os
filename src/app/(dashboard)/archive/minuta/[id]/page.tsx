import { TrashButton } from "@/components/trash/TrashButton";
import { isNotary } from "@/lib/trash";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requirePermission } from "@/lib/session";
import { PERMISSIONS, userHasPermission } from "@/lib/permissions";
import { Card } from "@/components/ui/Card";
import { formatDate } from "@/lib/format";
import { getDocumentOptionsForDeed } from "@/lib/archiveDocuments";
import { updateMinuta, archiveMinuta, restoreMinuta } from "@/app/(dashboard)/archive/actions";
import { unwrapProps, type Async } from "@/lib/pageProps";
import { Popup } from "@/components/popup/Popup";
import { PopupSubmit } from "@/components/popup/PopupSubmit";
import { getT } from "@/lib/i18n/server";
export const dynamic = "force-dynamic";

const fieldClass =
  "w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30";

export default async function MinutaDetailPage(props: Async<{ params: { id: string } }>) {
  const { tp } = await getT();
  const { params } = await unwrapProps(props);
  const user = await requirePermission(PERMISSIONS.VIEW_MINUTA);
  const canEdit = await userHasPermission(user.id, PERMISSIONS.EDIT_MINUTA);

  const minuta = await prisma.minuta.findUnique({
    where: { id: params.id },
    include: { deed: { include: { client: true, job: true } }, document: true, repertorium: true }
  });

  if (!minuta) notFound();
  // Di Tempat Sampah: buka dari sana (bisa dipulihkan).
  if (minuta.recordStatus === "TRASHED") redirect("/trash");

  const [documents, repertoriumOptions] = await Promise.all([
    getDocumentOptionsForDeed(minuta.deedId),
    prisma.repertorium.findMany({
      where: { deedId: minuta.deedId, recordStatus: "ACTIVE" },
      orderBy: { createdAt: "desc" }
    })
  ]);

  return (
    <div className="max-w-3xl space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-medium text-muted-foreground">{tp("Minuta")}</p>
          <h1 className="break-words text-2xl font-extrabold tracking-tight text-foreground">{tp("Akta")} {minuta.deed.deedNumber}</h1>
          <p className="text-sm text-muted-foreground">
            {minuta.deed.deedType} · {formatDate(minuta.deed.deedDate)}
          </p>
        </div>
        {minuta.recordStatus === "ARCHIVED" && (
          <span className="rounded-full bg-status-archived/10 px-2.5 py-0.5 text-xs font-medium text-status-archived">
            {tp("Diarsipkan")}
          </span>
        )}
      </div>

      <div className="flex flex-wrap gap-3 text-sm">
        <Link href={`/archive/deed/${minuta.deed.id}`} className="text-primary hover:underline">
          {tp("← Kembali ke Akta")}
        </Link>
        <Link href={`/clients/${minuta.deed.client.id}`} className="text-primary hover:underline">
          {tp("Lihat Klien")}
        </Link>
        {minuta.deed.job && (
          <Link href={`/jobs/${minuta.deed.job.id}`} className="text-primary hover:underline">
            {tp("Lihat Pekerjaan")}
          </Link>
        )}
      </div>

      <Card>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-bold text-foreground">{tp("Metadata")}</h2>
          {canEdit && (
            <Popup trigger={tp("Ubah")} title={tp("Ubah minuta")} className="rounded-md border border-border px-3 py-1.5 text-sm font-medium text-foreground hover:bg-muted">
          <form action={updateMinuta.bind(null, minuta.id)} className="space-y-4">
            <div>
              <label className="mb-1 block text-sm font-medium text-foreground">{tp("Dokumen (Document Vault)")}</label>
              <select name="documentId" defaultValue={minuta.documentId ?? ""} className={fieldClass}>
                <option value="">{tp("— Belum ada file terkait —")}</option>
                {documents.map((doc) => (
                  <option key={doc.id} value={doc.id}>
                    {doc.fileName}
                  </option>
                ))}
              </select>
              {minuta.document && (
                <a
                  href={`/api/documents/${minuta.document.id}/download`}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-1 inline-block text-xs font-medium text-primary hover:underline"
                >
                  {tp("Buka file saat ini")}
                </a>
              )}
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-foreground">{tp("Scan minuta bertanda tangan")}</label>
              <select name="signedDocumentId" defaultValue={minuta.signedDocumentId ?? ""} className={fieldClass}>
                <option value="">{tp("— Belum ada scan —")}</option>
                {documents.map((doc) => (
                  <option key={doc.id} value={doc.id}>
                    {doc.fileName}
                  </option>
                ))}
              </select>
              <p className="mt-1 text-xs text-muted-foreground">
                {tp("Setelah akta ditandatangani, pindai minuta (PDF) lalu unggah ke Document Vault pada pekerjaan/akta ini, kemudian pilih di sini. Minuta asli tetap disimpan fisik dalam bundel.")}
              </p>
              {minuta.signedDocumentId && (
                <a
                  href={`/api/documents/${minuta.signedDocumentId}/download`}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-1 inline-block text-xs font-medium text-primary hover:underline"
                >
                  {tp("Buka scan bertanda tangan")}
                </a>
              )}
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-foreground">{tp("Repertorium")}</label>
              <select name="repertoriumId" defaultValue={minuta.repertoriumId ?? ""} className={fieldClass}>
                <option value="">{tp("— Belum ditautkan —")}</option>
                {repertoriumOptions.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.year}/{String(r.sequenceNumber).padStart(4, "0")} — {r.appearerName}
                  </option>
                ))}
              </select>
              {repertoriumOptions.length === 0 && (
                <p className="mt-1 text-xs text-muted-foreground">
                  {tp("Belum ada Repertorium untuk akta ini.")}{" "}
                  <Link href={`/notary-record/new?deedId=${minuta.deed.id}`} scroll={false} className="text-primary hover:underline">
                    {tp("Catat sekarang")}
                  </Link>
                  .
                </p>
              )}
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-foreground">{tp("Catatan")}</label>
              <textarea name="notes" rows={3} defaultValue={minuta.notes ?? ""} className={fieldClass} />
            </div>
            <PopupSubmit>
              {tp("Simpan Perubahan")}
            </PopupSubmit>
          </form>
            </Popup>
          )}
        </div>
          <dl className="space-y-2 text-sm">
            <div>
              <dt className="text-xs text-muted-foreground">{tp("File")}</dt>
              <dd>
                {minuta.document ? (
                  <a href={`/api/documents/${minuta.document.id}/download`} target="_blank" rel="noreferrer" className="break-all text-primary hover:underline">
                    {minuta.document.fileName}
                  </a>
                ) : (
                  tp("Belum ada file")
                )}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">{tp("Scan minuta bertanda tangan")}</dt>
              <dd>
                {minuta.signedDocumentId ? (
                  <a href={`/api/documents/${minuta.signedDocumentId}/download`} target="_blank" rel="noreferrer" className="text-primary hover:underline">
                    {tp("Buka scan bertanda tangan")}
                  </a>
                ) : (
                  tp("Belum ada scan")
                )}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">{tp("Repertorium")}</dt>
              <dd className="text-foreground">
                {minuta.repertorium ? (
                  <Link href={`/notary-record/${minuta.repertorium.id}`} className="text-primary hover:underline">
                    {minuta.repertorium.year}/{String(minuta.repertorium.sequenceNumber).padStart(4, "0")}
                  </Link>
                ) : (
                  "-"
                )}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">{tp("Catatan")}</dt>
              <dd className="text-foreground">{minuta.notes ?? "-"}</dd>
            </div>
          </dl>
      </Card>
      {canEdit && (
        <Card>
          <h2 className="mb-2 text-base font-bold text-foreground">{tp("Arsip")}</h2>
          {minuta.recordStatus === "ACTIVE" ? (
            <form action={archiveMinuta.bind(null, minuta.id)}>
              <button type="submit" className="rounded-md border border-border px-4 py-2 text-sm font-medium text-foreground hover:bg-muted">
                {tp("Arsipkan Minuta")}
              </button>
            </form>
          ) : (
            <form action={restoreMinuta.bind(null, minuta.id)}>
              <button type="submit" className="rounded-md border border-border px-4 py-2 text-sm font-medium text-foreground hover:bg-muted">
                {tp("Pulihkan Minuta")}
              </button>
            </form>
          )}
          {(await isNotary(user.id)) && <div className="mt-2"><TrashButton type="minuta" id={minuta.id} compact={false} /></div>}
        </Card>
      )}
    </div>
  );
}
