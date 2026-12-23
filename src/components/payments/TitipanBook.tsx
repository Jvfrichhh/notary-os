"use client";

import { useEffect, useTransition } from "react";
import { useFormState, useFormStatus } from "react-dom";
import { addTitipan, voidTitipan, type TitipanState } from "@/app/(dashboard)/payments/titipan-actions";
import { TITIPAN_KINDS } from "@/lib/titipan";
import { Popup } from "@/components/popup/Popup";
import { usePopup } from "@/components/popup/DialogShell";
import { toast } from "@/components/popup/toast";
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

/** Isian satu catatan titipan; menutup pop up setelah tersimpan. */
function TitipanForm({ paymentId }: { paymentId: string }) {
  const tp = usePhrase();
  const popup = usePopup();
  const [state, action] = useFormState(addTitipan.bind(null, paymentId), {} as TitipanState);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta" }).format(new Date());
  const field = "h-10 w-full rounded-md border border-input bg-background px-3 text-sm";
  const lbl = "mb-1 block text-xs text-muted-foreground";
  useEffect(() => {
    if (!state.ok) return;
    toast(tp(state.ok));
    popup?.close();
  }, [state, popup, tp]);
  return (
    <form action={action} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
      <label>
        <span className={lbl}>{tp("Arah")}</span>
        <select name="direction" className={field} defaultValue="IN">
          <option value="IN">{tp("Diterima dari klien")}</option>
          <option value="OUT">{tp("Disetor / dikembalikan")}</option>
        </select>
      </label>
      <label>
        <span className={lbl}>{tp("Jenis")}</span>
        <select name="kind" className={field} defaultValue="BPHTB">
          {TITIPAN_KINDS.map((k) => (
            <option key={k}>{k}</option>
          ))}
        </select>
      </label>
      <label>
        <span className={lbl}>{tp("Jumlah (Rp)")}</span>
        <input name="amount" inputMode="numeric" required className={field} />
      </label>
      <label>
        <span className={lbl}>{tp("Tanggal")}</span>
        <input type="date" name="date" required defaultValue={today} className={field} />
      </label>
      <label>
        <span className={lbl}>{tp("NTPN / kode billing / no. bukti")}</span>
        <input name="reference" className={field} />
      </label>
      <label>
        <span className={lbl}>{tp("Catatan")}</span>
        <input name="notes" className={field} />
      </label>
      {state.error && <p role="alert" className="text-sm text-status-overdue sm:col-span-2">{state.error}</p>}
      <div className="sm:col-span-2">
        <Submit />
      </div>
    </form>
  );
}

/** Batalkan satu catatan (dengan alasan); penolakan ditampilkan sebagai pesan. */
function VoidButton({ id }: { id: string }) {
  const tp = usePhrase();
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      disabled={pending}
      onClick={() => {
        const why = window.prompt(tp("Alasan membatalkan catatan ini?"), tp("Salah catat"));
        if (!why) return;
        const fd = new FormData();
        fd.set("reason", why);
        start(async () => {
          const r = await voidTitipan(id, {}, fd);
          if (r.error) window.alert(tp(r.error));
          else if (r.ok) toast(tp(r.ok));
        });
      }}
      className="text-xs font-medium text-muted-foreground hover:text-status-overdue disabled:opacity-60"
    >
      {tp("Batalkan")}
    </button>
  );
}

/** Buku Titipan satu tagihan: uang titipan diterima & disetor, dengan saldo yang masih dipegang kantor. */
export function TitipanBook({ paymentId, rows, expected, canEdit }: { paymentId: string; rows: TitipanRow[]; expected: number; canEdit: boolean }) {
  const tp = usePhrase();
  const live = rows.filter((r) => !r.voidedAt);
  const masuk = live.filter((r) => r.direction === "IN").reduce((n, r) => n + r.amount, 0);
  const keluar = live.filter((r) => r.direction === "OUT").reduce((n, r) => n + r.amount, 0);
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
        <Popup trigger={tp("+ Catat titipan")} title={tp("Catat titipan")} className="rounded-md border border-border px-3 py-1.5 text-sm font-medium text-foreground hover:bg-muted">
          <TitipanForm paymentId={paymentId} />
        </Popup>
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
                <VoidButton id={r.id} />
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
