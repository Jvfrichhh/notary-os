"use client";

import { createContext, useActionState, useContext, useEffect, useRef } from "react";
import { usePopup } from "@/components/popup/DialogShell";
import { toast } from "@/components/popup/toast";
import { usePhrase } from "@/components/i18n/LocaleProvider";

/** Hasil server action untuk <PopupForm>. */
export interface PopupFormState {
  ok?: string;
  error?: string;
}

const ManagedCtx = createContext(false);
/** true bila form di sekelilingnya (<PopupForm>) yang menentukan kapan pop up ditutup. */
export const useManagedForm = () => useContext(ManagedCtx);

/**
 * Form dengan server action yang mengembalikan { ok } atau { error }: bila ditolak, pesannya tampil
 * di dalam form dan semua isian tetap ada (lihat KeepInputs); bila berhasil, pop up ditutup dengan pesan singkat.
 * Bisa juga dipakai di halaman penuh.
 */
export function PopupForm({ action, className, children }: { action: (prev: PopupFormState, formData: FormData) => Promise<PopupFormState>; className?: string; children: React.ReactNode }) {
  const [state, dispatch] = useActionState(action, {});
  const popup = usePopup();
  const tp = usePhrase();
  const alert = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (state.error) alert.current?.scrollIntoView({ block: "nearest" });
    if (!state.ok) return;
    toast(tp(state.ok));
    popup?.close();
  }, [state, popup, tp]);
  return (
    <ManagedCtx.Provider value={true}>
      <form action={dispatch} className={className}>
        {state.error && (
          <p ref={alert} role="alert" className="col-span-full rounded-md bg-status-overdue/10 px-3 py-2 text-sm text-status-overdue">
            {tp(state.error)}
          </p>
        )}
        {children}
      </form>
    </ManagedCtx.Provider>
  );
}
