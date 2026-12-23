import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requirePermission } from "@/lib/session";
import { PERMISSIONS, userHasPermission } from "@/lib/permissions";
import { Card } from "@/components/ui/Card";
import { formatDate } from "@/lib/format";
import { getDocumentOptionsForDeed } from "@/lib/archiveDocuments";
import { updateDerivativeDocument, archiveSalinan, restoreSalinan } from "@/app/(dashboard)/archive/actions";
import { unwrapProps, type Async } from "@/lib/pageProps";
import { Popup } from "@/components/popup/Popup";
import { PopupSubmit } from "@/components/popup/PopupSubmit";
import { getT } from "@/lib/i18n/server";
import { IssueCard } from "@/components/archive/IssueCard";

export const dynamic = "force-dynamic";

const fieldClass =
  "w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30";

export default async function SalinanDetailPage(props: Async<{ params: { id: string } }>) {
  const { tp } = await getT();
  const { params } = await unwrapProps(props);
  const user = await requirePermission(PERMISSIONS.VIEW_MINUTA);
  const canEdit = await userHasPermission(user.id, PERMISSIONS.EDIT_MINUTA);

  const salinan = await prisma.salinan.findUnique({
    where: { id: params.id },
    include: { deed: { include: { client: true, job: true } }, document: true }
  });
  if (!salinan) notFound();
  if (salinan.recordStatus === "TRASHED") redirect("/trash");

  const documents = await getDocumentOptionsForDeed(salinan.deedId);

  return (
    <div className="max-w-3xl space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-medium text-muted-foreground">{tp("Salinan")}</p>
          <h1 className="break-words text-2xl font-extrabold tracking-tight text-foreground">{tp("Akta")} {salinan.deed.deedNumber}</h1>
          <p className="text-sm text-muted-foreground">
            {salinan.deed.deedType} · {formatDate(salinan.deed.deedDate)}
          </p>
        </div>
        {salinan.recordStatus === "ARCHIVED" && (
          <span className="rounded-full bg-status-archived/10 px-2.5 py-0.5 text-xs font-medium text-status-archived">{tp("Diarsipkan")}</span>
        )}
      </div>

      <div className="flex flex-wrap gap-3 text-sm">
        <Link href={`/archive/deed/${salinan.deed.id}`} className="text-primary hover:underline">
          {tp("← Kembali ke Akta")}
        </Link>
        <Link href={`/clients/${salinan.deed.client.id}`} className="text-primary hover:underline">
          {tp("Lihat Klien")}
        </Link>
        {salinan.deed.job && (
          <Link href={`/jobs/${salinan.deed.job.id}`} className="text-primary hover:underline">
            {tp("Lihat Pekerjaan")}
          </Link>
        )}
      </div>

      <IssueCard kind="salinan" id={salinan.id} recipient={salinan.recipient} issuedAt={salinan.issuedAt} basis={salinan.basis} canEdit={canEdit} />

      <Card>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-bold text-foreground">{tp("Dokumen")}</h2>
          {canEdit && (
            <Popup trigger={tp("Ubah")} title={tp("Pilih file")} className="rounded-md border border-border px-3 py-1.5 text-sm font-medium text-foreground hover:bg-muted">
          <form action={updateDerivativeDocument.bind(null, "salinan", salinan.id)} className="space-y-3">
            <select name="documentId" defaultValue={salinan.documentId ?? ""} className={fieldClass}>
              <option value="">{tp("— Belum ada file terkait —")}</option>
              {documents.map((doc) => (
                <option key={doc.id} value={doc.id}>
                  {doc.fileName}
                </option>
              ))}
            </select>
            <PopupSubmit>
              {tp("Simpan")}
            </PopupSubmit>
          </form>
            </Popup>
          )}
        </div>
        {salinan.document ? (
          <a href={`/api/documents/${salinan.document.id}/download`} target="_blank" rel="noreferrer" className="break-all text-sm text-primary hover:underline">
            {salinan.document.fileName}
          </a>
        ) : (
          <p className="text-sm text-muted-foreground">{tp("Belum ada file.")}</p>
        )}
      </Card>

      {canEdit && (
        <Card>
          <h2 className="mb-2 text-base font-bold text-foreground">{tp("Arsip")}</h2>
          {salinan.recordStatus === "ACTIVE" ? (
            <form action={archiveSalinan.bind(null, salinan.id)}>
              <button type="submit" className="rounded-md border border-border px-4 py-2 text-sm font-medium text-foreground hover:bg-muted">
                {tp("Arsipkan Salinan")}
              </button>
            </form>
          ) : (
            <form action={restoreSalinan.bind(null, salinan.id)}>
              <button type="submit" className="rounded-md border border-border px-4 py-2 text-sm font-medium text-foreground hover:bg-muted">
                {tp("Pulihkan Salinan")}
              </button>
            </form>
          )}
        </Card>
      )}
    </div>
  );
}
