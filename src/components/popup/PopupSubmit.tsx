"use client";

import { useEffect, useRef } from "react";
import { useFormStatus } from "react-dom";
import { Loader2 } from "lucide-react";
import { usePopup } from "@/components/popup/DialogShell";
import { useManagedForm } from "@/components/popup/PopupForm";
import { toast } from "@/components/popup/toast";
import { usePhrase } from "@/components/i18n/LocaleProvider";

/**
 * Tombol simpan untuk form di dalam <Popup> yang memakai server action langsung: menampilkan
 * "Menyimpan...", lalu menutup pop up dan memberi tahu setelah selesai. Bila server mengembalikan
 * ?err=, halaman di belakang menampilkan pesannya (tanpa "Tersimpan").
 */
export function PopupSubmit({ children, className = "rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:opacity-90" }: { children: React.ReactNode; className?: string }) {
  const { pending } = useFormStatus();
  const popup = usePopup();
  const managed = useManagedForm();
  const tp = usePhrase();
  const was = useRef(false);
  useEffect(() => {
    if (was.current && !pending && popup && !managed) {
      popup.close();
      if (!/[?&]err=/.test(window.location.search)) toast(tp("Tersimpan."));
    }
    was.current = pending;
  }, [pending, popup, managed, tp]);
  return (
    <button type="submit" disabled={pending} className={`inline-flex items-center justify-center gap-2 disabled:opacity-70 ${className}`}>
      {pending && <Loader2 className="h-4 w-4 animate-spin" />}
      {pending ? tp("Menyimpan...") : children}
    </button>
  );
}
