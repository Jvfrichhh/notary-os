"use client";

import { useState } from "react";
import { useFormState, useFormStatus } from "react-dom";
import { suggestDeedNumber } from "@/app/(dashboard)/jobs/[id]/deeds/actions";
import Link from "next/link";
import type { ArchiveFormState } from "@/app/(dashboard)/archive/actions";
import { usePhrase } from "@/components/i18n/LocaleProvider";

const fieldClass =
  "w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30";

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
interface UserOption {
  id: string;
  name: string;
}

interface DeedFormProps {
  action: (prevState: ArchiveFormState, formData: FormData) => Promise<ArchiveFormState>;
  clients: ClientOption[];
  jobs: JobOption[];
  notaries: UserOption[];
  lockedClient?: { id: string; label: string };
  lockedJob?: { id: string; label: string };
  cancelHref: string;
}

const initialState: ArchiveFormState = {};

function SubmitButton() {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:opacity-90 disabled:opacity-60"
    >
      {pending ? "Menyimpan..." : "Simpan Akta"}
    </button>
  );
}

export function DeedForm({ action, clients, jobs, notaries, lockedClient, lockedJob, cancelHref }: DeedFormProps) {
  const tp = usePhrase();
  const [state, formAction] = useFormState(action, initialState);
  const errors = state.errors ?? {};
  // Nomor akta berulang tiap bulan: saat tanggal dipilih, sarankan nomor berikutnya bulan itu.
  const [nomor, setNomor] = useState("");
  const changeDate = async (v: string) => {
    if (!v) return;
    const next = await suggestDeedNumber(v).catch(() => "");
    if (next) setNomor(next);
  };

  return (
    <form action={formAction} className="space-y-4">
      {state.formError && (
        <p className="rounded-md bg-status-overdue/10 px-3 py-2 text-sm text-status-overdue">{state.formError}</p>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div>
          <label className="mb-1 block text-sm font-medium text-foreground">
            {tp("Nomor Akta")} <span className="text-status-overdue">*</span>
          </label>
          <input name="deedNumber" required inputMode="numeric" value={nomor} onChange={(e) => setNomor(e.target.value)} className={fieldClass} placeholder={tp("cth. 15")} />
          <p className="mt-1 text-xs text-muted-foreground">{tp("Nomor akta bulan ini saja (mulai 1 lagi tiap bulan); terisi otomatis setelah tanggal dipilih.")}</p>
          {errors.deedNumber?.length ? <p className="mt-1 text-xs text-status-overdue">{errors.deedNumber[0]}</p> : null}
        </div>
        <div>
          <label className="mb-1 block text-sm font-medium text-foreground">
            {tp("Tanggal Akta")} <span className="text-status-overdue">*</span>
          </label>
          <input type="date" name="deedDate" required className={fieldClass} onChange={(e) => void changeDate(e.target.value)} />
          {errors.deedDate?.length ? <p className="mt-1 text-xs text-status-overdue">{errors.deedDate[0]}</p> : null}
        </div>
      </div>

      <div>
        <label className="mb-1 block text-sm font-medium text-foreground">
          {tp("Jenis Akta")} <span className="text-status-overdue">*</span>
        </label>
        <input name="deedType" required className={fieldClass} placeholder={tp("cth. Akta Jual Beli")} />
        {errors.deedType?.length ? <p className="mt-1 text-xs text-status-overdue">{errors.deedType[0]}</p> : null}
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div>
          <label className="mb-1 block text-sm font-medium text-foreground">
            {tp("Klien")} <span className="text-status-overdue">*</span>
          </label>
          {lockedClient ? (
            <>
              <p className="rounded-md border border-border bg-muted px-3 py-2 text-sm text-muted-foreground">{lockedClient.label}</p>
              <input type="hidden" name="clientId" value={lockedClient.id} />
            </>
          ) : (
            <select name="clientId" required defaultValue="" className={fieldClass}>
              <option value="" disabled>
                {tp("— Pilih klien —")}
              </option>
              {clients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.clientNumber} — {c.fullName}
                </option>
              ))}
            </select>
          )}
          {errors.clientId?.length ? <p className="mt-1 text-xs text-status-overdue">{errors.clientId[0]}</p> : null}
        </div>

        <div>
          <label className="mb-1 block text-sm font-medium text-foreground">{tp("Pekerjaan Terkait")}</label>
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
        <label className="mb-1 block text-sm font-medium text-foreground">{tp("Notaris")}</label>
        <select name="notaryId" defaultValue="" className={fieldClass}>
          <option value="">{tp("— Belum ditentukan —")}</option>
          {notaries.map((n) => (
            <option key={n.id} value={n.id}>
              {n.name}
            </option>
          ))}
        </select>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <SubmitButton />
        <Link href={cancelHref} data-modal-close className="text-sm text-muted-foreground hover:text-foreground">
          {tp("Batal")}
        </Link>
      </div>
    </form>
  );
}
