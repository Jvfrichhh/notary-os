"use client";

import { useFormStatus } from "react-dom";
import { usePhrase } from "@/components/i18n/LocaleProvider";

function Save({ label }: { label: string }) {
  const { pending } = useFormStatus();
  const tp = usePhrase();
  return (
    <button type="submit" disabled={pending} className="w-full rounded-md bg-primary py-2 text-sm font-medium text-primary-foreground hover:opacity-90 disabled:opacity-60">
      {pending ? tp("Menyimpan...") : label}
    </button>
  );
}

/** Ganti status pekerjaan; menyelesaikan atau membatalkan ditanyakan dulu karena menutup pekerjaan. */
export function JobStatusForm({ action, options }: { action: (fd: FormData) => Promise<void>; options: { value: string; label: string }[] }) {
  const tp = usePhrase();
  return (
    <form
      action={action}
      className="space-y-2"
      onSubmit={(e) => {
        const v = new FormData(e.currentTarget).get("status");
        const q =
          v === "CANCELLED"
            ? tp("Batalkan pekerjaan ini? Klien melihat statusnya di portal.")
            : v === "COMPLETED"
              ? tp("Tandai pekerjaan ini selesai? Klien melihat statusnya di portal.")
              : null;
        if (q && !window.confirm(q)) e.preventDefault();
      }}
    >
      <select
        name="status"
        defaultValue=""
        required
        aria-label={tp("Ubah Status")}
        className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30"
      >
        <option value="" disabled>
          {tp("— Pilih status baru —")}
        </option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <Save label={tp("Simpan Status")} />
    </form>
  );
}
