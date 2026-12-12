"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { bulkUpdateJobs } from "@/app/(dashboard)/cleanup/actions";
import { usePhrase } from "@/components/i18n/LocaleProvider";
import { formatStatusLabel } from "@/lib/format";

export interface CleanupJob {
  id: string;
  number: string;
  title: string;
  description: string | null;
  client: string;
  status: string;
  pic: string | null;
  deadline: string | null;
  createdAt: string;
  updatedAt: string;
  docs: number;
  deeds: number;
  drafts: number;
}

const tgl = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Jakarta" }) : "—");
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta" }).format(new Date());

export function CleanupJobs({
  rows,
  total,
  services,
  staff,
  filters,
  counts
}: {
  rows: CleanupJob[];
  total: number;
  services: { id: string; name: string }[];
  staff: { id: string; name: string }[];
  filters: { missing: string; service: string; idle: string; q: string };
  counts: { noPic: number; noDeadline: number };
}) {
  const tp = usePhrase();
  const router = useRouter();
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [action, setAction] = useState("complete");
  const [date, setDate] = useState(today());
  const [pic, setPic] = useState("");
  const [msg, setMsg] = useState<{ ok?: string; error?: string }>({});
  const [pending, start] = useTransition();

  const allOn = rows.length > 0 && rows.every((r) => sel.has(r.id));
  const toggle = (id: string) =>
    setSel((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const chosen = useMemo(() => rows.filter((r) => sel.has(r.id)), [rows, sel]);

  function apply() {
    if (!chosen.length) return setMsg({ error: tp("Centang pekerjaan dulu.") });
    const payload =
      action === "complete"
        ? ({ kind: "complete", date } as const)
        : action === "cancel"
          ? ({ kind: "cancel" } as const)
          : action === "pic"
            ? ({ kind: "pic", userId: pic } as const)
            : ({ kind: "deadline", date } as const);
    const verb = { complete: tp("tandai selesai"), cancel: tp("batalkan"), pic: tp("isi PIC"), deadline: tp("isi tenggat") }[action as "complete"];
    if (!window.confirm(`${chosen.length} ${tp("pekerjaan akan di")}${verb}. ${tp("Lanjutkan?")}`)) return;
    start(async () => {
      const r = await bulkUpdateJobs(chosen.map((c) => c.id), payload);
      setMsg(r);
      if (r.ok) {
        setSel(new Set());
        router.refresh();
      }
    });
  }

  const field = "h-10 rounded-md border border-input bg-background px-3 text-sm";
  return (
    <div className="space-y-4">
      <form method="get" className="flex flex-wrap items-end gap-2">
        <label className="text-xs text-muted-foreground">
          {tp("Yang belum lengkap")}
          <select name="missing" defaultValue={filters.missing} className={`mt-1 block ${field}`}>
            <option value="any">{tp("PIC atau tenggat kosong")}</option>
            <option value="pic">{tp("Tanpa PIC")} ({counts.noPic})</option>
            <option value="deadline">{tp("Tanpa tenggat")} ({counts.noDeadline})</option>
            <option value="all">{tp("Semua pekerjaan berjalan")}</option>
          </select>
        </label>
        <label className="text-xs text-muted-foreground">
          {tp("Jenis layanan")}
          <select name="service" defaultValue={filters.service} className={`mt-1 block ${field}`}>
            <option value="">{tp("Semua")}</option>
            {services.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs text-muted-foreground">
          {tp("Tidak berubah selama")}
          <select name="idle" defaultValue={filters.idle} className={`mt-1 block ${field}`}>
            <option value="">{tp("Kapan saja")}</option>
            <option value="14">{tp("> 14 hari")}</option>
            <option value="30">{tp("> 30 hari")}</option>
            <option value="60">{tp("> 60 hari")}</option>
          </select>
        </label>
        <label className="text-xs text-muted-foreground">
          {tp("Cari")}
          <input name="q" defaultValue={filters.q} placeholder={tp("Klien / no. pekerjaan")} className={`mt-1 block w-48 ${field}`} />
        </label>
        <button type="submit" className="h-10 rounded-md border border-border px-4 text-sm font-medium hover:bg-muted">
          {tp("Saring")}
        </button>
      </form>

      <div className="surface sticky top-2 z-20 flex flex-wrap items-center gap-2 rounded-xl border border-border bg-background p-3">
        <span className="text-sm font-semibold text-foreground">
          {chosen.length} {tp("dipilih")}
        </span>
        <select value={action} onChange={(e) => setAction(e.target.value)} className={field}>
          <option value="complete">{tp("Tandai selesai")}</option>
          <option value="cancel">{tp("Batalkan")}</option>
          <option value="pic">{tp("Isi PIC")}</option>
          <option value="deadline">{tp("Isi tenggat")}</option>
        </select>
        {(action === "complete" || action === "deadline") && (
          <label className="flex items-center gap-1 text-xs text-muted-foreground">
            {action === "complete" ? tp("Tanggal selesai") : tp("Tenggat")}
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={field} />
          </label>
        )}
        {action === "pic" && (
          <select value={pic} onChange={(e) => setPic(e.target.value)} className={field}>
            <option value="">{tp("Pilih PIC")}</option>
            {staff.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
          </select>
        )}
        <button type="button" onClick={apply} disabled={pending || !chosen.length || (action === "pic" && !pic)} className="h-10 rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-50">
          {pending ? tp("Menyimpan...") : tp("Terapkan")}
        </button>
        {msg.error && <span className="text-sm text-status-overdue">{msg.error}</span>}
        {msg.ok && <span className="text-sm text-status-on-track">{msg.ok}</span>}
      </div>

      <p className="text-xs text-muted-foreground">
        {total > rows.length ? `${tp("Menampilkan")} ${rows.length} ${tp("dari")} ${total} ${tp("(paling lama dulu). Setelah diterapkan, daftar berikutnya muncul.")}` : `${total} ${tp("pekerjaan")}`}
      </p>

      <div className="surface overflow-x-auto rounded-xl border border-border">
        <table className="w-full min-w-[860px] text-sm">
          <thead>
            <tr className="border-b border-border text-left text-xs uppercase tracking-wide text-muted-foreground">
              <th className="w-10 px-3 py-2">
                <input type="checkbox" aria-label={tp("Pilih semua")} checked={allOn} onChange={() => setSel(allOn ? new Set() : new Set(rows.map((r) => r.id)))} />
              </th>
              <th className="px-3 py-2">{tp("Pekerjaan")}</th>
              <th className="px-3 py-2">{tp("Klien")}</th>
              <th className="px-3 py-2">{tp("Status")}</th>
              <th className="px-3 py-2">{tp("PIC")}</th>
              <th className="px-3 py-2">{tp("Tenggat")}</th>
              <th className="px-3 py-2">{tp("Dibuat")}</th>
              <th className="px-3 py-2">{tp("Isi")}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className={`border-b border-border last:border-0 ${sel.has(r.id) ? "bg-primary/5" : ""}`} onClick={(e) => (e.target as HTMLElement).closest("a,input") || toggle(r.id)}>
                <td className="px-3 py-2">
                  <input type="checkbox" checked={sel.has(r.id)} onChange={() => toggle(r.id)} aria-label={r.number} />
                </td>
                <td className="px-3 py-2">
                  <Link href={`/jobs/${r.id}`} className="font-semibold text-foreground hover:text-primary" target="_blank">
                    {r.title}
                  </Link>
                  <div className="text-xs text-muted-foreground">{[r.number, r.description].filter(Boolean).join(" · ")}</div>
                </td>
                <td className="px-3 py-2">{r.client}</td>
                <td className="px-3 py-2">{tp(formatStatusLabel(r.status))}</td>
                <td className="px-3 py-2">{r.pic ?? <span className="text-status-overdue">{tp("kosong")}</span>}</td>
                <td className="px-3 py-2">{r.deadline ? tgl(r.deadline) : <span className="text-status-overdue">{tp("kosong")}</span>}</td>
                <td className="px-3 py-2 text-muted-foreground">{tgl(r.createdAt)}</td>
                <td className="px-3 py-2 text-xs text-muted-foreground">
                  {[r.docs ? `${r.docs} ${tp("dok")}` : null, r.drafts ? `${r.drafts} ${tp("draft")}` : null, r.deeds ? `${r.deeds} ${tp("akta")}` : null].filter(Boolean).join(" · ") || "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length && <p className="p-6 text-center text-sm text-muted-foreground">{tp("Tidak ada pekerjaan yang perlu dirapikan dengan saringan ini.")}</p>}
      </div>
    </div>
  );
}
