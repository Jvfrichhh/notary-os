"use client";

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Undo2, X } from "lucide-react";
import { restoreFromTrash } from "@/app/(dashboard)/trash/actions";
import { usePhrase } from "@/components/i18n/LocaleProvider";

/** Bilah "Dipindahkan ke Tempat Sampah · Batalkan" setelah menghapus (dari ?trashed=groupId). */
export function TrashUndoBar() {
  const tp = usePhrase();
  const params = useSearchParams();
  const pathname = usePathname();
  const router = useRouter();
  const groupId = params.get("trashed");
  const label = params.get("label") ?? "";
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => setMsg(null), [groupId]);
  if (!groupId) return null;

  const clear = () => {
    const p = new URLSearchParams(params.toString());
    p.delete("trashed");
    p.delete("label");
    router.replace(p.size ? `${pathname}?${p}` : pathname, { scroll: false });
  };

  return (
    <div className="fixed inset-x-0 bottom-24 z-[70] flex justify-center px-4 lg:bottom-6" role="status">
      <div className="surface surface-opaque glass-pop flex max-w-xl items-center gap-3 rounded-full border border-border bg-background px-4 py-2 text-sm shadow-lg">
        <span className="min-w-0 truncate text-foreground">
          {msg ?? `${tp("Dipindahkan ke Tempat Sampah:")} ${label}`}
        </span>
        {!msg && (
          <button
            type="button"
            disabled={pending}
            onClick={() =>
              start(async () => {
                const r = await restoreFromTrash(groupId);
                if (r.error) setMsg(r.error);
                else clear();
                router.refresh();
              })
            }
            className="flex shrink-0 items-center gap-1 rounded-full px-2 py-1 font-semibold text-primary hover:bg-primary/10"
          >
            <Undo2 className="h-4 w-4" />
            {pending ? tp("Memulihkan...") : tp("Batalkan")}
          </button>
        )}
        <Link href="/trash" className="shrink-0 text-xs font-medium text-muted-foreground hover:text-foreground">
          {tp("Tempat Sampah")}
        </Link>
        <button type="button" onClick={clear} className="shrink-0 rounded-full p-1 text-muted-foreground hover:bg-muted" aria-label={tp("Tutup")}>
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
