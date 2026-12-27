import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { TrashButton } from "@/components/trash/TrashButton";
import { QuickDeedForm } from "@/components/archive/QuickDeedForm";
import { linkJobCompany } from "@/app/(dashboard)/companies/actions";
import { holdersOf, totalShares } from "@/lib/companies";
import { WhatsAppMenu } from "@/components/common/WhatsAppMenu";
import { jobTemplates, waNumber } from "@/lib/whatsapp";
import { portalOrigin } from "@/lib/hosts";
import { prisma } from "@/lib/prisma";
import { requirePermission } from "@/lib/session";
import { PERMISSIONS, userHasPermission } from "@/lib/permissions";
import { Card } from "@/components/ui/Card";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { classifyDeadline, formatCurrency, formatDate, formatDateJakarta, formatStatusLabel, getJakartaToday as getJakartaTodayDate, toDateInput } from "@/lib/format";
import { getValidNextStatuses } from "@/lib/jobStatus";
import {
  addJobTask,
  approveJobReview,
  changeJobStatusForm,
  requestJobRevision,
  submitJobForReview,
  updateJobDetails,
  updateTaskDueDate,
  createCovernote,
  setPpatStage,
  reviewChecklistDocument,
  toggleChecklistItem,
  toggleTaskStatus,
  createAppointment,
  cancelAppointment,
  receiveOriginalDocument,
  returnOriginalDocument,
  reopenJob
} from "@/app/(dashboard)/jobs/actions";
import { ClientUploadReview } from "@/components/jobs/ClientUploadReview";
import { DocumentAiPanel } from "@/components/documents/DocumentAiPanel";
import { toAnalysisView } from "@/lib/ai/analysisView";
import { latestAnalysisFor } from "@/lib/ai/documentAnalysis";
import { isAiEnabled } from "@/lib/ai/client";
import { deedTemplateOptions, getDeedTemplate, variantLabels } from "@/lib/deeds/registry";
import { SERVICE_CATALOG } from "@/lib/serviceCatalog";
import { createDeedDraft } from "@/app/(dashboard)/jobs/[id]/deeds/actions";
import { formatDateTime as fmtDeedTime } from "@/lib/format";
import { ConfirmButton } from "@/components/ui/ConfirmButton";
import { PortalAccountBanner } from "@/components/clients/PortalAccountBanner";
import { draftHash, reviewState } from "@/lib/deeds/review";
import { suggestCovernoteItems } from "@/lib/covernote";
import { stagesFor } from "@/lib/ppatStages";
import { unwrapProps, type Async } from "@/lib/pageProps";
import { getT } from "@/lib/i18n/server";
import { Popup } from "@/components/popup/Popup";
import { PopupSubmit } from "@/components/popup/PopupSubmit";
import { isNotary as isNotaryRole } from "@/lib/trash";
import { JobStatusForm } from "@/components/jobs/JobStatusForm";
import { PmpjForm, type PmpjInitial } from "@/components/jobs/PmpjForm";
import { AddPartyForm, EditPartyForm, MainRoleForm } from "@/components/jobs/JobPartyForms";
import { removeJobParty } from "@/app/(dashboard)/jobs/party-actions";
import { PARTY_ROLES, pmpjPeople } from "@/lib/jobParties";
import { missingIdentity, RISK_TONE } from "@/lib/pmpj";

export const dynamic = "force-dynamic";

export default async function JobDetailPage(props: Async<{
  params: { id: string };
  searchParams?: { created?: string; ok?: string; err?: string; portal?: string; doc?: string; cn?: string };
}>) {
  const { tp } = await getT();
  const {
  params,
  searchParams
} = await unwrapProps(props);
  const user = await requirePermission(PERMISSIONS.VIEW_JOBS);
  const canEdit = await userHasPermission(user.id, PERMISSIONS.EDIT_JOBS);
  const canViewFinance = await userHasPermission(user.id, PERMISSIONS.VIEW_FINANCE);
  const canViewDocuments = await userHasPermission(user.id, PERMISSIONS.VIEW_DOCUMENTS);
  const canUploadDocuments = await userHasPermission(user.id, PERMISSIONS.UPLOAD_DOCUMENTS);
  const canViewArchive = await userHasPermission(user.id, PERMISSIONS.VIEW_MINUTA);
  const canEditArchive = await userHasPermission(user.id, PERMISSIONS.EDIT_MINUTA);
  const canEditClients = await userHasPermission(user.id, PERMISSIONS.EDIT_CLIENTS);
  const canEditFinance = await userHasPermission(user.id, PERMISSIONS.EDIT_FINANCE);
  // Khusus peran Notaris: ubah job, setujui, selesaikan, batalkan (staf juga punya create_jobs).
  const isNotary = await isNotaryRole(user.id);
  const aiEnabled = isAiEnabled();

  const job = await prisma.job.findUnique({
    where: { id: params.id },
    include: {
      client: true,
      serviceType: true,
      company: true,
      pic: true,
      notary: true,
      tasks: { orderBy: { createdAt: "asc" } },
      deedDrafts: {
        orderBy: { updatedAt: "desc" },
        select: {
          id: true,
          templateKey: true,
          title: true,
          updatedAt: true,
          data: true,
          deed: { select: { deedNumber: true } },
          ppatDeed: { select: { deedNumber: true } },
          reviews: { orderBy: { sharedAt: "desc" }, take: 1, select: { dataHash: true, decision: true } }
        }
      },
      checklists: {
        include: {
          items: {
            include: { attachedDocument: { select: { id: true, fileName: true, uploadedAt: true, uploadedByClientAccountId: true } } }
          }
        }
      },
      payments: { where: { recordStatus: { not: "TRASHED" } } },
      documents: { where: { status: { not: "TRASHED" } } },
      deeds: { where: { recordStatus: { not: "TRASHED" } }, orderBy: { createdAt: "desc" } },
      ppatDeeds: { where: { recordStatus: { not: "TRASHED" } }, orderBy: { createdAt: "desc" }, select: { id: true, deedNumber: true, deedType: true, deedDate: true, submittedToBpnAt: true } },
      ppatStages: true,
      pmpjChecks: true,
      parties: {
        orderBy: { createdAt: "asc" },
        include: { client: { include: { _count: { select: { accounts: { where: { isActive: true } } } } } } }
      }
    }
  });

  if (!job) notFound();
  if (job.recordStatus === "TRASHED") redirect("/trash");
  const canTrashJob = await userHasPermission(user.id, PERMISSIONS.DELETE_JOBS);

  // Membuka halaman job = notifikasi Anda tentang job ini dianggap sudah dibaca.
  await prisma.notification.updateMany({
    where: { userId: user.id, isRead: false, relatedEntityType: "Job", relatedEntityId: job.id },
    data: { isRead: true }
  });

  const NOTARY_ONLY = ["READY_FOR_SIGNING", "COMPLETED", "CANCELLED"];
  // Pengajuan/persetujuan/revisi punya tombol sendiri; dropdown hanya untuk status lain.
  // Staf tidak bisa menarik pekerjaan yang sedang diperiksa / sudah disetujui Notaris.
  const lockedForStaff = !isNotary && (job.status === "REVIEW" || job.status === "READY_FOR_SIGNING");
  const nextStatuses = lockedForStaff
    ? []
    : getValidNextStatuses(job.status).filter(
        (s) =>
          s !== "REVIEW" &&
          s !== "READY_FOR_SIGNING" &&
          (isNotary || !NOTARY_ONLY.includes(s)) &&
          !((job.status === "REVIEW" || job.status === "READY_FOR_SIGNING") && s === "IN_PROGRESS") &&
          // Masih ada draft akta yang belum disahkan: "Selesai" lewat Sahkan & Daftarkan, bukan manual.
          !(s === "COMPLETED" && job.deedDrafts.some((d) => !d.deed && !d.ppatDeed))
      );
  const isFinal = job.status === "COMPLETED" || job.status === "CANCELLED";
  const staffOptions = isNotary && !isFinal
    ? await prisma.user.findMany({
        where: { isActive: true, role: { name: "STAFF" } },
        select: { id: true, name: true },
        orderBy: { name: "asc" }
      })
    : [];
  const dateInput = toDateInput;
  const openDrafts = job.deedDrafts.filter((d) => !d.deed && !d.ppatDeed).length;
  const isPpatService = !!SERVICE_CATALOG.find((c) => c.name === job.serviceType?.name)?.ppatType;
  const ppatStageDefs = stagesFor(job.ppatDeeds[0]?.deedType ?? SERVICE_CATALOG.find((c) => c.name === job.serviceType?.name)?.ppatType);
  const stageDone = new Map(job.ppatStages.map((st) => [st.step, st]));
  const nextStage = ppatStageDefs.find((d) => !stageDone.has(d.key));
  const covernoteItems = isNotary ? await suggestCovernoteItems(job.id) : [];
  // Jadwal tanda tangan / pertemuan untuk pekerjaan ini (yang akan datang dulu).
  const appointments = await prisma.appointment.findMany({ where: { jobId: job.id, recordStatus: "ACTIVE" }, orderBy: [{ date: "asc" }, { time: "asc" }] });
  // Data Perseroan: tampil untuk pekerjaan badan usaha (PT, CV, yayasan, koperasi, perkumpulan, saham).
  const isBadan = !!job.companyId || /\b(pt|cv|firma|yayasan|koperasi|perkumpulan|saham|perseroan|rups|pkr)\b/i.test(`${job.serviceType?.name ?? ""} ${job.description ?? ""}`);
  const companyOptions = isBadan && canEdit ? await prisma.company.findMany({ where: { recordStatus: "ACTIVE" }, orderBy: { nama: "asc" }, take: 500, select: { id: true, jenis: true, nama: true } }) : [];
  const holders = job.company ? holdersOf(job.company.pemegangSaham) : [];
  // Pesan WhatsApp siap kirim untuk klien pekerjaan ini.
  const hariIniWa = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta" }).format(new Date());
  const nextAppt = appointments.find((a) => a.date.toISOString().slice(0, 10) >= hariIniWa) ?? null;
  const sapaan = job.client.clientType && /badan|pt|cv|yayasan|perusahaan|koperasi/i.test(job.client.clientType) ? `Bapak/Ibu pengurus ${job.client.companyName ?? job.client.fullName}` : `Bapak/Ibu ${job.client.fullName}`;
  const waTemplates = jobTemplates({
    sapaan,
    layanan: job.serviceType?.name ?? job.description ?? "pekerjaan Anda",
    nomor: job.jobNumber,
    dokumenKurang: job.checklists.flatMap((c) => c.items.filter((i) => i.isRequired && i.status === "MISSING").map((i) => i.label)).slice(0, 15),
    jadwal: nextAppt ? { judul: nextAppt.title, tanggal: formatDate(nextAppt.date), jam: nextAppt.time } : null,
    sisaTagihan: job.payments.filter((p) => p.recordStatus === "ACTIVE" && p.status !== "REFUNDED").reduce((n, p) => n + Number(p.remainingAmount ?? 0), 0),
    portalUrl: portalOrigin() ? `${portalOrigin()}/portal` : null
  });
  // PMPJ untuk setiap pengguna jasa: klien utama dan semua pihak pekerjaan.
  const pmpjList = pmpjPeople(job);
  const pmpjIncomplete = pmpjList.filter((p) => p.missing.length).length;
  const pmpjInitialFor = (p: (typeof pmpjList)[number]): PmpjInitial => {
    const c = p.check;
    const korporasi = p.client.clientType === "Perusahaan";
    return {
      sourceOfFunds: c?.sourceOfFunds ?? "",
      sourceOfWealth: c?.sourceOfWealth ?? "",
      transactionPurpose: c?.transactionPurpose ?? job.serviceType?.name ?? "",
      transactionValue: c?.transactionValue ? Number(c.transactionValue).toLocaleString("id-ID") : "",
      actingFor: c?.actingFor ?? (korporasi ? "KORPORASI" : "SENDIRI"),
      beneficialOwner: c?.beneficialOwner ?? (korporasi ? (p.client.beneficialOwner ?? "") : ""),
      beneficialOwnerId: c?.beneficialOwnerId ?? "",
      isPep: c?.isPep ?? p.client.isPep,
      factors: { riskProfile: c?.riskProfile ?? null, riskBusiness: c?.riskBusiness ?? null, riskCountry: c?.riskCountry ?? null, riskProduct: c?.riskProduct ?? null },
      riskLevel: c?.riskLevel ?? "",
      metAt: toDateInput(c?.metAt ?? null),
      metPlace: c?.metPlace ?? "",
      screenedAt: toDateInput(c?.screenedAt ?? null),
      screeningClear: c?.screeningClear === true ? "ya" : c?.screeningClear === false ? "tidak" : "",
      analysis: c?.analysis ?? ""
    };
  };
  const todayStart = getJakartaTodayDate();
  // Dokumen asli klien yang dititipkan ke kantor untuk pekerjaan ini.
  const originals = await prisma.originalDocument.findMany({ where: { jobId: job.id }, orderBy: { receivedAt: "asc" } });

  // Riwayat pekerjaan dari audit log (status, draft akta, pengesahan).
  const timeline = await prisma.auditLog.findMany({
    where: {
      OR: [
        { entityType: "Job", entityId: job.id },
        { entityType: "DeedDraft", entityId: { in: job.deedDrafts.map((d) => d.id) } },
        { entityType: "Deed", entityId: { in: job.deeds.map((d) => d.id) } },
        { entityType: "PpatDeed", entityId: { in: job.ppatDeeds.map((d) => d.id) } }
      ]
    },
    orderBy: { timestamp: "desc" },
    take: 30,
    select: { id: true, action: true, timestamp: true, newValue: true, user: { select: { name: true } } }
  });

  // Unggahan klien yang bisa dianalisis AI: analisis terbaru per dokumen.
  const clientUploadIds = job.checklists
    .flatMap((c) => c.items)
    .filter((i) => i.attachedDocument?.uploadedByClientAccountId)
    .map((i) => i.attachedDocument!.id);
  const aiAnalyses = aiEnabled && canViewDocuments ? await latestAnalysisFor(clientUploadIds) : new Map();
  const totalChecklistItems = job.checklists.flatMap((c) => c.items).length;
  const completedChecklistItems = job.checklists.flatMap((c) => c.items).filter((i) => i.status === "COMPLETE").length;

  const OK_MSG: Record<string, string> = {
    submitted: "Pekerjaan diajukan ke Notaris. Notaris sudah diberi tahu.",
    approved: "Pekerjaan disetujui; PIC diberi tahu untuk menyiapkan penandatanganan.",
    revision: "Permintaan revisi terkirim ke PIC.",
    edited: "Perubahan pekerjaan tersimpan.",
    status: "Status pekerjaan diubah.",
    reopened: "Pekerjaan dibuka lagi.",
    covernote: "Covernote dibuat dan tersimpan di Document Vault."
  };
  const ERR_MSG: Record<string, string> = {
    nodraft: "Buat dan simpan draft akta dulu sebelum mengajukan ke Notaris.",
    submit: "Pekerjaan tidak bisa diajukan dari status sekarang.",
    state: "Status pekerjaan sudah berubah; muat ulang halaman.",
    note: "Tulis catatan revisi minimal 3 huruf.",
    edit: "Isian tidak valid; periksa kembali.",
    pic: "Staf yang dipilih tidak aktif.",
    status: "Status tidak berubah. Mungkin sudah diubah orang lain, atau masih ada draft akta yang belum disahkan.",
    schedule: "Jadwal tidak tersimpan. Periksa tanggal (tidak boleh sudah lewat) dan jamnya.",
    future: "Tanggal selesai tahap belum terjadi.",
    covernote: "Isi nama bank, nama debitur, dan minimal satu uraian."
  };
  const flashOk = searchParams?.ok ? OK_MSG[searchParams.ok] : undefined;
  const flashErr = searchParams?.err ? ERR_MSG[searchParams.err] : undefined;

  return (
    <div className="space-y-6">
      {flashOk && (
        <div className="rounded-md border border-status-on-track/40 bg-status-on-track/10 px-3 py-2 text-sm text-foreground">
          {tp(flashOk)} {searchParams?.ok === "covernote" ? searchParams.cn : null}
          {searchParams?.ok === "covernote" && searchParams.doc && (
            <>
              {" "}
              <a href={`/api/documents/${searchParams.doc}/download`} className="font-medium text-primary hover:underline">
                {tp("Unduh covernote")}
              </a>
            </>
          )}
        </div>
      )}
      {flashErr && (
        <div role="alert" className="rounded-md border border-status-overdue/40 bg-status-overdue/10 px-3 py-2 text-sm text-foreground">
          {tp(flashErr)}
        </div>
      )}
      {searchParams?.portal && <PortalAccountBanner status={searchParams.portal} />}
      {(searchParams?.created === "client" || searchParams?.created === "job") && (
        <div className="rounded-md border border-status-on-track/40 bg-status-on-track/10 px-3 py-2 text-sm text-foreground">
          {searchParams.created === "client" ? tp("Klien {0} dan pekerjaan", [job.client.clientNumber]) : tp("Pekerjaan")} {job.jobNumber} {tp("berhasil dibuat. Checklist dokumen sudah disiapkan sesuai layanan")}
          {job.pic ? tp("; {0} sudah diberi tahu dan pekerjaan langsung berjalan.", [job.pic.name]) : tp(". Tentukan PIC lewat \"Ubah pekerjaan\" agar staf mulai bekerja.")}
        </div>
      )}
      {/* Header */}
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
        <div>
          <p className="text-xs font-medium text-muted-foreground">{job.jobNumber}</p>
          <h1 className="break-words text-2xl font-extrabold tracking-tight text-foreground">{job.description || tp("(Tanpa deskripsi)")}</h1>
          <Link href={`/clients/${job.client.id}`} className="text-sm text-primary hover:underline">
            {job.client.fullName} · {job.client.clientNumber}
          </Link>
          {job.parties.length > 0 && (
            <p className="text-xs text-muted-foreground">
              {tp("Bersama")} {job.parties.map((p) => p.client.fullName).join(", ")}
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {job.deadline ? (
            <StatusBadge tone={classifyDeadline(job.deadline, job.status)} label={tp("Target {0}", [formatDate(job.deadline)])} />
          ) : (
            <span className="text-xs text-muted-foreground">{tp("Tanpa target")}</span>
          )}
          <span className="rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium text-foreground">
            {tp(formatStatusLabel(job.status))}
          </span>
          <WhatsAppMenu number={waNumber(job.client.phone)} templates={waTemplates} editHref={canEdit ? `/clients/${job.client.id}/edit` : undefined} />
          {canTrashJob && <TrashButton type="job" id={job.id} compact />}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Left column */}
        <div className="space-y-6 lg:col-span-2">
          {/* Info */}
          <Card>
            <h2 className="mb-3 text-base font-bold text-foreground">{tp("Informasi Pekerjaan")}</h2>
            <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm sm:grid-cols-4">
              <Info label={tp("Jenis Layanan")} value={job.serviceType?.name} />
              <Info label={tp("Status")} value={tp(formatStatusLabel(job.status))} />
              <Info label={tp("Prioritas")} value={tp(formatStatusLabel(job.priority))} />
              <Info label={tp("Target")} value={formatDate(job.deadline)} />
              <Info label={tp("Mulai")} value={formatDateJakarta(job.startDate)} />
              <Info label={tp("Selesai")} value={formatDateJakarta(job.completionDate)} />
              <Info label={tp("Staf (PIC)")} value={job.pic?.name} />
              <Info label={tp("Notaris")} value={job.notary?.name} />
            </dl>
            {job.notes && <p className="mt-3 whitespace-pre-line rounded-md bg-muted p-3 text-sm text-muted-foreground">{job.notes}</p>}
            {isNotary && !isFinal && (
              <div className="mt-4">
                <Popup trigger={tp("Ubah pekerjaan")} title={tp("Ubah pekerjaan")} description={tp("PIC, target, prioritas, dan catatan.")} className="rounded-md border border-border px-3 py-1.5 text-sm font-medium text-foreground hover:bg-muted">
                <form action={updateJobDetails.bind(null, job.id)} className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <label className="text-sm">
                    <span className="mb-1 block text-xs text-muted-foreground">{tp("Staf penanggung jawab (PIC)")}</span>
                    <select name="picId" defaultValue={job.picId ?? ""} className={fieldCls}>
                      <option value="">{tp("— Belum ditentukan —")}</option>
                      {staffOptions.map((u) => (
                        <option key={u.id} value={u.id}>{u.name}</option>
                      ))}
                      {job.pic && !staffOptions.some((u) => u.id === job.picId) && <option value={job.pic.id}>{job.pic.name}</option>}
                    </select>
                  </label>
                  <label className="text-sm">
                    <span className="mb-1 block text-xs text-muted-foreground">{tp("Target selesai")}</span>
                    <input type="date" name="deadline" defaultValue={dateInput(job.deadline)} className={fieldCls} />
                  </label>
                  <label className="text-sm">
                    <span className="mb-1 block text-xs text-muted-foreground">{tp("Prioritas")}</span>
                    <select name="priority" defaultValue={job.priority} className={fieldCls}>
                      <option value="LOW">{tp("Rendah")}</option>
                      <option value="NORMAL">{tp("Normal")}</option>
                      <option value="HIGH">{tp("Tinggi")}</option>
                      <option value="URGENT">{tp("Mendesak")}</option>
                    </select>
                  </label>
                  <label className="text-sm sm:col-span-3">
                    <span className="mb-1 block text-xs text-muted-foreground">{tp("Keterangan")}</span>
                    <input name="description" defaultValue={job.description ?? ""} maxLength={500} className={fieldCls} />
                  </label>
                  <label className="text-sm sm:col-span-3">
                    <span className="mb-1 block text-xs text-muted-foreground">{tp("Catatan")}</span>
                    <textarea name="notes" rows={3} defaultValue={job.notes ?? ""} className={fieldCls} />
                  </label>
                  <div className="sm:col-span-3">
                    <PopupSubmit>
                      {tp("Simpan perubahan")}
                    </PopupSubmit>
                    <span className="ml-2 text-xs text-muted-foreground">{tp("PIC baru otomatis menerima notifikasi dan tugas yang belum selesai.")}</span>
                  </div>
                </form>
                              </Popup>
              </div>
            )}
          </Card>

          {/* Para pihak: klien lain dalam pekerjaan yang sama */}
          <Card>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-foreground">{tp("Para Pihak")}</h2>
                <p className="text-xs text-muted-foreground">{tp("Klien lain dalam pekerjaan ini. Tidak perlu membuat pekerjaan baru untuk setiap klien.")}</p>
              </div>
              {canEdit && job.status !== "CANCELLED" && (
                <Popup trigger={tp("+ Tambah pihak")} title={tp("Tambah pihak")} description={tp("Pilih klien yang sudah terdaftar.")} className="rounded-md border border-border px-3 py-1.5 text-sm font-medium text-foreground hover:bg-muted">
                  <AddPartyForm jobId={job.id} roles={PARTY_ROLES} exclude={[job.clientId, ...job.parties.map((p) => p.clientId)]} />
                </Popup>
              )}
            </div>
            <ul className="divide-y divide-border text-sm">
              <li className="flex flex-wrap items-center justify-between gap-3 py-2.5">
                <div className="min-w-0">
                  <Link href={`/clients/${job.client.id}`} className="font-medium text-foreground hover:underline">
                    {job.client.fullName}
                  </Link>
                  <p className="text-xs text-muted-foreground">
                    {job.client.clientNumber} · {job.clientRole ? `${job.clientRole} · ` : ""}
                    {tp("Klien utama")}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">{tp("Portal: lihat semua")}</span>
                  {canEdit && (
                    <Popup trigger={tp("Ubah")} title={tp("Peran klien utama")} className="rounded-md px-2 py-1 text-xs font-medium text-primary hover:bg-muted">
                      <MainRoleForm jobId={job.id} roles={PARTY_ROLES} role={job.clientRole ?? ""} />
                    </Popup>
                  )}
                </div>
              </li>
              {job.parties.map((p) => (
                <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
                  <div className="min-w-0">
                    <Link href={`/clients/${p.client.id}`} className="font-medium text-foreground hover:underline">
                      {p.client.fullName}
                    </Link>
                    <p className="text-xs text-muted-foreground">
                      {p.client.clientNumber}
                      {p.role ? ` · ${p.role}` : ""}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${p.portalAccess ? "bg-status-on-track/10 text-status-on-track" : "bg-muted text-muted-foreground"}`}>
                      {p.portalAccess ? (p.client._count.accounts ? tp("Portal: lihat progres") : tp("Portal: belum punya akun")) : tp("Portal: tidak terlihat")}
                    </span>
                    {canEdit && (
                      <>
                        <Popup trigger={tp("Ubah")} title={p.client.fullName} className="rounded-md px-2 py-1 text-xs font-medium text-primary hover:bg-muted">
                          <EditPartyForm partyId={p.id} roles={PARTY_ROLES} role={p.role ?? ""} portalAccess={p.portalAccess} hasAccount={p.client._count.accounts > 0} />
                        </Popup>
                        <form action={removeJobParty.bind(null, p.id)}>
                          <ConfirmButton message={tp("Keluarkan {0} dari pekerjaan ini? Data kliennya tetap ada.", [p.client.fullName])} className="rounded-md px-2 py-1 text-xs font-medium text-status-overdue hover:bg-muted">
                            {tp("Keluarkan")}
                          </ConfirmButton>
                        </form>
                      </>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </Card>

          {/* Checklist */}
          <Card>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-bold text-foreground">
                {tp("Checklist Dokumen (")}{completedChecklistItems}/{totalChecklistItems})
              </h2>
            </div>
            {totalChecklistItems === 0 ? (
              <p className="text-sm text-muted-foreground">{tp("Tidak ada checklist untuk pekerjaan ini.")}</p>
            ) : (
              <div className="space-y-1.5">
                {job.checklists.flatMap((checklist) =>
                  checklist.items.map((item) => (
                    <form
                      key={item.id}
                      action={canEdit ? toggleChecklistItem.bind(null, item.id, job.id) : undefined}
                      className="flex items-center justify-between rounded-md px-2 py-1.5 hover:bg-muted/50"
                    >
                      <button
                        type="submit"
                        disabled={!canEdit}
                        className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-left text-sm disabled:cursor-default"
                      >
                        <span
                          className={
                            item.status === "COMPLETE"
                              ? "flex h-4 w-4 shrink-0 items-center justify-center rounded border border-status-on-track bg-status-on-track text-[10px] text-background"
                              : "h-4 w-4 shrink-0 rounded border border-border"
                          }
                        >
                          {item.status === "COMPLETE" && "✓"}
                        </span>
                        <span className={item.status === "COMPLETE" ? "text-muted-foreground line-through" : "text-foreground"}>
                          {item.label}
                        </span>
                        {item.isRequired && item.status !== "COMPLETE" && (
                          <span className="text-[10px] font-medium text-status-overdue">{tp("wajib")}</span>
                        )}
                        {item.reviewStatus === "PENDING_REVIEW" && (
                          <span className="rounded-full bg-status-due-soon/10 px-2 py-0.5 text-[10px] font-medium text-status-due-soon">
                            {tp("unggahan klien · menunggu pemeriksaan")}
                          </span>
                        )}
                        {item.reviewStatus === "NEEDS_REVISION" && item.status !== "COMPLETE" && (
                          <span className="rounded-full bg-status-overdue/10 px-2 py-0.5 text-[10px] font-medium text-status-overdue">
                            {tp("diminta perbaikan")}
                          </span>
                        )}
                      </button>
                    </form>
                  ))
                )}
                {/* Pemeriksaan unggahan klien (portal) */}
                {job.checklists
                  .flatMap((c) => c.items)
                  .filter((item) => item.attachedDocument?.uploadedByClientAccountId)
                  .map((item) => (
                    <ClientUploadReview
                      key={`review-${item.id}`}
                      item={{
                        id: item.id,
                        label: item.label,
                        status: item.status,
                        reviewStatus: item.reviewStatus,
                        reviewNote: item.reviewNote,
                        document: item.attachedDocument!
                      }}
                      canReview={canEdit}
                      canViewDocuments={canViewDocuments}
                      action={reviewChecklistDocument.bind(null, item.id, job.id)}
                      aiPanel={
                        aiEnabled && canViewDocuments ? (
                          <DocumentAiPanel
                            compact
                            documentId={item.attachedDocument!.id}
                            expectedLabel={item.label}
                            returnPath={`/jobs/${job.id}`}
                            analysis={aiAnalyses.has(item.attachedDocument!.id) ? toAnalysisView(aiAnalyses.get(item.attachedDocument!.id)!) : null}
                            canAnalyze={canUploadDocuments}
                            canApply={canEditClients}
                            clientValues={{
                              nik: job.client.nik,
                              npwp: job.client.npwp,
                              address: job.client.address,
                              city: job.client.city,
                              companyName: job.client.companyName
                            }}
                          />
                        ) : null
                      }
                    />
                  ))}
              </div>
            )}
          </Card>

          {/* Data Perseroan */}
          {isBadan && (
            <Card>
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-bold text-foreground">{tp("Data Perseroan")}</h2>
                {job.company && (
                  <Link href={`/companies/${job.company.id}`} className="text-sm font-medium text-primary hover:underline">
                    {tp("Buka / ubah")}
                  </Link>
                )}
              </div>
              {job.company ? (
                <div className="space-y-1 text-sm">
                  <p className="font-semibold text-foreground">
                    {job.company.jenis} {job.company.nama}
                    {job.company.kedudukan ? `, ${job.company.kedudukan}` : ""}
                  </p>
                  <p className="text-muted-foreground">
                    {holders.length
                      ? `${tp("Pemegang saham:")} ${holders.map((h) => `${h.nama} ${h.jumlah.toLocaleString("id-ID")}`).join("; ")} (${totalShares(holders).toLocaleString("id-ID")} ${tp("saham")})`
                      : tp("Pemegang saham belum diisi.")}
                  </p>
                  <p className="text-xs text-muted-foreground">{tp("Draft akta baru untuk pekerjaan ini terisi otomatis dari data ini; susunan saham diperbarui setelah akta peralihan saham / PKR disahkan.")}</p>
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">{tp("Hubungkan pekerjaan ini dengan Data Perseroan supaya draft PKR / peralihan saham terisi otomatis.")}</p>
              )}
              {canEdit && (
                <form action={linkJobCompany.bind(null, job.id)} className="mt-3 flex flex-wrap items-center gap-2">
                  <select name="companyId" defaultValue={job.companyId ?? ""} className="h-9 min-w-[220px] rounded-md border border-input bg-background px-2 text-sm">
                    <option value="">{tp("— tidak dihubungkan —")}</option>
                    {companyOptions.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.jenis} {c.nama}
                      </option>
                    ))}
                    <option value="__new">{tp("+ Tambah Data Perseroan baru")}</option>
                  </select>
                  <button type="submit" className="h-9 rounded-md border border-border px-3 text-sm font-medium hover:bg-muted">
                    {tp("Simpan")}
                  </button>
                </form>
              )}
            </Card>
          )}

          {/* PMPJ per pengguna jasa (Permenkum 10/2026) */}
          <Card>
            <div id="pmpj" className="flex scroll-mt-24 flex-wrap items-center gap-2">
              <h2 className="text-base font-bold text-foreground">{tp("Mengenali klien (PMPJ)")}</h2>
              <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${pmpjIncomplete ? "bg-status-due-soon/10 text-status-due-soon" : "bg-status-on-track/10 text-status-on-track"}`}>
                {pmpjIncomplete ? (pmpjList.length > 1 ? tp("{0} dari {1} belum lengkap", [pmpjIncomplete, pmpjList.length]) : tp("Belum lengkap")) : tp("Lengkap")}
              </span>
            </div>
            <ul className="mt-2 divide-y divide-border">
              {pmpjList.map((p) => (
                <li key={p.client.id} className="py-3 first:pt-1 last:pb-0">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-foreground">
                        {pmpjList.length > 1 && <span className="break-words">{p.client.fullName}</span>}
                        {pmpjList.length > 1 && p.role && <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">{p.role}</span>}
                        {pmpjList.length > 1 && (
                          <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${p.missing.length ? "bg-status-due-soon/10 text-status-due-soon" : "bg-status-on-track/10 text-status-on-track"}`}>
                            {p.missing.length ? tp("Belum lengkap") : tp("Lengkap")}
                          </span>
                        )}
                        {p.check?.riskLevel && (
                          <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${RISK_TONE[p.check.riskLevel] ?? ""}`}>
                            {tp("Risiko")} {tp(formatStatusLabel(p.check.riskLevel)).toLowerCase()}
                          </span>
                        )}
                      </p>
                      <p className="mt-1 text-sm text-muted-foreground">
                        {p.missing.length ? (
                          <>
                            {tp("Belum ada:")} {p.missing.map((m) => tp(m)).join(", ")}.
                            {missingIdentity(p.client).length > 0 && canEditClients && (
                              <>
                                {" "}
                                <Link href={`/clients/${p.client.id}/edit`} scroll={false} className="font-medium text-primary hover:underline">
                                  {tp("Lengkapi identitas klien")}
                                </Link>
                              </>
                            )}
                          </>
                        ) : (
                          tp("Bertemu langsung {0}, daftar dicek {1}.", [formatDate(p.check!.metAt), formatDate(p.check!.screenedAt)])
                        )}
                      </p>
                      <a href={`/api/clients/${p.client.id}/pmpj-form?job=${job.id}`} className="mt-1 inline-block text-xs font-medium text-primary hover:underline">
                        {tp("Unduh formulir PMPJ (Word)")}
                      </a>
                    </div>
                    {canEdit && job.status !== "CANCELLED" && (
                      <Popup
                        trigger={p.check ? tp("Ubah PMPJ") : tp("Isi PMPJ")}
                        title={pmpjList.length > 1 ? `${tp("PMPJ")} · ${p.client.fullName}` : tp("Mengenali klien (PMPJ)")}
                        description={tp("Wajib untuk setiap pengguna jasa sebelum akta disahkan. Boleh disimpan bertahap.")}
                        wide
                        className="shrink-0 rounded-md border border-border px-3 py-1.5 text-sm font-medium text-foreground hover:bg-muted"
                      >
                        <PmpjForm jobId={job.id} clientId={p.client.id} isNotary={isNotary} today={hariIniWa} initial={pmpjInitialFor(p)} />
                      </Popup>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </Card>

          {/* Draft Akta */}
          <Card>
            <h2 className="mb-3 text-base font-bold text-foreground">{tp("Draft Akta (")}{job.deedDrafts.length})</h2>
            {job.deedDrafts.length > 0 && (
              <ul className="mb-3 divide-y divide-border text-sm">
                {job.deedDrafts.map((d) => (
                  <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <Link href={`/jobs/${job.id}/deeds/${d.id}`} className="font-medium text-primary hover:underline">
                      {d.title ?? d.templateKey}
                      {d.deed ? <span className="ml-2 text-xs font-normal text-status-on-track">{tp("Disahkan · No.")} {d.deed.deedNumber}</span> : null}
                      {d.ppatDeed ? <span className="ml-2 text-xs font-normal text-status-on-track">{tp("Disahkan · Akta PPAT No.")} {d.ppatDeed.deedNumber}</span> : null}
                      {!d.deed && !d.ppatDeed &&
                        (() => {
                          const st = reviewState(d.reviews[0], draftHash(d.data));
                          const map: Record<string, [string, string] | null> = {
                            none: null,
                            waiting: ["menunggu klien", "text-muted-foreground"],
                            approved: ["klien setuju", "text-status-on-track"],
                            changes: ["klien minta koreksi", "text-status-overdue"],
                            outdated: ["perlu dibagikan ulang ke klien", "text-status-due-soon"]
                          };
                          const v = map[st];
                          return v ? <span className={`ml-2 text-xs font-normal ${v[1]}`}>· {tp(v[0])}</span> : null;
                        })()}
                    </Link>
                    <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                      {tp("diperbarui")} {fmtDeedTime(d.updatedAt)}
                      <a href={`/api/deeds/${d.id}/minuta`} className="text-foreground hover:underline">{variantLabels(getDeedTemplate(d.templateKey)).minuta}</a>
                      <a href={`/api/deeds/${d.id}/salinan`} className="text-status-overdue hover:underline">{variantLabels(getDeedTemplate(d.templateKey)).salinan}</a>
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {canEdit ? (
              (() => {
                const options = deedTemplateOptions();
                const suggested = SERVICE_CATALOG.find((c) => c.name === job.serviceType?.name)?.deedKey;
                if (options.length === 0) return null;
                if (isFinal) return null;
                const form = (
                  <form action={createDeedDraft.bind(null, job.id)} className="space-y-4">
                    <select
                      name="templateKey"
                      defaultValue={suggested && options.some((o) => o.key === suggested) ? suggested : options[0].key}
                      className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
                    >
                      {options.map((o) => (
                        <option key={o.key} value={o.key}>
                          {o.title}
                        </option>
                      ))}
                    </select>
                    <PopupSubmit>{tp("Buat Draft Akta")}</PopupSubmit>
                  </form>
                );
                // Sudah ada draft: pembuatan draft lain disembunyikan agar tidak terbuat ganda.
                const first = job.deedDrafts.length === 0;
                return (
                  <Popup
                    trigger={first ? tp("+ Buat Draft Akta") : tp("+ Draft akta lain untuk pekerjaan ini")}
                    title={tp("Buat Draft Akta")}
                    description={tp("Data klien terisi otomatis dari pekerjaan ini.")}
                    className={first ? undefined : "text-xs font-medium text-primary hover:underline"}
                  >
                    {form}
                  </Popup>
                );
              })()
            ) : (
              job.deedDrafts.length === 0 && <p className="text-sm text-muted-foreground">{tp("Belum ada draft akta.")}</p>
            )}
            {(job.deeds.length > 0 || job.ppatDeeds.length > 0) && openDrafts > 0 && !isFinal && (
              <p className="mt-2 rounded-md bg-status-due-soon/10 px-3 py-2 text-xs text-foreground">
                {tp("Masih ada")} {openDrafts} {tp("draft belum disahkan. Pekerjaan selesai otomatis setelah semua draft disahkan; hapus draft yang tidak dipakai.")}
              </p>
            )}
            <p className="mt-2 text-xs text-muted-foreground">
              {tp("Data klien terisi otomatis; hasil berupa Word format akta kantor (Minuta hitam, Salinan merah).")}
            </p>
          </Card>

          {/* Tasks */}
          <Card>
            <h2 className="mb-3 text-base font-bold text-foreground">{tp("Tugas (")}{job.tasks.length})</h2>
            <div className="space-y-1.5">
              {job.tasks.map((task) => (
                <div key={task.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md px-2 py-1.5 hover:bg-muted/50">
                <form action={canEdit ? toggleTaskStatus.bind(null, task.id, job.id) : undefined} className="min-w-0 flex-1">
                  <button type="submit" disabled={!canEdit} className="flex min-w-0 items-center gap-2 text-left text-sm disabled:cursor-default">
                    <span
                      className={
                        task.status === "DONE"
                          ? "flex h-4 w-4 shrink-0 items-center justify-center rounded border border-status-on-track bg-status-on-track text-[10px] text-background"
                          : "h-4 w-4 shrink-0 rounded border border-border"
                      }
                    >
                      {task.status === "DONE" && "✓"}
                    </span>
                    <span className={task.status === "DONE" ? "text-muted-foreground line-through" : "text-foreground"}>
                      {task.title}
                    </span>
                  </button>
                </form>
                {task.dueDate && task.status !== "DONE" && !isNotary && (
                  <StatusBadge tone={classifyDeadline(task.dueDate, "OPEN")} label={tp("Tenggat {0}", [formatDate(task.dueDate)])} />
                )}
                {isNotary && task.status !== "DONE" && (
                  // Notaris dapat mengatur / menyesuaikan tenggat tugas.
                  <form action={updateTaskDueDate.bind(null, task.id, job.id)} className="flex flex-wrap items-center gap-1">
                    {task.dueDate && <StatusBadge tone={classifyDeadline(task.dueDate, "OPEN")} label={formatDate(task.dueDate)} />}
                    <input type="date" name="dueDate" defaultValue={toDateInput(task.dueDate)} className="rounded border border-border bg-background px-1.5 py-0.5 text-xs" />
                    <button type="submit" className="rounded border border-border px-1.5 py-0.5 text-xs hover:bg-muted">
                      {tp("Simpan")}
                    </button>
                  </form>
                )}
                </div>
              ))}
              {job.tasks.length === 0 && <p className="text-sm text-muted-foreground">{tp("Belum ada tugas.")}</p>}
            </div>

            {canEdit && (
              <div className="mt-3 border-t border-border pt-3">
                <Popup trigger={tp("+ Tambah tugas")} title={tp("Tambah tugas")} className="rounded-md border border-border px-3 py-1.5 text-sm font-medium text-foreground hover:bg-muted">
                <form action={addJobTask.bind(null, job.id)} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <label className="sm:col-span-2">
                    <span className="mb-1 block text-xs text-muted-foreground">{tp("Tugas")}</span>
                    <input name="title" required pattern=".*\S.*" maxLength={300} placeholder={tp("Tambah tugas baru...")} className={fieldCls} />
                  </label>
                  <label>
                    <span className="mb-1 block text-xs text-muted-foreground">{tp("Tenggat (opsional)")}</span>
                    <input type="date" name="dueDate" className={fieldCls} />
                  </label>
                  <div className="sm:col-span-2">
                    <PopupSubmit>{tp("Tambah")}</PopupSubmit>
                  </div>
                </form>
                </Popup>
              </div>
            )}
          </Card>

          {/* Jadwal */}
          <Card>
            <h2 className="mb-1 text-base font-bold text-foreground">{tp("Jadwal (")}{appointments.length})</h2>
            <p className="mb-2 text-xs text-muted-foreground">{tp("Jadwal tanda tangan atau pertemuan. Tampil di Kalender; klien diberi tahu lewat portal.")}</p>
            <div className="divide-y divide-border">
              {appointments.map((a) => {
                const past = a.date.getTime() < todayStart.getTime();
                return (
                  <div key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                    <div className="min-w-0">
                      <p className={past ? "text-muted-foreground" : "font-medium text-foreground"}>
                        {a.type === "signing" ? tp("Tanda tangan akta") : a.type === "follow-up" ? tp("Tindak lanjut") : tp("Pertemuan")} · {formatDate(a.date)}
                        {a.time ? tp(" · {0} WIB", [a.time]) : ""}
                        {past ? ` ${tp("(lewat)")}` : ""}
                      </p>
                      {a.notes && <p className="break-words text-xs text-muted-foreground">{a.notes}</p>}
                    </div>
                    {canEdit && !past && (
                      <form action={cancelAppointment.bind(null, a.id)}>
                        <ConfirmButton message={tp("Batalkan jadwal ini? Klien akan diberi tahu lewat portal.")} className="text-xs text-status-overdue hover:underline">
                          {tp("Batalkan")}
                        </ConfirmButton>
                      </form>
                    )}
                  </div>
                );
              })}
              {appointments.length === 0 && <p className="py-2.5 text-sm text-muted-foreground">{tp("Belum ada jadwal.")}</p>}
            </div>
            {canEdit && !isFinal && (
              <div className="mt-3 border-t border-border pt-3">
              <Popup trigger={tp("+ Tambah jadwal")} title={tp("Tambah jadwal")} description={tp("Jadwal tanda tangan atau pertemuan. Tampil di Kalender; klien diberi tahu lewat portal.")} className="rounded-md border border-border px-3 py-1.5 text-sm font-medium text-foreground hover:bg-muted">
              <form action={createAppointment.bind(null, job.id)} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <label>
                  <span className="mb-1 block text-xs text-muted-foreground">{tp("Jenis")}</span>
                  <select name="type" defaultValue="signing" className={fieldCls}>
                    <option value="signing">{tp("Tanda tangan akta")}</option>
                    <option value="meeting">{tp("Pertemuan")}</option>
                    <option value="follow-up">{tp("Tindak lanjut")}</option>
                  </select>
                </label>
                <label>
                  <span className="mb-1 block text-xs text-muted-foreground">{tp("Tanggal")}</span>
                  <input type="date" name="date" required min={toDateInput(todayStart)} className={fieldCls} />
                </label>
                <label>
                  <span className="mb-1 block text-xs text-muted-foreground">{tp("Jam")}</span>
                  <input type="time" name="time" className={fieldCls} />
                </label>
                <label>
                  <span className="mb-1 block text-xs text-muted-foreground">{tp("Catatan (opsional)")}</span>
                  <input name="notes" maxLength={300} placeholder={tp("mis. bawa KTP & sertipikat asli")} className={fieldCls} />
                </label>
                <div className="sm:col-span-2"><PopupSubmit>
                  {tp("Jadwalkan")}
                </PopupSubmit></div>
              </form>
              </Popup>
              </div>
            )}
          </Card>

          {/* Dokumen asli */}
          <Card>
            <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-bold text-foreground">
                {tp("Dokumen Asli Dititipkan (")}{originals.filter((o) => !o.returnedAt).length} {tp("masih di kantor)")}
              </h2>
              {originals.length > 0 && (
                <a href={`/api/jobs/${job.id}/tanda-terima`} className="text-xs font-medium text-primary hover:underline">
                  {tp("Unduh tanda terima (Word)")}
                </a>
              )}
            </div>
            <p className="mb-2 text-xs text-muted-foreground">{tp("Sertipikat, BPKB, dan surat asli lain yang diterima dari klien. Catat saat diterima dan saat dikembalikan.")}</p>
            <div className="divide-y divide-border">
              {originals.map((o) => (
                <div key={o.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                  <div className="min-w-0">
                    <p className="break-words font-medium text-foreground">{o.description}</p>
                    <p className="text-xs text-muted-foreground">
                      {tp("Diterima::dok")} {formatDate(o.receivedAt)}
                      {o.receivedFrom ? tp(" dari {0}", [o.receivedFrom]) : ""}
                      {o.notes ? ` · ${o.notes}` : ""}
                    </p>
                  </div>
                  {o.returnedAt ? (
                    <span className="text-xs text-status-on-track">
                      {tp("Dikembalikan::dok")} {formatDate(o.returnedAt)}
                      {o.returnedTo ? tp(" kepada {0}", [o.returnedTo]) : ""}
                    </span>
                  ) : canEdit ? (
                    <form action={returnOriginalDocument.bind(null, o.id)} className="flex flex-wrap items-center gap-2">
                      <input name="returnedTo" required minLength={2} maxLength={120} placeholder={tp("Dikembalikan kepada")} className="w-44 rounded-md border border-border bg-background px-2 py-1 text-xs text-foreground" />
                      <button type="submit" className="rounded-md border border-border px-2.5 py-1 text-xs font-medium text-foreground hover:bg-muted">
                        {tp("Tandai dikembalikan")}
                      </button>
                    </form>
                  ) : (
                    <span className="text-xs text-status-due-soon">{tp("Masih di kantor")}</span>
                  )}
                </div>
              ))}
              {originals.length === 0 && <p className="py-2.5 text-sm text-muted-foreground">{tp("Belum ada dokumen asli yang dicatat.")}</p>}
            </div>
            {canEdit && (
              <div className="mt-3 border-t border-border pt-3">
              <Popup trigger={tp("+ Terima dokumen asli")} title={tp("Terima dokumen asli")} description={tp("Sertipikat, BPKB, dan surat asli lain yang diterima dari klien. Catat saat diterima dan saat dikembalikan.")} className="rounded-md border border-border px-3 py-1.5 text-sm font-medium text-foreground hover:bg-muted">
              <form action={receiveOriginalDocument.bind(null, job.id)} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <label>
                  <span className="mb-1 block text-xs text-muted-foreground">{tp("Dokumen asli")}</span>
                  <input name="description" required minLength={3} maxLength={300} placeholder={tp("mis. Sertipikat Hak Milik Nomor 123/Babakan")} className={fieldCls} />
                </label>
                <label>
                  <span className="mb-1 block text-xs text-muted-foreground">{tp("Diterima dari")}</span>
                  <input name="receivedFrom" maxLength={120} className={fieldCls} />
                </label>
                <label>
                  <span className="mb-1 block text-xs text-muted-foreground">{tp("Tanggal")}</span>
                  <input type="date" name="receivedAt" defaultValue={toDateInput(todayStart)} className={fieldCls} />
                </label>
                <div className="sm:col-span-2"><PopupSubmit>
                  {tp("Catat diterima")}
                </PopupSubmit></div>
              </form>
              </Popup>
              </div>
            )}
          </Card>

          {/* Documents */}
          {canViewDocuments && (
            <Card>
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-bold text-foreground">{tp("Dokumen (")}{job.documents.length})</h2>
                {canUploadDocuments && (
                  <Link href={`/documents/new?jobId=${job.id}`} scroll={false} className="text-xs font-medium text-primary hover:underline">
                    {tp("+ Upload Dokumen")}
                  </Link>
                )}
              </div>
              {job.documents.length === 0 ? (
                <p className="text-sm text-muted-foreground">{tp("Belum ada dokumen untuk pekerjaan ini.")}</p>
              ) : (
                <ul className="divide-y divide-border text-sm">
                  {job.documents.map((doc) => (
                    <li key={doc.id} className="flex items-center justify-between gap-3 py-2">
                      <Link href={`/documents/${doc.id}`} className="min-w-0 break-all text-foreground hover:underline">
                        {doc.fileName}
                      </Link>
                      <span className="shrink-0 text-xs text-muted-foreground">{tp(formatStatusLabel(doc.category))}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          )}

          {/* Proses PPAT */}
          {ppatStageDefs.length > 0 && (
            <Card>
              <h2 className="mb-3 text-base font-bold text-foreground">
                {tp("Proses PPAT (")}{ppatStageDefs.filter((d) => stageDone.has(d.key)).length}/{ppatStageDefs.length})
              </h2>
              <ol className="space-y-2">
                {ppatStageDefs.map((d, i) => {
                  const done = stageDone.get(d.key);
                  const isNext = nextStage?.key === d.key;
                  return (
                    <li key={d.key} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                      <span className="flex min-w-0 flex-wrap items-center gap-2">
                        <span
                          className={
                            done
                              ? "flex h-5 w-5 items-center justify-center rounded-full bg-status-on-track text-[11px] text-background"
                              : isNext
                                ? "flex h-5 w-5 items-center justify-center rounded-full border-2 border-primary text-[11px] text-primary"
                                : "flex h-5 w-5 items-center justify-center rounded-full border border-border text-[11px] text-muted-foreground"
                          }
                        >
                          {done ? "✓" : i + 1}
                        </span>
                        <span className={done ? "text-foreground" : isNext ? "font-medium text-foreground" : "text-muted-foreground"}>{d.label}</span>
                        {done && (
                          <span className="text-xs text-muted-foreground">
                            {formatDateJakarta(done.doneAt)}
                            {done.reference ? ` · ${done.reference}` : ""}
                          </span>
                        )}
                      </span>
                      {canEdit && !done && isNext && d.key !== "TANDA_TANGAN" && (
                        <form action={setPpatStage.bind(null, job.id, d.key)} className="flex flex-wrap items-center gap-1">
                          {d.refLabel && <input name="reference" placeholder={d.refLabel} className="w-40 rounded border border-border bg-background px-2 py-1 text-xs" />}
                          <input type="date" name="date" defaultValue={toDateInput(getJakartaTodayDate())} className="rounded border border-border bg-background px-2 py-1 text-xs" />
                          <button type="submit" className="rounded bg-primary px-2 py-1 text-xs font-medium text-primary-foreground hover:opacity-90">
                            {tp("Selesai")}
                          </button>
                        </form>
                      )}
                      {isNotary && done && (
                        <form action={setPpatStage.bind(null, job.id, d.key)}>
                          <input type="hidden" name="undo" value="1" />
                          <button type="submit" className="text-xs text-muted-foreground hover:text-status-overdue">
                            {tp("batalkan")}
                          </button>
                        </form>
                      )}
                    </li>
                  );
                })}
              </ol>
              <p className="mt-2 text-xs text-muted-foreground">
                {tp("Tanda tangan & penyampaian ke BPN tercentang otomatis dari Buku Akta PPAT. Tahap yang tertahan diingatkan setiap pagi; klien melihat kemajuannya di portal.")}
              </p>
            </Card>
          )}

          {/* Akta PPAT (layanan selaku PPAT) */}
          {canViewArchive && (isPpatService || job.ppatDeeds.length > 0) && (
            <Card>
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-bold text-foreground">{tp("Akta PPAT (")}{job.ppatDeeds.length})</h2>
                {canEditArchive && !isFinal && (
                  <Link href={`/ppat/new?jobId=${job.id}`} scroll={false} className="text-xs font-medium text-primary hover:underline">
                    {tp("+ Daftarkan akta PPAT")}
                  </Link>
                )}
              </div>
              {job.ppatDeeds.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  {tp("Setelah akta ditandatangani, daftarkan di sini: nomor PPAT otomatis, tugas ke Kantor Pertanahan (7 hari kerja) dibuat, dan pekerjaan selesai.")}
                </p>
              ) : (
                <ul className="divide-y divide-border text-sm">
                  {job.ppatDeeds.map((p) => (
                    <li key={p.id} className="flex items-center justify-between gap-3 py-2">
                      <Link href={`/ppat/${p.id}`} className="min-w-0 break-words text-foreground hover:underline">
                        {p.deedNumber} — {p.deedType}
                      </Link>
                      <span className="text-xs text-muted-foreground">
                        {formatDate(p.deedDate)} · {p.submittedToBpnAt ? tp("sudah ke BPN") : tp("belum ke BPN")}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          )}

          {/* Covernote ke bank (Notaris/PPAT) */}
          {isNotary && (isPpatService || job.ppatDeeds.length > 0 || job.deeds.length > 0) && (
            <Card>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-bold text-foreground">{tp("Covernote ke bank")}</h2>
                <Popup trigger={tp("+ Buat covernote")} title={tp("Covernote ke bank")} className="rounded-md border border-border px-3 py-1.5 text-sm font-medium text-foreground hover:bg-muted">
                <form action={createCovernote.bind(null, job.id)} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="text-sm">
                    <span className="mb-1 block text-xs text-muted-foreground">{tp("Kepada (bank & cabang)")}</span>
                    <input name="bank" required placeholder={tp("mis. PT Bank Mandiri (Persero) Tbk. KCP Bogor Pajajaran")} className={fieldCls} />
                  </label>
                  <label className="text-sm">
                    <span className="mb-1 block text-xs text-muted-foreground">{tp("Alamat bank (opsional)")}</span>
                    <input name="bankAddress" className={fieldCls} />
                  </label>
                  <label className="text-sm">
                    <span className="mb-1 block text-xs text-muted-foreground">{tp("Nama debitur")}</span>
                    <input name="debtor" required defaultValue={job.client.fullName} className={fieldCls} />
                  </label>
                  <label className="text-sm">
                    <span className="mb-1 block text-xs text-muted-foreground">{tp("Perkiraan penyerahan sertipikat")}</span>
                    <input name="estimate" type="date" className={fieldCls} />
                  </label>
                  <label className="text-sm sm:col-span-2">
                    <span className="mb-1 block text-xs text-muted-foreground">{tp("Uraian (satu poin per baris; terisi dari akta pekerjaan ini)")}</span>
                    <textarea name="items" rows={6} required defaultValue={covernoteItems.join("\n")} className={fieldCls} />
                  </label>
                  <label className="text-sm sm:col-span-2">
                    <span className="mb-1 block text-xs text-muted-foreground">{tp("Catatan tambahan (opsional)")}</span>
                    <input name="note" className={fieldCls} />
                  </label>
                  <div className="sm:col-span-2">
                    <PopupSubmit>
                      {tp("Buat covernote (Word)")}
                    </PopupSubmit>
                    <span className="ml-2 text-xs text-muted-foreground">{tp("Nomor otomatis; file tersimpan di Dokumen pekerjaan ini.")}</span>
                  </div>
                </form>
                            </Popup>
              </div>
            </Card>
          )}

          {/* Akta */}
          {canViewArchive && (
            <Card>
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-bold text-foreground">{tp("Akta (")}{job.deeds.length})</h2>
                {canEditArchive && (
                  <Link href="/archive/old-deeds" className="text-xs font-medium text-primary hover:underline">
                    {tp("Input banyak akta lama")}
                  </Link>
                )}
              </div>
              {job.deeds.length === 0 ? (
                <p className="text-sm text-muted-foreground">{tp("Belum ada akta untuk pekerjaan ini.")}</p>
              ) : (
                <ul className="divide-y divide-border text-sm">
                  {job.deeds.map((deed) => (
                    <li key={deed.id} className="flex items-center justify-between gap-3 py-2">
                      <Link href={`/archive/deed/${deed.id}`} className="min-w-0 break-words text-foreground hover:underline">
                        {tp("No.")} {deed.deedNumber.split("/")[0]} — {deed.deedType}
                      </Link>
                      <span className="shrink-0 text-xs text-muted-foreground">{formatDate(deed.deedDate)}</span>
                    </li>
                  ))}
                </ul>
              )}
              {canEditArchive && (
                <div className="mt-3 border-t border-border pt-3">
                  <Popup trigger={tp("+ Catat nomor akta")} title={tp("Catat nomor akta")} className="rounded-md border border-border px-3 py-1.5 text-sm font-medium text-foreground hover:bg-muted">
                    <QuickDeedForm jobId={job.id} defaultJenis={job.serviceType?.name ?? ""} jobOpen={job.status !== "COMPLETED" && job.status !== "CANCELLED"} />
                  </Popup>
                </div>
              )}
            </Card>
          )}
        </div>

        {/* Right column */}
        <div className="space-y-6">
          {/* Pemeriksaan Notaris */}
          {!isFinal && (
            <Card>
              <h2 className="mb-2 text-base font-bold text-foreground">{tp("Pemeriksaan Notaris")}</h2>
              {job.status === "REVIEW" ? (
                isNotary ? (
                  <div className="space-y-3">
                    <p className="text-sm text-muted-foreground">{tp("Pekerjaan ini diajukan untuk Anda periksa.")}</p>
                    <form action={approveJobReview.bind(null, job.id)}>
                      <button type="submit" className="w-full rounded-md bg-status-on-track py-2 text-sm font-medium text-background hover:opacity-90">
                        {tp("Setujui — siap ditandatangani")}
                      </button>
                    </form>
                    <form action={requestJobRevision.bind(null, job.id)} className="space-y-2 border-t border-border pt-3">
                      <textarea name="note" required minLength={3} rows={3} placeholder={tp("Apa yang perlu diperbaiki?")} className={fieldCls} />
                      <button type="submit" className="w-full rounded-md border border-status-overdue/50 py-2 text-sm font-medium text-status-overdue hover:bg-status-overdue/10">
                        {tp("Minta revisi")}
                      </button>
                    </form>
                  </div>
                ) : (
                  <p className="text-sm text-muted-foreground">{tp("Sudah diajukan; menunggu keputusan Notaris.")}</p>
                )
              ) : job.status === "READY_FOR_SIGNING" ? (
                <div className="space-y-2">
                  <p className="text-sm text-muted-foreground">
                    {tp("Disetujui Notaris.")} {isNotary ? tp("Setelah ditandatangani, buka draft akta lalu klik \"Sahkan & Daftarkan\" — pekerjaan otomatis selesai.") : tp("Siapkan penandatanganan.")}
                  </p>
                  {isNotary && (
                    <form action={requestJobRevision.bind(null, job.id)} className="space-y-2">
                      <textarea name="note" required minLength={3} rows={2} placeholder={tp("Catatan revisi (bila perlu)")} className={fieldCls} />
                      <button type="submit" className="w-full rounded-md border border-border py-1.5 text-xs font-medium hover:bg-muted">
                        {tp("Kembalikan untuk revisi")}
                      </button>
                    </form>
                  )}
                </div>
              ) : isNotary ? (
                <p className="text-sm text-muted-foreground">{tp("Menunggu staf mengajukan draft untuk Anda periksa.")}</p>
              ) : canEdit ? (
                <form action={submitJobForReview.bind(null, job.id)} className="space-y-2">
                  <p className="text-sm text-muted-foreground">{tp("Draft sudah siap? Ajukan ke Notaris untuk diperiksa.")}</p>
                  <input name="note" maxLength={500} placeholder={tp("Catatan untuk Notaris (opsional)")} className={fieldCls} />
                  <button type="submit" className="w-full rounded-md bg-primary py-2 text-sm font-medium text-primary-foreground hover:opacity-90">
                    {tp("Ajukan ke Notaris")}
                  </button>
                </form>
              ) : (
                <p className="text-sm text-muted-foreground">{tp("Belum diajukan.")}</p>
              )}
            </Card>
          )}

          {/* Status change */}
          <Card>
            <h2 className="mb-3 text-base font-bold text-foreground">{tp("Ubah Status")}</h2>
            <p className="mb-2 text-xs text-muted-foreground">{tp("Status juga berubah otomatis: dokumen lengkap, diajukan, disetujui, dan akta disahkan.")}</p>
            {isFinal ? (
              <>
                <p className="text-sm text-muted-foreground">
                  {job.status === "COMPLETED" ? tp("Pekerjaan ini sudah selesai.") : tp("Pekerjaan ini dibatalkan.")}
                </p>
                {isNotary && (
                  <form action={reopenJob.bind(null, job.id)} className="mt-3">
                    <ConfirmButton message={tp("Buka lagi pekerjaan ini? Statusnya kembali berjalan dan klien melihatnya di portal.")} className="w-full rounded-md border border-border py-2 text-sm font-medium text-foreground hover:bg-muted">
                      {tp("Buka lagi pekerjaan")}
                    </ConfirmButton>
                  </form>
                )}
              </>
            ) : canEdit && nextStatuses.length > 0 ? (
              <JobStatusForm action={changeJobStatusForm.bind(null, job.id)} options={nextStatuses.map((x) => ({ value: x, label: tp(formatStatusLabel(x)) }))} />
            ) : canEdit ? (
              <p className="text-sm text-muted-foreground">{tp("Tidak ada perubahan status manual yang tersedia.")}</p>
            ) : (
              <p className="text-sm text-muted-foreground">{tp("Anda tidak punya akses mengubah status pekerjaan ini.")}</p>
            )}
          </Card>

          {/* Payment */}
          {canViewFinance && (
            <Card>
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-bold text-foreground">{tp("Pembayaran")}</h2>
                {canEditFinance && job.payments.length === 0 && (
                  <Link href={`/payments/new?jobId=${job.id}`} scroll={false} className="text-xs font-medium text-primary hover:underline">
                    {tp("+ Buat tagihan")}
                  </Link>
                )}
              </div>
              {job.payments.length === 0 ? (
                <p className="text-sm text-muted-foreground">{tp("Belum ada data pembayaran untuk pekerjaan ini.")}</p>
              ) : (
                job.payments.map((p) => (
                  <dl key={p.id} className="space-y-1.5 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <span className="text-xs text-muted-foreground">{p.invoiceNumber ?? tp("Tagihan")}</span>
                      <Link href={`/payments/${p.id}`} className="text-xs font-medium text-primary hover:underline">
                        {canEditFinance ? tp("Catat bayar / kuitansi") : tp("Detail")}
                      </Link>
                    </div>
                    <Row label={tp("Total")} value={formatCurrency(p.totalAmount)} />
                    <Row label={tp("DP")} value={formatCurrency(p.downPayment)} />
                    <Row label={tp("Dibayar")} value={formatCurrency(p.paidAmount)} />
                    <Row label={tp("Sisa")} value={formatCurrency(p.remainingAmount)} />
                    <Row label={tp("Status")} value={tp(formatStatusLabel(p.status))} />
                  </dl>
                ))
              )}
            </Card>
          )}

          {/* Riwayat */}
          <Card>
            <h2 className="mb-2 text-base font-bold text-foreground">{tp("Riwayat")}</h2>
            {timeline.length === 0 ? (
              <p className="text-sm text-muted-foreground">{tp("Belum ada riwayat.")}</p>
            ) : (
              <ol className="space-y-2 text-sm">
                {timeline.map((t) => (
                  <li key={t.id} className="border-l-2 border-border pl-3">
                    <p className="text-foreground">{tp(...timelineLabel(t.action, t.newValue))}</p>
                    <p className="text-xs text-muted-foreground">
                      {fmtDeedTime(t.timestamp)} · {t.user?.name ?? tp("Sistem")}
                    </p>
                  </li>
                ))}
              </ol>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}

const STAGE_LABELS: Record<string, string> = {
  CEK_SERTIFIKAT: "Cek sertipikat",
  VALIDASI_PPH: "Validasi PPh",
  VALIDASI_BPHTB: "Validasi BPHTB",
  TANDA_TANGAN: "Penandatanganan akta",
  KE_BPN: "Penyampaian ke Kantor Pertanahan",
  SERTIFIKAT_SELESAI: "Sertipikat selesai",
  SERTIFIKAT_HT_TERBIT: "Sertipikat Hak Tanggungan terbit",
  APHT_DIBUAT: "Ditindaklanjuti dengan APHT"
};
const stageLabel = (step: unknown) => (typeof step === "string" ? STAGE_LABELS[step] ?? step : "");

/** Kalimat riwayat yang mudah dibaca dari entri audit log: [frasa, isian]. */
function timelineLabel(action: string, value: unknown): [string, string[]] {
  const v = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const str = (k: string) => (typeof v[k] === "string" ? (v[k] as string) : "");
  const status = str("status") ? formatStatusLabel(str("status")) : "";
  switch (action) {
    case "job_status_changed":
      return v.reopened ? ["Pekerjaan dibuka lagi", []] : ["Status diubah menjadi {0}", [status]];
    case "job_status_auto":
      return str("reason") ? ["Status otomatis: {0} ({1})", [status, str("reason")]] : ["Status otomatis: {0}", [status]];
    case "job_party_added":
      return ["Pihak ditambahkan: {0}", [str("name")]];
    case "job_party_removed":
      return ["Pihak dikeluarkan: {0}", [str("name")]];
    case "job_bulk_cleanup":
      return ["Diubah lewat Rapikan Data", []];
    case "covernote_issued":
      return str("bank") ? ["Covernote {0} dibuat untuk {1}", [str("number"), str("bank")]] : ["Covernote {0} dibuat", [str("number")]];
    case "covernote_saved":
      return ["File covernote {0} disimpan di Dokumen", [str("number")]];
    case "ppat_stage_done":
      return str("reference") ? ["Tahap PPAT selesai: {0} ({1})", [stageLabel(v.step), str("reference")]] : ["Tahap PPAT selesai: {0}", [stageLabel(v.step)]];
    case "ppat_stage_undone":
      return ["Tahap PPAT dibatalkan: {0}", [stageLabel(v.step)]];
    case "ppat_deed_registered":
      return ["Akta PPAT {0} didaftarkan", [str("deedNumber")]];
    case "deed_draft_finalized":
      return str("deedNumber") ? ["Akta disahkan · No. {0}", [str("deedNumber")]] : ["Akta disahkan", []];
    case "appointment_created":
      return ["Jadwal {0} dibuat", [str("date") ? formatDate(str("date")) : ""]];
    case "original_document_received":
      return ["Dokumen asli diterima: {0}", [str("description")]];
    case "original_document_returned":
      return ["Dokumen asli dikembalikan: {0}", [str("description")]];
    default:
      return [TIMELINE_TEXT[action] ?? action.replace(/_/g, " "), []];
  }
}

const TIMELINE_TEXT: Record<string, string> = {
  job_created: "Pekerjaan dibuat",
  job_updated: "Data pekerjaan diubah",
  job_company_linked: "Dihubungkan dengan Data Perseroan",
  job_party_updated: "Data pihak diubah",
  pmpj_saved: "PMPJ disimpan",
  appointment_cancelled: "Jadwal dibatalkan",
  deed_draft_created: "Draft akta dibuat",
  deed_draft_updated: "Draft akta diubah",
  deed_draft_deleted: "Draft akta dihapus",
  deed_draft_shared: "Draft akta dibagikan ke klien untuk diperiksa",
  deed_draft_synced_from_client: "Draft akta diperbarui dari data klien",
  deed_draft_client_approved: "Klien menyetujui draft akta",
  deed_draft_client_changes: "Klien minta koreksi draft akta",
  deed_created: "Akta dicatat di Lemari Arsip",
  deed_updated: "Data akta diubah",
  deed_status_changed: "Status akta diubah",
  deed_archived: "Akta diarsipkan",
  deed_restored: "Akta dipulihkan dari arsip",
  deed_correction_recorded: "Berita acara pembetulan dicatat",
  deed_correction_delivered: "Berita acara pembetulan disampaikan",
  ppat_deed_updated: "Data akta PPAT diubah",
  ppat_submitted_bpn: "Akta PPAT disampaikan ke Kantor Pertanahan"
};

const fieldCls =
  "w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30";

function Info({ label, value }: { label: string; value?: string | null }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-sm text-foreground">{value?.trim() ? value : "-"}</dd>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="font-medium text-foreground">{value}</dd>
    </div>
  );
}
