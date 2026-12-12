"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { undoBatch } from "@/app/(dashboard)/import/actions";
import { usePhrase } from "@/components/i18n/LocaleProvider";

export function BatchList({ batches }: { batches: { id: string; kind: string; count: number; createdAt: string; by: string | null; undone: boolean; canUndo: boolean }[] }) {
  const tp = usePhrase();
  const router = useRouter();
  const [msg, setMsg] = useState<{ ok?: string; error?: string }>({});
  const [pending, start] = useTransition();
  const label: Record<string, string> = { client: "Klien", akta: "Akta notaris", ppat: "Akta PPAT", legalisasi: "Legalisasi", waarmerking: "Waarmerking", wasiat: "Wasiat", word: "File Word akta" };
  if (!batches.length) return <p className="text-sm text-muted-foreground">{tp("Belum ada impor.")}</p>;
  return (
    <div className="space-y-2">
      {msg.error && <p className="text-sm text-status-overdue">{msg.error}</p>}
      {msg.ok && <p className="text-sm text-status-on-track">{msg.ok}</p>}
      <ul className="surface divide-y divide-border rounded-xl border border-border">
        {batches.map((b) => (
          <li key={b.id} className={`flex flex-wrap items-center justify-between gap-2 px-4 py-2 text-sm ${b.undone ? "opacity-50" : ""}`}>
            <span>
              <span className="font-semibold text-foreground">{tp(label[b.kind] ?? b.kind)}</span>
              <span className="text-muted-foreground">
                {" "}
                · {b.count} {tp("data")} · {new Date(b.createdAt).toLocaleString("id-ID", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" })}
                {b.by ? ` · ${b.by}` : ""}
                {b.undone ? ` · ${tp("dibatalkan")}` : ""}
              </span>
            </span>
            {!b.undone && b.canUndo && (
              <button
                type="button"
                disabled={pending}
                onClick={() => {
                  if (!window.confirm(tp("Batalkan impor ini? Data yang dibuat batch ini dihapus (yang sudah dipakai data lain dibiarkan)."))) return;
                  start(async () => {
                    setMsg(await undoBatch(b.id));
                    router.refresh();
                  });
                }}
                className="text-xs font-medium text-status-overdue hover:underline"
              >
                {tp("Batalkan impor")}
              </button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
