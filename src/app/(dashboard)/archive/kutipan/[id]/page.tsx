import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requirePermission } from "@/lib/session";
import { PERMISSIONS, userHasPermission } from "@/lib/permissions";
import { Card } from "@/components/ui/Card";
import { formatDate, formatStatusLabel } from "@/lib/format";
import { getDocumentOptionsForDeed } from "@/lib/archiveDocuments";
import { updateDerivativeDocument, updateDerivativeStatus, archiveKutipan, restoreKutipan } from "@/app/(dashboard)/archive/actions";
import { unwrapProps, type Async } from "@/lib/pageProps";
import { Popup } from "@/components/popup/Popup";
import { PopupSubmit } from "@/components/popup/PopupSubmit";
import { getT } from "@/lib/i18n/server";
import { IssueCard } from "@/components/archive/IssueCard";

export const dynamic = "force-dynamic";

const STATUS_OPTIONS = ["DRAFT", "PROCESS", "DONE"] as const;
const fieldClass =
  "w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30";

export default async function KutipanDetailPage(props: Async<{ params: { id: string } }>) {
  const { tp } = await getT();
  const { params } = await unwrapProps(props);
  const user = await requirePermission(PERMISSIONS.VIEW_MINUTA);
  const canEdit = await userHasPermission(user.id, PERMISSIONS.EDIT_MINUTA);

  const record = await prisma.kutipan.findUnique({
    where: { id: params.id },
    include: { deed: { include: { client: true, job: true } }, document: true }
  });
  if (!record) notFound();
  if (record.recordStatus === "TRASHED") redirect("/trash");

  const documents = await getDocumentOptionsForDeed(record.deedId);

  return (
    <div className="max-w-3xl space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-medium text-muted-foreground">{tp("Kutipan")}</p>
          <h1 className="break-words text-2xl font-extrabold tracking-tight text-foreground">{tp("Akta")} {record.deed.deedNumber}</h1>
          <p className="text-sm text-muted-foreground">
            {record.deed.deedType} · {formatDate(record.deed.deedDate)}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium text-foreground">{tp(formatStatusLabel(record.status))}</span>
          {record.recordStatus === "ARCHIVED" && (
            <span className="rounded-full bg-status-archived/10 px-2.5 py-0.5 text-xs font-medium text-status-archived">{tp("Diarsipkan")}</span>
          )}
        </div>
      </div>

      <div className="flex flex-wrap gap-3 text-sm">
        <Link href={`/archive/deed/${record.deed.id}`} className="text-primary hover:underline">
          {tp("← Kembali ke Akta")}
        </Link>
        <Link href={`/clients/${record.deed.client.id}`} className="text-primary hover:underline">
          {tp("Lihat Klien")}
        </Link>
        {record.deed.job && (
          <Link href={`/jobs/${record.deed.job.id}`} className="text-primary hover:underline">
            {tp("Lihat Pekerjaan")}
          </Link>
        )}
      </div>

      <IssueCard kind="kutipan" id={record.id} recipient={record.recipient} issuedAt={record.issuedAt} basis={record.basis} canEdit={canEdit} />

      <Card>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-bold text-foreground">{tp("Dokumen")}</h2>
          {canEdit && (
            <Popup trigger={tp("Ubah")} title={tp("Pilih file")} className="rounded-md border border-border px-3 py-1.5 text-sm font-medium text-foreground hover:bg-muted">
          <form action={updateDerivativeDocument.bind(null, "kutipan", record.id)} className="space-y-3">
            <select name="documentId" defaultValue={record.documentId ?? ""} className={fieldClass}>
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
        {record.document ? (
          <a href={`/api/documents/${record.document.id}/download`} target="_blank" rel="noreferrer" className="break-all text-sm text-primary hover:underline">
            {record.document.fileName}
          </a>
        ) : (
          <p className="text-sm text-muted-foreground">{tp("Belum ada file.")}</p>
        )}
      </Card>

      <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
        {canEdit && (
          <Card>
            <h2 className="mb-2 text-base font-bold text-foreground">{tp("Status")}</h2>
            <form action={updateDerivativeStatus.bind(null, "kutipan", record.id)} className="space-y-2">
              <select name="status" defaultValue={record.status} className={fieldClass}>
                {STATUS_OPTIONS.map((s) => (
                  <option key={s} value={s}>
                    {tp(formatStatusLabel(s))}
                  </option>
                ))}
              </select>
              <button type="submit" className="w-full rounded-md bg-primary py-2 text-sm font-medium text-primary-foreground hover:opacity-90">
                {tp("Simpan Status")}
              </button>
            </form>
          </Card>
        )}

        {canEdit && (
          <Card>
            <h2 className="mb-2 text-base font-bold text-foreground">{tp("Arsip")}</h2>
            {record.recordStatus === "ACTIVE" ? (
              <form action={archiveKutipan.bind(null, record.id)}>
                <button type="submit" className="w-full rounded-md border border-border py-2 text-sm font-medium text-foreground hover:bg-muted">
                  {tp("Arsipkan Kutipan")}
                </button>
              </form>
            ) : (
              <form action={restoreKutipan.bind(null, record.id)}>
                <button type="submit" className="w-full rounded-md border border-border py-2 text-sm font-medium text-foreground hover:bg-muted">
                  {tp("Pulihkan Kutipan")}
                </button>
              </form>
            )}
          </Card>
        )}
      </div>
    </div>
  );
}
