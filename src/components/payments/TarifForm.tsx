"use client";

import { useFormState, useFormStatus } from "react-dom";
import { saveTarif, type TitipanState } from "@/app/(dashboard)/payments/titipan-actions";
import { usePhrase } from "@/components/i18n/LocaleProvider";

function Save() {
  const tp = usePhrase();
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className="rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-60">
      {pending ? tp("Menyimpan...") : tp("Simpan tarif")}
    </button>
  );
}

export function TarifForm({ rows, canEdit }: { rows: { id: string; name: string; category: string | null; fee: number | null; agency: number | null; days: number | null; jobs: number }[]; canEdit: boolean }) {
  const tp = usePhrase();
  const [state, action] = useFormState(saveTarif, {} as TitipanState);
  const fmt = (n: number | null) => (n ? n.toLocaleString("id-ID") : "");
  const field = "h-9 w-36 rounded-md border border-input bg-background px-3 text-right text-sm";
  return (
    <form action={action} className="space-y-3">
      <div className="surface overflow-x-auto rounded-xl border border-border">
        <table className="w-full min-w-[720px] text-sm">
          <thead>
            <tr className="border-b border-border text-left text-xs uppercase tracking-wide text-muted-foreground">
              <th className="px-4 py-2">{tp("Jenis layanan")}</th>
              <th className="px-4 py-2 text-right">{tp("Honorarium (Rp)")}</th>
              <th className="px-4 py-2 text-right">{tp("Biaya instansi / PNBP (Rp)")}</th>
              <th className="px-4 py-2 text-right">{tp("Tenggat (hari)")}</th>
              <th className="px-4 py-2 text-right">{tp("Pekerjaan")}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-b border-border last:border-0">
                <td className="px-4 py-2">
                  <input type="hidden" name="id" value={r.id} />
                  <span className="font-medium text-foreground">{r.name}</span>
                  {r.category && <span className="block text-xs text-muted-foreground">{r.category}</span>}
                </td>
                <td className="px-4 py-2 text-right">
                  <input name={`fee_${r.id}`} defaultValue={fmt(r.fee)} inputMode="numeric" disabled={!canEdit} className={field} />
                </td>
                <td className="px-4 py-2 text-right">
                  <input name={`agency_${r.id}`} defaultValue={fmt(r.agency)} inputMode="numeric" disabled={!canEdit} className={field} />
                </td>
                <td className="px-4 py-2 text-right">
                  <input name={`days_${r.id}`} defaultValue={r.days ?? ""} placeholder="14" inputMode="numeric" disabled={!canEdit} className="h-9 w-20 rounded-md border border-input bg-background px-3 text-right text-sm" />
                </td>
                <td className="px-4 py-2 text-right text-muted-foreground">{r.jobs}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {canEdit && (
        <div className="flex items-center gap-3">
          <Save />
          {state.error && <span className="text-sm text-status-overdue">{state.error}</span>}
          {state.ok && <span className="text-sm text-status-on-track">{state.ok}</span>}
        </div>
      )}
    </form>
  );
}
