"use client";

import { useFormState } from "react-dom";
import Link from "next/link";
import { cn } from "@/lib/utils";
import { ACCEPT_ATTRIBUTE, ALLOWED_EXTENSIONS_LABEL } from "@/lib/uploadValidation";
import { requestOfficeUploadTicket, type DocumentFormState } from "@/app/(dashboard)/documents/actions";
import { useDirectUpload } from "@/components/upload/useDirectUpload";
import { usePhrase } from "@/components/i18n/LocaleProvider";

const CATEGORIES = [
  { value: "CLIENT_DOCUMENT", label: "Dokumen Klien" },
  { value: "WORKING_DOCUMENT", label: "Dokumen Kerja" },
  { value: "FINAL_DOCUMENT", label: "Dokumen Final" },
  { value: "SUPPORTING_DOCUMENT", label: "Dokumen Pendukung" }
];

interface ClientOption {
  id: string;
  fullName: string;
  clientNumber: string;
}

interface JobOption {
  id: string;
  jobNumber: string;
  description: string | null;
}

interface DocumentFormProps {
  action: (prevState: DocumentFormState, formData: FormData) => Promise<DocumentFormState>;
  clients: ClientOption[];
  jobs: JobOption[];
  lockedClient?: { id: string; label: string };
  lockedJob?: { id: string; label: string };
  cancelHref: string;
}

const initialState: DocumentFormState = {};

const fieldClass =
  "w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30";

function SubmitButton({ busy, uploading }: { busy: boolean; uploading: boolean }) {
  return (
    <button
      type="submit"
      disabled={busy}
      className="min-h-[40px] rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:opacity-90 disabled:opacity-60"
    >
      {uploading ? "Mengunggah..." : busy ? "Menyimpan..." : "Upload Dokumen"}
    </button>
  );
}

export function DocumentForm({ action, clients, jobs, lockedClient, lockedJob, cancelHref }: DocumentFormProps) {
  const tp = usePhrase();
  const [state, formAction] = useFormState(action, initialState);
  const errors = state.errors ?? {};
  const { onSubmit, busy, uploading, uploadError } = useDirectUpload((form, meta) => {
    const fd = new FormData(form);
    return requestOfficeUploadTicket(
      { kind: "new", clientId: String(fd.get("clientId") ?? ""), jobId: String(fd.get("jobId") ?? "") },
      meta
    );
  }, formAction);
  const formError = uploadError ?? state.formError;

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      {formError && <p className="rounded-md bg-status-overdue/10 px-3 py-2 text-sm text-status-overdue">{formError}</p>}

      <div>
        <label htmlFor="file" className="mb-1 block text-sm font-medium text-foreground">
          {tp("File")} <span className="text-status-overdue">*</span>
        </label>
        <input id="file" name="file" type="file" required accept={ACCEPT_ATTRIBUTE} className={fieldClass} />
        <p className="mt-1 text-xs text-muted-foreground">{tp("Format yang didukung:")} {ALLOWED_EXTENSIONS_LABEL}{tp(". Maksimal 20 MB.")}</p>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div>
          <label className="mb-1 block text-sm font-medium text-foreground">{tp("Klien")}</label>
          {lockedClient ? (
            <>
              <p className="break-words rounded-md border border-border bg-muted px-3 py-2 text-sm text-muted-foreground">
                {lockedClient.label}
              </p>
              <input type="hidden" name="clientId" value={lockedClient.id} />
            </>
          ) : (
            <select name="clientId" defaultValue="" className={fieldClass}>
              <option value="">{tp("— Tidak terkait klien —")}</option>
              {clients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.clientNumber} — {c.fullName}
                </option>
              ))}
            </select>
          )}
        </div>

        <div>
          <label className="mb-1 block text-sm font-medium text-foreground">{tp("Pekerjaan")}</label>
          {lockedJob ? (
            <>
              <p className="rounded-md border border-border bg-muted px-3 py-2 text-sm text-muted-foreground">{lockedJob.label}</p>
              <input type="hidden" name="jobId" value={lockedJob.id} />
            </>
          ) : (
            <select name="jobId" defaultValue="" className={fieldClass}>
              <option value="">{tp("— Tidak terkait pekerjaan —")}</option>
              {jobs.map((j) => (
                <option key={j.id} value={j.id}>
                  {j.jobNumber} {j.description ? `— ${j.description}` : ""}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>

      <div>
        <label htmlFor="category" className="mb-1 block text-sm font-medium text-foreground">
          {tp("Kategori")} <span className="text-status-overdue">*</span>
        </label>
        <select id="category" name="category" required defaultValue="" className={cn(fieldClass, errors.category?.length && "border-status-overdue")}>
          <option value="" disabled>
            {tp("— Pilih kategori —")}
          </option>
          {CATEGORIES.map((c) => (
            <option key={c.value} value={c.value}>
              {c.label}
            </option>
          ))}
        </select>
        {errors.category?.length ? <p className="mt-1 text-xs text-status-overdue">{errors.category[0]}</p> : null}
      </div>

      <div>
        <label htmlFor="description" className="mb-1 block text-sm font-medium text-foreground">
          {tp("Deskripsi")}
        </label>
        <textarea id="description" name="description" rows={3} className={fieldClass} />
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <SubmitButton busy={busy} uploading={uploading} />
        <Link href={cancelHref} data-modal-close className="text-sm text-muted-foreground hover:text-foreground">
          {tp("Batal")}
        </Link>
      </div>
    </form>
  );
}
