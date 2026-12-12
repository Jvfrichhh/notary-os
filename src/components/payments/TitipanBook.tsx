"use client";

import { useFormState, useFormStatus } from "react-dom";
import { addTitipan, voidTitipan, type TitipanState } from "@/app/(dashboard)/payments/titipan-actions";
import { TITIPAN_KINDS } from "@/lib/titipan";
import { usePhrase } from "@/components/i18n/LocaleProvider";

export interface TitipanRow {
  id: string;
  direction: string;
  kind: string;
  amount: number;
  date: string;
  reference: string | null;
  notes: string | null;
  voidedAt: string | null;
  voidReason: string | null;
}

const rp = (n: number) => `Rp ${Math.round(n).toLocaleString("id-ID")}`;
const tgl = (iso: string) => new Date(iso).toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Jakarta" });

function Submit() {
  const tp = usePhrase();
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className="h-10 rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-60">
      {pending ? tp("Menyimpan...") : tp("Catat")}
    </button>
  );
}

/** Buku Titipan satu tagihan: uang titipan diterima & disetor, dengan saldo yang masih dipegang kantor. */
export function TitipanBook({ paymentId, rows, expected, canEdit }: { paymentId: string; rows: TitipanRow[]; expected: number; canEdit: boolean }) {
  const tp = usePhrase();
  const [state, action] = useFormState(addTitipan.bind(null, paymentId), {} as TitipanState);
  const live = rows.filter((r) => !r.voidedAt);
  const masuk = live.filter((r) => r.direction === "IN").reduce((n, r) => n + r.amount, 0);
  const keluar = live.filter((r) => r.direction === "OUT").reduce((n, r) => n + r.amount, 0);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta" }).format(new Date());
  const field = "h-10 rounded-md border border-input bg-background px-3 text-sm";
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
        <div>
          <p className="text-xs text-muted-foreground">{tp("Titipan di tagihan")}</p>
          <p className="font-semibold text-foreground">{rp(expected)}</p>
        </div>
        <div>
          <p className="text-xs text-muted-foreground">{tp("Diterima")}</p>
          <p className="font-semibold text-foreground">{rp(masuk)}</p>
        </div>
        <div>
          <p className="text-xs text-muted-foreground">{tp("Disetor / dikembalikan")}</p>
          <p className="font-semibold text-foreground">{rp(keluar)}</p>
        </div>
        <div>
          <p className="text-xs text-muted-foreground">{tp("Saldo dipegang kantor")}</p>
          <p className={`font-bold ${masuk - keluar > 0 ? "text-warn-strong" : "text-foreground"}`}>{rp(masuk - keluar)}</p>
        </div>
      </div>
      {canEdit && (
        <form action={action} className="flex flex-wrap items-end gap-2 rounded-lg border border-border p-3">
          <select name="direction" className={field} defaultValue="IN">
            <option value="IN">{tp("Diterima dari klien")}</option>
            <option value="OUT">{tp("Disetor / dikembalikan")}</option>
          </select>
          <select name="kind" className={field} defaultValue="BPHTB">
            {TITIPAN_KINDS.map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
          <input name="amount" inputMode="numeric" placeholder={tp("Jumlah (Rp)")} className={`${field} w-36`} />
          <input type="date" name="date" defaultValue={today} className={field} />
          <input name="reference" placeholder={tp("NTPN / kode billing / no. bukti")} className={`${field} w-52`} />
          <input name="notes" placeholder={tp("Catatan")} className={`${field} w-40`} />
          <Submit />
          {state.error && <p className="w-full text-sm text-status-overdue">{state.error}</p>}
          {state.ok && <p className="w-full text-sm text-status-on-track">{state.ok}</p>}
        </form>
      )}
      {rows.length > 0 ? (
        <ul className="divide-y divide-border text-sm">
          {rows.map((r) => (
            <li key={r.id} className={`flex flex-wrap items-center justify-between gap-2 py-2 ${r.voidedAt ? "opacity-50" : ""}`}>
              <div>
                <span className={`font-semibold ${r.direction === "IN" ? "text-status-on-track" : "text-foreground"}`}>
                  {r.direction === "IN" ? "+" : "−"} {rp(r.amount)}
                </span>{" "}
                <span className="text-foreground">{r.kind}</span>
                <span className="text-muted-foreground"> · {tgl(r.date)}{r.reference ? ` · ${r.reference}` : ""}{r.notes ? ` · ${r.notes}` : ""}</span>
                {r.voidedAt && <span className="text-xs text-status-overdue"> · {tp("dibatalkan")}: {r.voidReason}</span>}
              </div>
              {canEdit && !r.voidedAt && (
                <form
                  action={voidTitipan.bind(null, r.id)}
                  onSubmit={(e) => {
                    const why = window.prompt(tp("Alasan membatalkan catatan ini?"), tp("Salah catat"));
                    if (!why) return e.preventDefault();
                    (e.currentTarget.elements.namedItem("reason") as HTMLInputElement).value = why;
                  }}
                >
                  <input type="hidden" name="reason" />
                  <button type="submit" className="text-xs font-medium text-muted-foreground hover:text-status-overdue">
                    {tp("Batalkan")}
                  </button>
                </form>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">{tp("Belum ada catatan titipan.")}</p>
      )}
    </div>
  );
}
