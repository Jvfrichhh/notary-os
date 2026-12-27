"use client";

import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { PopupForm } from "@/components/popup/PopupForm";
import { PopupSubmit } from "@/components/popup/PopupSubmit";
import { usePhrase } from "@/components/i18n/LocaleProvider";
import { addJobParty, setMainClientRole, updateJobParty } from "@/app/(dashboard)/jobs/party-actions";

const cls = "w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30";

function RoleInput({ roles, defaultValue }: { roles: string[]; defaultValue?: string }) {
  const tp = usePhrase();
  return (
    <label className="block text-sm">
      <span className="mb-1 block text-xs text-muted-foreground">{tp("Peran dalam pekerjaan")}</span>
      <input name="role" list="party-roles" defaultValue={defaultValue} maxLength={60} autoComplete="off" placeholder={tp("mis. Penjual")} className={cls} />
      <datalist id="party-roles">
        {roles.map((r) => (
          <option key={r} value={r} />
        ))}
      </datalist>
    </label>
  );
}

function PortalCheck({ defaultChecked, hasAccount }: { defaultChecked?: boolean; hasAccount?: boolean }) {
  const tp = usePhrase();
  return (
    <label className="flex items-start gap-2 text-sm">
      <input type="checkbox" name="portalAccess" defaultChecked={defaultChecked} className="mt-1" />
      <span>
        {tp("Boleh melihat progres pekerjaan ini di portal klien")}
        <span className="block text-xs text-muted-foreground">
          {tp("Yang terlihat: status, riwayat, jadwal, dan tahapan. Tagihan, dokumen, dan draft akta tetap hanya untuk klien utama.")}
          {hasAccount === false ? ` ${tp("Klien ini belum punya akun portal.")}` : ""}
        </span>
      </span>
    </label>
  );
}

type Hit = { id: string; name: string; detail: string };

/** Cari klien terdaftar lalu pilih: tidak perlu membuat pekerjaan baru untuk klien kedua. */
export function AddPartyForm({ jobId, roles, exclude }: { jobId: string; roles: string[]; exclude: string[] }) {
  const tp = usePhrase();
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Hit[]>([]);
  const [busy, setBusy] = useState(false);
  const [picked, setPicked] = useState<Hit | null>(null);
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (picked || q.trim().length < 2) {
      setHits([]);
      return;
    }
    const ctrl = new AbortController();
    setBusy(true);
    const t = window.setTimeout(async () => {
      try {
        const res = await fetch(`/api/clients/lookup?q=${encodeURIComponent(q.trim())}`, { signal: ctrl.signal });
        const data = res.ok ? ((await res.json()) as { results: Hit[] }) : { results: [] };
        setHits(data.results.filter((h) => !exclude.includes(h.id)));
        setActive(0);
      } catch {
        /* dibatalkan */
      } finally {
        if (!ctrl.signal.aborted) setBusy(false);
      }
    }, 220);
    return () => {
      ctrl.abort();
      window.clearTimeout(t);
    };
  }, [q, picked, exclude]);

  const pick = (h: Hit) => {
    setPicked(h);
    setHits([]);
  };

  return (
    <PopupForm action={addJobParty.bind(null, jobId)} className="space-y-4">
      <input type="hidden" name="clientId" value={picked?.id ?? ""} />
      <div className="text-sm">
        <span className="mb-1 block text-xs text-muted-foreground">{tp("Klien")}</span>
        {picked ? (
          <div className="flex items-center justify-between gap-3 rounded-md border border-primary/40 bg-primary/5 px-3 py-2">
            <div className="min-w-0">
              <p className="truncate font-medium text-foreground">{picked.name}</p>
              <p className="truncate text-xs text-muted-foreground">{picked.detail}</p>
            </div>
            <button
              type="button"
              aria-label={tp("Ganti klien")}
              onClick={() => {
                setPicked(null);
                window.setTimeout(() => input.current?.focus(), 0);
              }}
              className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        ) : (
          <>
            <input
              ref={input}
              value={q}
              autoFocus
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => {
                if (!hits.length) return;
                if (e.key === "ArrowDown") (e.preventDefault(), setActive((a) => Math.min(a + 1, hits.length - 1)));
                else if (e.key === "ArrowUp") (e.preventDefault(), setActive((a) => Math.max(a - 1, 0)));
                else if (e.key === "Enter") (e.preventDefault(), pick(hits[active]!));
              }}
              placeholder={tp("Ketik nama, nomor klien, NIK, atau telepon")}
              autoComplete="off"
              role="combobox"
              aria-expanded={hits.length > 0}
              aria-controls="party-hits"
              className={cls}
            />
            {hits.length > 0 && (
              <ul id="party-hits" role="listbox" className="mt-1 max-h-64 overflow-y-auto rounded-md border border-border bg-background">
                {hits.map((h, i) => (
                  <li key={h.id} role="option" aria-selected={i === active}>
                    <button
                      type="button"
                      onMouseEnter={() => setActive(i)}
                      onClick={() => pick(h)}
                      className={`block w-full px-3 py-2 text-left ${i === active ? "bg-muted" : ""}`}
                    >
                      <span className="block truncate font-medium text-foreground">{h.name}</span>
                      <span className="block truncate text-xs text-muted-foreground">{h.detail}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-1 text-xs text-muted-foreground">
              {busy ? tp("Mencari...") : q.trim().length >= 2 && !hits.length ? tp("Tidak ada klien yang cocok. Daftarkan dulu lewat menu Klien.") : tp("Hanya klien yang sudah terdaftar.")}
            </p>
          </>
        )}
      </div>
      <RoleInput roles={roles} />
      <PortalCheck />
      <PopupSubmit>{tp("Tambahkan ke pekerjaan")}</PopupSubmit>
    </PopupForm>
  );
}

export function EditPartyForm({ partyId, roles, role, portalAccess, hasAccount }: { partyId: string; roles: string[]; role: string; portalAccess: boolean; hasAccount: boolean }) {
  const tp = usePhrase();
  return (
    <PopupForm action={updateJobParty.bind(null, partyId)} className="space-y-4">
      <RoleInput roles={roles} defaultValue={role} />
      <PortalCheck defaultChecked={portalAccess} hasAccount={hasAccount} />
      <PopupSubmit>{tp("Simpan")}</PopupSubmit>
    </PopupForm>
  );
}

export function MainRoleForm({ jobId, roles, role }: { jobId: string; roles: string[]; role: string }) {
  const tp = usePhrase();
  return (
    <PopupForm action={setMainClientRole.bind(null, jobId)} className="space-y-4">
      <RoleInput roles={roles} defaultValue={role} />
      <PopupSubmit>{tp("Simpan")}</PopupSubmit>
    </PopupForm>
  );
}
