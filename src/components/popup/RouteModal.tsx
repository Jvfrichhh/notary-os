"use client";

import { useEffect, useRef } from "react";
import { usePathname, useRouter, useSelectedLayoutSegments } from "next/navigation";
import { DialogShell } from "@/components/popup/DialogShell";
import { toast } from "@/components/popup/toast";
import { usePhrase } from "@/components/i18n/LocaleProvider";

/**
 * Menampilkan halaman ".../new" dan ".../edit" sebagai pop up di atas halaman yang sedang dibuka. Rute yang
 * dicegat ada di app/(dashboard)/@modal/(.)*; membuka alamatnya langsung (muat ulang, tautan
 * dibagikan) tetap menampilkan halaman penuh seperti biasa.
 */
export function RouteModal({ children }: { children: React.ReactNode }) {
  const tp = usePhrase();
  const router = useRouter();
  const pathname = usePathname();
  const modal = useSelectedLayoutSegments("modal");
  const page = useSelectedLayoutSegments();
  // Segmen slot bisa diawali penanda internal Next, mis. ["(__SLOT__)", "(.)clients", "new"].
  const at = modal.findIndex((s) => s.startsWith("(.)"));
  const modalPath = at < 0 ? null : `/${modal.slice(at).join("/").slice(3)}`;
  // Setelah menyimpan, Next mempertahankan isi slot lama: pop up hanya tampil bila alamatnya cocok
  // dan halaman yang sama tidak sedang tampil penuh di belakangnya.
  const open = modalPath === pathname && `/${page.join("/")}` !== pathname;

  const submitted = useRef(false);
  const cancelled = useRef(false);
  const wasOpen = useRef(false);
  useEffect(() => {
    if (wasOpen.current && !open && submitted.current && !cancelled.current && !/[?&](denied|err)=/.test(window.location.search)) {
      toast(tp("Tersimpan."));
    }
    if (open && !wasOpen.current) {
      submitted.current = false;
      cancelled.current = false;
    }
    wasOpen.current = open;
  }, [open, tp]);

  if (!open) return null;
  return (
    <DialogShell
      key={pathname}
      label={pathname.endsWith("/edit") ? tp("Ubah data") : tp("Tambah data")}
      wide={/^\/(ppat|companies)\//.test(pathname)}
      onSubmitted={() => {
        submitted.current = true;
      }}
      onClosed={() => {
        cancelled.current = true;
        router.back();
      }}
    >
      {children}
    </DialogShell>
  );
}
