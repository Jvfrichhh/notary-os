import { TrashButton } from "@/components/trash/TrashButton";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Archive, RotateCcw, Download } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { requirePermission } from "@/lib/session";
import { PERMISSIONS, userHasPermission } from "@/lib/permissions";
import { Card } from "@/components/ui/Card";
import { formatDateTime, formatFileSize, formatStatusLabel } from "@/lib/format";
import { archiveDocument, restoreDocument } from "@/app/(dashboard)/documents/actions";
import { VersionUploadForm } from "@/components/documents/VersionUploadForm";
import { ACCEPT_ATTRIBUTE } from "@/lib/uploadValidation";
import { DocumentAiPanel } from "@/components/documents/DocumentAiPanel";
import { toAnalysisView } from "@/lib/ai/analysisView";
import { canAnalyzeFileType, latestAnalysisFor } from "@/lib/ai/documentAnalysis";
import { isAiEnabled } from "@/lib/ai/client";
import { unwrapProps, type Async } from "@/lib/pageProps";
import { getT } from "@/lib/i18n/server";

function InfoRow({ label, value }: { label: string; value?: string | null }) {
  return (
    <div>
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="break-words text-sm text-foreground">{value?.trim() ? value : "-"}</p>
    </div>
  );
}

export default async function DocumentDetailPage(props: Async<{ params: { id: string } }>) {
  const { tp } = await getT();
  const { params } = await unwrapProps(props);
  const user = await requirePermission(PERMISSIONS.VIEW_DOCUMENTS);
  const canUpload = await userHasPermission(user.id, PERMISSIONS.UPLOAD_DOCUMENTS);
  const canDelete = await userHasPermission(user.id, PERMISSIONS.DELETE_DOCUMENTS);
  const canEditClients = await userHasPermission(user.id, PERMISSIONS.EDIT_CLIENTS);

  const document = await prisma.document.findUnique({
    where: { id: params.id },
    include: {
      client: true,
      job: true,
      uploader: true,
      uploadedByClientAccount: { select: { email: true, name: true } },
      versions: { orderBy: { versionNumber: "desc" } }
    }
  });

  if (!document) notFound();
  // Di Tempat Sampah: buka dari sana (bisa dipulihkan).
  if (document.status === "TRASHED") redirect("/trash");

  const showAi = isAiEnabled() && document.status === "ACTIVE" && canAnalyzeFileType(document.fileType);
  const latestAi = showAi ? (await latestAnalysisFor([document.id])).get(document.id) ?? null : null;

  // Dokumen lama (seed) mungkin belum punya baris versi -- tampilkan
  // Document itu sendiri sebagai v1 kalau begitu.
  const versions =
    document.versions.length > 0
      ? document.versions
      : [
          {
            id: "implicit-v1",
            versionNumber: 1,
            isCurrent: true,
            storageKey: document.storageKey,
            fileName: document.fileName,
            fileType: document.fileType,
            fileSize: document.fileSize,
            uploadedAt: document.uploadedAt,
            uploadedBy: document.uploadedBy,
            notes: null as string | null
          }
        ];

  return (
    <div className="max-w-3xl space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <p className="text-xs font-medium text-muted-foreground">{tp(formatStatusLabel(document.category))}</p>
          <h1 className="break-all text-xl font-semibold text-foreground">{document.fileName}</h1>
          {document.status === "ARCHIVED" && (
            <span className="mt-1 inline-block rounded-full bg-status-archived/10 px-2.5 py-0.5 text-xs font-medium text-status-archived">
              {tp("Diarsipkan")}
            </span>
          )}
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <a
            href={`/api/documents/${document.id}/download`}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-1.5 rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground hover:opacity-90"
          >
            <Download className="h-4 w-4" />
            {tp("Buka / Unduh")}
          </a>
          {canDelete && <TrashButton type="document" id={document.id} />}
          {canDelete && document.status === "ACTIVE" && (
            <form action={archiveDocument.bind(null, document.id)}>
              <button
                type="submit"
                className="flex items-center gap-1.5 rounded-md border border-border px-3 py-2 text-sm font-medium text-status-overdue hover:bg-status-overdue/10"
              >
                <Archive className="h-4 w-4" />
                {tp("Arsipkan")}
              </button>
            </form>
          )}
          {canDelete && document.status === "ARCHIVED" && (
            <form action={restoreDocument.bind(null, document.id)}>
              <button
                type="submit"
                className="flex items-center gap-1.5 rounded-md border border-border px-3 py-2 text-sm font-medium text-foreground hover:bg-muted"
              >
                <RotateCcw className="h-4 w-4" />
                {tp("Aktifkan Kembali")}
              </button>
            </form>
          )}
        </div>
      </div>

      {showAi && (
        <DocumentAiPanel
          documentId={document.id}
          returnPath={`/documents/${document.id}`}
          analysis={latestAi ? toAnalysisView(latestAi) : null}
          canAnalyze={canUpload}
          canApply={canEditClients && Boolean(document.client)}
          clientValues={
            document.client
              ? {
                  nik: document.client.nik,
                  npwp: document.client.npwp,
                  address: document.client.address,
                  city: document.client.city,
                  companyName: document.client.companyName
                }
              : null
          }
        />
      )}

      <Card>
        <h2 className="mb-4 text-base font-bold text-foreground">{tp("Metadata")}</h2>
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
          <InfoRow label={tp("Tipe File")} value={document.fileType} />
          <InfoRow label={tp("Ukuran")} value={formatFileSize(document.fileSize)} />
          <InfoRow
            label={tp("Diunggah Oleh")}
            value={
              document.uploader?.name ??
              (document.uploadedByClientAccount
                ? `Klien via portal (${document.uploadedByClientAccount.name ?? document.uploadedByClientAccount.email})`
                : undefined)
            }
          />
          <InfoRow label={tp("Tanggal Unggah")} value={formatDateTime(document.uploadedAt)} />
          <div>
            <p className="text-xs text-muted-foreground">{tp("Klien")}</p>
            {document.client ? (
              <Link href={`/clients/${document.client.id}`} className="text-sm text-primary hover:underline">
                {document.client.fullName}
              </Link>
            ) : (
              <p className="text-sm text-foreground">-</p>
            )}
          </div>
          <div>
            <p className="text-xs text-muted-foreground">{tp("Pekerjaan")}</p>
            {document.job ? (
              <Link href={`/jobs/${document.job.id}`} className="text-sm text-primary hover:underline">
                {document.job.jobNumber}
              </Link>
            ) : (
              <p className="text-sm text-foreground">-</p>
            )}
          </div>
        </div>
        {document.description && (
          <div className="mt-4">
            <InfoRow label={tp("Deskripsi")} value={document.description} />
          </div>
        )}
      </Card>

      <Card>
        <h2 className="mb-3 text-base font-bold text-foreground">{tp("Riwayat Versi")}</h2>
        <div className="divide-y divide-border">
          {versions.map((v) => (
            <div key={v.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
              <div className="min-w-0 break-words">
                <p className="font-medium text-foreground">
                  v{v.versionNumber}
                  {v.isCurrent && (
                    <span className="ml-2 rounded-full bg-status-on-track/10 px-2 py-0.5 text-[10px] font-medium text-status-on-track">
                      {tp("Current")}
                    </span>
                  )}
                </p>
                <p className="text-xs text-muted-foreground">
                  {formatDateTime(v.uploadedAt)} · {formatFileSize(v.fileSize ?? document.fileSize)}
                  {v.notes ? ` · ${v.notes}` : ""}
                </p>
              </div>
              <a
                href={`/api/documents/${document.id}/download?version=${v.versionNumber}`}
                target="_blank"
                rel="noopener noreferrer"
                className="shrink-0 py-2 text-xs font-medium text-primary hover:underline"
              >
                {tp("Buka")}
              </a>
            </div>
          ))}
        </div>

        {canUpload && document.status === "ACTIVE" && (
          <VersionUploadForm documentId={document.id} accept={ACCEPT_ATTRIBUTE} />
        )}
      </Card>
    </div>
  );
}
