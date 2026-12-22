"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { X } from "lucide-react";
import { usePhrase } from "@/components/i18n/LocaleProvider";

interface PopupApi {
  /** Tutup tanpa bertanya (dipakai setelah data tersimpan). */
  close: () => void;
}
const PopupCtx = createContext<PopupApi | null>(null);
/** null bila komponen tidak sedang berada di dalam pop up (mis. halaman penuh). */
export const usePopup = () => useContext(PopupCtx);

const CLOSE_MS = 170;

/**
 * Kerangka pop up untuk semua form tambah data. Memakai <dialog> bawaan browser: fokus tetap di
 * dalam, halaman di belakang tidak bisa diklik, Esc menutup. Klik di luar / Esc / tombol X / tautan
 * "Batal" (data-modal-close) menutup; bila ada isian yang belum disimpan, ditanya dulu.
 * Tampil selama komponen ini terpasang; `onClosed` dipanggil setelah animasi tutup selesai.
 */
export function DialogShell({
  label,
  title,
  description,
  wide = false,
  onClosed,
  onSubmitted,
  children
}: {
  label: string;
  title?: string;
  description?: string;
  wide?: boolean;
  onClosed: () => void;
  onSubmitted?: () => void;
  children: React.ReactNode;
}) {
  const tp = usePhrase();
  const ref = useRef<HTMLDialogElement>(null);
  const dirty = useRef(false);
  const pressedBackdrop = useRef(false);
  const closingRef = useRef(false);
  const [closing, setClosing] = useState(false);
  const [asking, setAsking] = useState(false);

  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
    return () => {
      if (d?.open) d.close();
    };
  }, []);

  const close = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    setAsking(false);
    setClosing(true);
    setTimeout(onClosed, CLOSE_MS);
  }, [onClosed]);
  const request = useCallback(() => {
    if (dirty.current) setAsking(true);
    else close();
  }, [close]);

  const api = useMemo(() => ({ close }), [close]);

  return (
    <dialog
      ref={ref}
      aria-label={label}
      className={`popup ${closing ? "is-closing" : ""}`}
      onCancel={(e) => {
        // Esc dari pemilih file/tanggal di dalam form juga menggelembung ke sini: abaikan.
        if (e.target !== ref.current) return;
        e.preventDefault();
        request();
      }}
      onClose={(e) => {
        // Chrome memaksa tutup bila Esc ditekan dua kali: tetap jaga isian yang belum disimpan.
        if (e.target !== ref.current || closingRef.current) return;
        if (dirty.current) {
          ref.current?.showModal();
          setAsking(true);
        } else close();
      }}
      onMouseDown={(e) => {
        pressedBackdrop.current = e.target === ref.current;
      }}
      onClick={(e) => {
        if (e.target === ref.current && pressedBackdrop.current) request();
      }}
    >
      <div
        className={`popup-panel surface surface-opaque border border-border bg-background shadow-xl ${wide ? "is-wide" : ""}`}
        onInput={() => {
          dirty.current = true;
        }}
        onSubmit={() => onSubmitted?.()}
        onClickCapture={(e) => {
          const a = (e.target as HTMLElement).closest?.("a[data-modal-close]");
          if (!a) return;
          e.preventDefault();
          request();
        }}
      >
        <button type="button" onClick={request} aria-label={tp("Tutup")} className="popup-x rounded-full p-2 text-muted-foreground hover:bg-muted hover:text-foreground">
          <X className="h-5 w-5" />
        </button>
        <div className="popup-body">
          {title && (
            <div className="mb-4 pr-10">
              <h2 className="text-xl font-extrabold tracking-tight text-foreground">{title}</h2>
              {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
            </div>
          )}
          <PopupCtx.Provider value={api}>{children}</PopupCtx.Provider>
        </div>
        {asking && (
          <div role="alertdialog" aria-label={tp("Isian belum disimpan. Tutup saja?")} className="popup-ask border-t border-border bg-warn-soft">
            <p className="text-sm font-semibold text-foreground">{tp("Isian belum disimpan. Tutup saja?")}</p>
            <div className="flex gap-2">
              <button type="button" onClick={close} className="rounded-md px-3 py-2 text-sm font-medium text-status-overdue hover:bg-status-overdue/10">
                {tp("Buang isian")}
              </button>
              <button type="button" autoFocus onClick={() => setAsking(false)} className="rounded-md bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground hover:opacity-90">
                {tp("Lanjut isi")}
              </button>
            </div>
          </div>
        )}
      </div>
    </dialog>
  );
}
