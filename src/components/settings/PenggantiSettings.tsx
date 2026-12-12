"use client";

import { useFormState, useFormStatus } from "react-dom";
import { savePengganti, type ImageState } from "@/app/(dashboard)/settings/actions";
import { useT } from "@/components/i18n/LocaleProvider";
import type { PenggantiSetting } from "@/lib/officeSettings";

function Save() {
  const t = useT();
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className="rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-60">
      {pending ? t("settings.saving") : t("settings.penggantiSave")}
    </button>
  );
}

/** Notaris Pengganti saat cuti: dipakai otomatis untuk akta bertanggal di masa cuti. */
export function PenggantiSettings({ initial }: { initial: PenggantiSetting | null }) {
  const t = useT();
  const [state, action] = useFormState(savePengganti, {} as ImageState);
  const field = "mt-1 h-10 w-full rounded-md border border-input bg-background px-3 text-sm";
  const v = initial;
  return (
    <form action={action} className="space-y-4">
      <p className="text-sm text-muted-foreground">{t("settings.penggantiHint")}</p>
      <label className="flex items-center gap-2 text-sm font-medium text-foreground">
        <input type="checkbox" name="aktif" defaultChecked={v?.aktif ?? false} className="h-4 w-4" />
        {t("settings.penggantiActive")}
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-xs text-muted-foreground">
          {t("settings.penggantiFrom")}
          <input type="date" name="mulai" defaultValue={v?.mulai ?? ""} className={field} />
        </label>
        <label className="text-xs text-muted-foreground">
          {t("settings.penggantiTo")}
          <input type="date" name="selesai" defaultValue={v?.selesai ?? ""} className={field} />
        </label>
        <label className="text-xs text-muted-foreground sm:col-span-2">
          {t("settings.penggantiName")}
          <input name="nama" defaultValue={v?.nama ?? ""} placeholder="Nama tanpa gelar" className={field} />
        </label>
        <label className="text-xs text-muted-foreground">
          {t("settings.penggantiTitleLong")}
          <input name="gelarLengkap" defaultValue={v?.gelarLengkap ?? ""} placeholder="Sarjana Hukum, Magister Kenotariatan" className={field} />
        </label>
        <label className="text-xs text-muted-foreground">
          {t("settings.penggantiTitleShort")}
          <input name="gelarSingkat" defaultValue={v?.gelarSingkat ?? ""} placeholder="S.H., M.Kn." className={field} />
        </label>
        <label className="text-xs text-muted-foreground sm:col-span-2">
          {t("settings.penggantiSkBy")}
          <input name="skPejabat" defaultValue={v?.skPejabat ?? ""} placeholder="Majelis Pengawas Daerah Notaris Kota Bogor" className={field} />
        </label>
        <label className="text-xs text-muted-foreground">
          {t("settings.penggantiSkNo")}
          <input name="skNomor" defaultValue={v?.skNomor ?? ""} className={field} />
        </label>
        <label className="text-xs text-muted-foreground">
          {t("settings.penggantiSkDate")}
          <input type="date" name="skTanggal" defaultValue={v?.skTanggal ?? ""} className={field} />
        </label>
      </div>
      <div className="flex items-center gap-3">
        <Save />
        {state.error && <span className="text-sm text-status-overdue">{t(state.error)}</span>}
        {state.ok && <span className="text-sm text-status-on-track">{t(state.ok)}</span>}
      </div>
    </form>
  );
}
