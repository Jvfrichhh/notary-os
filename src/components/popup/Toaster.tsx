"use client";

import { useEffect, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2 } from "lucide-react";
import { TOAST_EVENT } from "@/components/popup/toast";

/** Pesan singkat "Tersimpan" di bawah layar; hilang sendiri. */
export function Toaster() {
  const [msg, setMsg] = useState<{ id: number; text: string; bad: boolean } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    const on = (e: Event) => {
      if (timer.current) clearTimeout(timer.current);
      const d = (e as CustomEvent<{ message: string; kind: string }>).detail;
      const bad = d.kind === "error";
      setMsg({ id: Date.now(), text: d.message, bad });
      timer.current = setTimeout(() => setMsg(null), bad ? 5000 : 3200);
    };
    window.addEventListener(TOAST_EVENT, on);
    return () => {
      window.removeEventListener(TOAST_EVENT, on);
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-24 z-[75] flex justify-center px-4 lg:bottom-6" role="status" aria-live="polite">
      {msg && (
        <div key={msg.id} className="toast-in surface surface-opaque glass-pop rounded-full border border-border bg-background px-4 py-2.5 text-sm font-semibold text-foreground shadow-lg">
          <span className="flex items-center gap-2">
            {msg.bad ? <AlertTriangle className="h-4 w-4 shrink-0 text-status-overdue" /> : <CheckCircle2 className="h-4 w-4 shrink-0 text-status-on-track" />}
            {msg.text}
          </span>
        </div>
      )}
    </div>
  );
}
