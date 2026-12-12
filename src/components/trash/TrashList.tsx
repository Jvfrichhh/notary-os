"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { RotateCcw, Trash2 } from "lucide-react";
import { emptyTrash, purgeFromTrash, restoreFromTrash } from "@/app/(dashboard)/trash/actions";
import { usePhrase } from "@/components/i18n/LocaleProvider";

export interface TrashGroupView {
  groupId: string;
  type: string;
  label: string;
  detail: string | null;
  extra: Record<string, number>;
  trashedAt: string;
  by: string | null;
}

const when = (iso: string) => new Date(iso).toLocaleString("id-ID", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" });

export function TrashList({ groups, canPurge }: { groups: TrashGroupView[]; canPurge: boolean }) {
  const tp = usePhrase();
  const router = useRouter();
  const [filter, setFilter] = useState("all");
  const [q, setQ] = useState("");
  const [msg, setMsg] = useState<{ ok?: string; error?: string }>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const types = useMemo(() => [...new Set(groups.map((g) => g.type))].sort(), [groups]);
  const shown = groups.filter((g) => (filter === "all" || g.type === filter) && (!q || `${g.label} ${g.detail ?? ""}`.toLowerCase().includes(q.toLowerCase())));

  const run = (id: string, fn: () => Promise<{ ok?: boolean; error?: string; label?: string }>, okText: string) => {
    setBusy(id);
    start(async () => {
      const r = await fn();
      setMsg(r.error ? { error: r.error } : { ok: `${okText}${r.label ? `: ${r.label}` : ""}` });
      setBusy(null);
      router.refresh();
    });
  };

  if (!groups.length) return <p className="surface rounded-xl border border-border p-8 text-center text-sm text-muted-foreground">{tp("Tempat Sampah kosong.")}</p>;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={tp("Cari di Tempat Sampah...")} className="h-10 w-full max-w-xs rounded-md border border-input bg-background px-3 text-sm" />
        <select value={filter} onChange={(e) => setFilter(e.target.value)} className="h-10 rounded-md border border-input bg-background px-3 text-sm">
          <option value="all">{tp("Semua jenis")}</option>
          {types.map((t) => (
            <option key={t} value={t}>
              {tp(t)}
            </option>
          ))}
        </select>
        {canPurge && (
          <button
            type="button"
            disabled={pending}
            onClick={() => {
              if (window.confirm(tp("Hapus permanen SEMUA isi Tempat Sampah? Data dan file-nya tidak bisa dikembalikan."))) run("all", emptyTrash, tp("Tempat Sampah dikosongkan"));
            }}
            className="ml-auto flex items-center gap-1.5 rounded-md border border-status-overdue/40 px-3 py-2 text-sm font-medium text-status-overdue hover:bg-status-overdue/10 disabled:opacity-60"
          >
            <Trash2 className="h-4 w-4" />
            {tp("Kosongkan Tempat Sampah")}
          </button>
        )}
      </div>
      {msg.error && <p className="rounded-md bg-status-overdue/10 px-3 py-2 text-sm text-status-overdue">{msg.error}</p>}
      {msg.ok && <p className="rounded-md bg-status-on-track/10 px-3 py-2 text-sm text-status-on-track">{msg.ok}</p>}
      <ul className="surface divide-y divide-border overflow-hidden rounded-xl border border-border">
        {shown.map((g) => {
          const extra = Object.entries(g.extra);
          return (
            <li key={g.groupId} className="flex flex-wrap items-center gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{tp(g.type)}</p>
                <p className="truncate text-sm font-semibold text-foreground">{g.label}</p>
                <p className="text-xs text-muted-foreground">
                  {[g.detail, extra.length ? `${tp("ikut:")} ${extra.map(([k, n]) => `${n} ${tp(k).toLowerCase()}`).join(", ")}` : null, `${tp("dihapus")} ${when(g.trashedAt)}${g.by ? ` ${tp("oleh")} ${g.by}` : ""}`,
                    `${tp("terhapus otomatis dalam")} ${Math.max(0, 30 - Math.floor((Date.now() - new Date(g.trashedAt).getTime()) / 86400000))} ${tp("hari")}`]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              </div>
              <div className="flex shrink-0 gap-2">
                <button type="button" disabled={pending} onClick={() => run(g.groupId, () => restoreFromTrash(g.groupId), tp("Dipulihkan"))} className="flex items-center gap-1.5 rounded-md border border-border px-3 py-1.5 text-sm font-medium text-foreground hover:bg-muted disabled:opacity-60">
                  <RotateCcw className="h-4 w-4" />
                  {busy === g.groupId && pending ? tp("Memproses...") : tp("Pulihkan")}
                </button>
                {canPurge && (
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => {
                      if (window.confirm(`${tp("Hapus permanen")} "${g.label}"? ${tp("Data dan file-nya tidak bisa dikembalikan.")}`)) run(g.groupId, () => purgeFromTrash(g.groupId), tp("Dihapus permanen"));
                    }}
                    className="flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium text-status-overdue hover:bg-status-overdue/10 disabled:opacity-60"
                  >
                    <Trash2 className="h-4 w-4" />
                    {tp("Hapus permanen")}
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {!shown.length && <p className="text-sm text-muted-foreground">{tp("Tidak ada yang cocok.")}</p>}
    </div>
  );
}
