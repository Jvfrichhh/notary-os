"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { JobStatus } from "@prisma/client";
import { Card } from "@/components/ui/Card";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { usePhrase } from "@/components/i18n/LocaleProvider";
import { toast } from "@/components/popup/toast";
import { moveJobStatus } from "@/app/(dashboard)/jobs/actions";
import { cn } from "@/lib/utils";
import type { DeadlineTone } from "@/lib/format";

export interface BoardCard {
  id: string;
  jobNumber: string;
  client: string;
  service: string | null;
  pic: string | null;
  status: JobStatus;
  tone: DeadlineTone;
  deadline: string;
  /** Kolom tujuan yang boleh untuk pengguna ini (aturan yang sama dicek lagi di server). */
  targets: JobStatus[];
}

/**
 * Papan Kanban: kartu bisa digeser dengan mouse ke kolom yang diizinkan. Kolom tujuan menyala, yang
 * tidak boleh meredup. Kartu langsung pindah, lalu dikembalikan bila server menolak. Di HP kartu
 * tetap tautan biasa (statusnya diubah di halaman pekerjaan).
 */
export function KanbanBoard({ cards: initial, columns }: { cards: BoardCard[]; columns: { status: JobStatus; label: string }[] }) {
  const tp = usePhrase();
  const router = useRouter();
  const [cards, setCards] = useState(initial);
  useEffect(() => setCards(initial), [initial]);
  const [drag, setDrag] = useState<{ card: BoardCard; over: JobStatus | null } | null>(null);
  const [landed, setLanded] = useState<string | null>(null);
  const board = useRef<HTMLDivElement>(null);
  const busy = useRef(false);
  const cleanup = useRef<(() => void) | null>(null);
  useEffect(() => () => cleanup.current?.(), []);

  const drop = async (card: BoardCard, to: JobStatus) => {
    if (to === "CANCELLED" && !window.confirm(tp("Batalkan pekerjaan ini? Klien melihat statusnya di portal."))) return;
    if (to === "COMPLETED" && !window.confirm(tp("Tandai pekerjaan ini selesai? Klien melihat statusnya di portal."))) return;
    busy.current = true;
    // Kartu yang baru dipindah belum boleh digeser lagi sampai server menjawab (targets dikosongkan).
    setCards((all) => [{ ...card, status: to, targets: [] }, ...all.filter((c) => c.id !== card.id)]);
    setLanded(card.id);
    let error: string | undefined;
    try {
      error = (await moveJobStatus(card.id, card.status, to)).error;
    } catch {
      error = "Gagal menyimpan. Periksa koneksi lalu coba lagi.";
    }
    busy.current = false;
    if (error) {
      setCards(initial);
      toast(tp(error), "error");
    } else toast(`${card.jobNumber}: ${columns.find((c) => c.status === to)?.label ?? ""}`);
    router.refresh();
  };

  const onPointerDown = (e: React.PointerEvent<HTMLElement>, card: BoardCard) => {
    if (e.pointerType !== "mouse" || e.button !== 0 || busy.current || !card.targets.length) return;
    const src = e.currentTarget;
    const x0 = e.clientX;
    const y0 = e.clientY;
    let x = x0;
    let y = y0;
    let ghost: HTMLElement | null = null;
    let over: JobStatus | null = null;
    let raf = 0;
    const frame = () => {
      raf = 0;
      const el = board.current;
      if (!ghost || !el) return;
      ghost.style.transform = `translate3d(${x - x0}px, ${y - y0}px, 0) rotate(2deg) scale(1.03)`;
      // Dekat tepi papan: gulir ke samping pelan-pelan.
      const r = el.getBoundingClientRect();
      const push = x > r.right - 70 ? 14 : x < r.left + 70 ? -14 : 0;
      if (push) {
        const before = el.scrollLeft;
        el.scrollLeft += push;
        if (el.scrollLeft !== before) raf = requestAnimationFrame(frame);
      }
      let next: JobStatus | null = null;
      for (const col of el.querySelectorAll<HTMLElement>("[data-col]")) {
        const c = col.getBoundingClientRect();
        if (x >= c.left - 8 && x < c.right + 8) next = col.dataset.col as JobStatus;
      }
      if (next && !card.targets.includes(next)) next = null;
      if (next !== over) {
        over = next;
        setDrag({ card, over });
      }
    };
    const move = (ev: PointerEvent) => {
      x = ev.clientX;
      y = ev.clientY;
      if (!ghost) {
        if (Math.hypot(x - x0, y - y0) < 6) return; // klik biasa, bukan geser
        const r = src.getBoundingClientRect();
        ghost = src.cloneNode(true) as HTMLElement;
        ghost.className = "kanban-ghost";
        ghost.setAttribute("aria-hidden", "true");
        Object.assign(ghost.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px` });
        document.body.appendChild(ghost);
        document.documentElement.classList.add("is-kanban-dragging");
        setDrag({ card, over: null });
      }
      if (!raf) raf = requestAnimationFrame(frame);
    };
    const end = (commit: boolean) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      window.removeEventListener("keydown", key);
      cancelAnimationFrame(raf);
      cleanup.current = null;
      if (!ghost) return;
      ghost.remove();
      document.documentElement.classList.remove("is-kanban-dragging");
      setDrag(null);
      // Lepas setelah menggeser bukan klik: jangan membuka halaman pekerjaan.
      const stop = (ev: MouseEvent) => {
        ev.preventDefault();
        ev.stopPropagation();
      };
      window.addEventListener("click", stop, { capture: true, once: true });
      window.setTimeout(() => window.removeEventListener("click", stop, { capture: true }), 0);
      if (commit && over) void drop(card, over);
    };
    const up = () => {
      if (ghost) {
        cancelAnimationFrame(raf);
        frame(); // pakai posisi kursor terakhir, bukan posisi satu frame sebelumnya
      }
      end(true);
    };
    const cancel = () => end(false);
    const key = (ev: KeyboardEvent) => ev.key === "Escape" && end(false);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
    window.addEventListener("keydown", key);
    cleanup.current = cancel;
  };

  return (
    <div ref={board} className="-mx-2 flex gap-4 overflow-x-auto px-2 pb-2 pt-2">
      {columns.map((col) => {
        const list = cards.filter((c) => c.status === col.status);
        const can = drag?.card.targets.includes(col.status);
        const from = drag?.card.status === col.status;
        return (
          <div
            key={col.status}
            data-col={col.status}
            className={cn("kanban-col w-72 max-w-[85vw] flex-shrink-0", drag && can && "is-target", drag && drag.over === col.status && "is-over", drag && !can && !from && "is-dim")}
          >
            <div className="mb-2 flex items-center justify-between px-1">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{col.label}</p>
              <span key={list.length} className="kanban-count text-xs text-muted-foreground">
                {list.length}
              </span>
            </div>
            <div className="space-y-2">
              {drag?.over === col.status && <div aria-hidden="true" className="kanban-slot" />}
              {list.map((job) => (
                <div
                  key={job.id}
                  onPointerDown={(e) => onPointerDown(e, job)}
                  className={cn("kanban-card", job.targets.length > 0 && "can-drag", drag?.card.id === job.id && "is-lifted", landed === job.id && "is-landed")}
                >
                  <Link href={`/jobs/${job.id}`} draggable={false} className="block">
                    <Card className="!p-3 hover:border-primary/40">
                      <p className="text-sm font-medium text-foreground">{job.jobNumber}</p>
                      <p className="text-xs text-muted-foreground">{job.client}</p>
                      {job.service && <p className="truncate text-xs text-muted-foreground">{job.service}</p>}
                      <div className="mt-2 flex items-center justify-between">
                        <StatusBadge tone={job.tone} label={job.deadline} />
                        <span className="text-[11px] text-muted-foreground">{job.pic ?? "-"}</span>
                      </div>
                    </Card>
                  </Link>
                </div>
              ))}
              {list.length === 0 && drag?.over !== col.status && (
                <p className="rounded-md border border-dashed border-border px-3 py-4 text-center text-xs text-muted-foreground">{can ? tp("Lepas di sini") : tp("Kosong")}</p>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
