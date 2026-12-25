"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { usePhrase } from "@/components/i18n/LocaleProvider";
import { toast } from "@/components/popup/toast";
import { setTaskDone } from "@/app/(dashboard)/jobs/actions";
import { cn } from "@/lib/utils";

/**
 * Satu tugas di Dashboard dengan lingkaran centang. Setelah dicentang, tugas dicoret dan menunggu
 * beberapa detik sebelum hilang; selama itu klik lagi untuk membatalkan.
 */
export function TaskTick({ taskId, jobId, title, children }: { taskId: string; jobId: string; title: string; children: React.ReactNode }) {
  const tp = usePhrase();
  const router = useRouter();
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const timer = useRef<number>(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const toggle = async () => {
    if (busy) return;
    const next = !done;
    window.clearTimeout(timer.current);
    setDone(next);
    setBusy(true);
    let ok = false;
    try {
      ok = (await setTaskDone(taskId, jobId, next)).ok;
    } catch {
      ok = false;
    }
    setBusy(false);
    if (!ok) {
      setDone(!next);
      return toast(tp("Gagal menyimpan. Periksa koneksi lalu coba lagi."), "error");
    }
    toast(next ? tp("Tugas selesai. Klik lagi untuk membatalkan.") : tp("Tugas dikembalikan."));
    if (next) timer.current = window.setTimeout(() => router.refresh(), 4000);
  };

  return (
    <li className={cn("task-tick flex items-start gap-3", done && "is-done")}>
      <div className="min-w-0 flex-1">{children}</div>
      <button type="button" onClick={toggle} aria-pressed={done} aria-label={`${done ? tp("Batalkan selesai") : tp("Tandai selesai")}: ${title}`} title={done ? tp("Batalkan selesai") : tp("Tandai selesai")} className="tick-btn">
        <svg viewBox="0 0 20 20" aria-hidden="true">
          <path d="M5 10.5l3.2 3.2L15 7" />
        </svg>
      </button>
    </li>
  );
}
