"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, ImagePlus, Trash2 } from "lucide-react";
import { removeBackgroundImage, saveBackgroundImage, setBackgroundPreset } from "@/app/(dashboard)/settings/actions";
import { resizeToJpeg } from "@/lib/resizeImage";
import { BACKGROUND_PRESETS, DEFAULT_BACKGROUND, type BackgroundPreset } from "@/lib/userAppearance";
import { useT } from "@/components/i18n/LocaleProvider";

/** Gambar mini tiap latar bawaan (sekadar gambaran warnanya). */
const SWATCH: Record<(typeof BACKGROUND_PRESETS)[number], string> = {
  malam: "url(/brand/bg/malam-1-t.webp) center / cover, #04201d",
  nexora: "radial-gradient(circle at 78% 30%, #10b981 0 22%, transparent 23%), radial-gradient(circle at 20% 20%, #0f6b4b, transparent 60%), linear-gradient(135deg, #06100d, #0b2a20)",
  aurora: "radial-gradient(circle at 75% 30%, #22d3ee 0 20%, transparent 21%), radial-gradient(circle at 25% 25%, #1e3a8a, transparent 60%), radial-gradient(circle at 70% 85%, #4c1d95, transparent 60%), linear-gradient(135deg, #05101a, #0b1d2a)",
  senja: "radial-gradient(circle at 76% 32%, #fb923c 0 20%, transparent 21%), radial-gradient(circle at 20% 25%, #831843, transparent 60%), radial-gradient(circle at 70% 85%, #78350f, transparent 60%), linear-gradient(135deg, #160a0a, #2a1410)",
  laut: "radial-gradient(circle at 76% 32%, #38bdf8 0 20%, transparent 21%), radial-gradient(circle at 20% 25%, #0c4a6e, transparent 60%), radial-gradient(circle at 70% 85%, #312e81, transparent 60%), linear-gradient(135deg, #050b16, #0a1a2e)",
  polos: "radial-gradient(circle at 25% 20%, #0f6b4b, transparent 60%), radial-gradient(circle at 80% 80%, #164574, transparent 60%), linear-gradient(135deg, #06100d, #0b1a17)"
};

/** Pilihan latar aplikasi: latar bawaan atau foto sendiri. Tersimpan di akun (ikut di semua perangkat). */
export function BackgroundSettings({ preset, photoUrl }: { preset: BackgroundPreset; photoUrl: string | null }) {
  const t = useT();
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [current, setCurrent] = useState<BackgroundPreset>(preset);
  const [photo, setPhoto] = useState<string | null>(photoUrl);
  const [msg, setMsg] = useState<{ ok?: string; error?: string }>({});
  const [pending, start] = useTransition();

  function choose(p: BackgroundPreset) {
    if (p === current) return;
    const prev = current;
    setCurrent(p);
    start(async () => {
      const res = await setBackgroundPreset(p);
      setMsg(res);
      if (res.error) setCurrent(prev);
      else router.refresh();
    });
  }

  function upload(file: File | undefined) {
    if (!file) return;
    if (!file.type.startsWith("image/")) return setMsg({ error: "settings.imageInvalid" });
    start(async () => {
      try {
        const blob = await resizeToJpeg(file, { max: 2560, quality: 0.84 });
        const fd = new FormData();
        fd.append("file", new File([blob], "background.jpg", { type: "image/jpeg" }));
        const res = await saveBackgroundImage({}, fd);
        setMsg(res);
        if (res.ok) {
          setPhoto(URL.createObjectURL(blob));
          setCurrent("foto");
          router.refresh();
        }
      } catch {
        setMsg({ error: "settings.imageInvalid" });
      }
    });
  }

  function removePhoto() {
    start(async () => {
      const res = await removeBackgroundImage();
      setMsg(res);
      if (res.ok) {
        setPhoto(null);
        if (current === "foto") setCurrent(DEFAULT_BACKGROUND);
        router.refresh();
      }
    });
  }

  const tile = (active: boolean) =>
    `relative h-20 overflow-hidden rounded-xl ring-offset-2 ring-offset-background transition ${active ? "ring-2 ring-primary" : "ring-1 ring-border hover:ring-primary/50"}`;

  return (
    <div>
      <p className="mb-2 text-sm font-medium text-foreground">{t("settings.background")}</p>
      <div role="radiogroup" aria-label={t("settings.background")} className="grid grid-cols-3 gap-3 sm:grid-cols-7">
        {BACKGROUND_PRESETS.map((p) => (
          <button key={p} type="button" role="radio" aria-checked={current === p} disabled={pending} onClick={() => choose(p)} className="text-left">
            <span className={`block ${tile(current === p)}`} style={{ background: SWATCH[p] }}>
              {current === p && (
                <span className="absolute right-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-primary text-primary-foreground">
                  <Check className="h-3 w-3" />
                </span>
              )}
            </span>
            <span className="mt-1 block text-xs font-semibold text-foreground">{t(`settings.bg.${p}`)}</span>
          </button>
        ))}
        <button
          type="button"
          role="radio"
          aria-checked={current === "foto"}
          disabled={pending}
          onClick={() => (photo ? choose("foto") : input.current?.click())}
          className="text-left"
        >
          <span className={`flex items-center justify-center ${tile(current === "foto")}`} style={photo ? { backgroundImage: `url(${photo})`, backgroundSize: "cover", backgroundPosition: "center" } : { background: "rgb(var(--foreground) / 0.06)" }}>
            {!photo && <ImagePlus className="h-6 w-6 text-muted-foreground" />}
            {current === "foto" && (
              <span className="absolute right-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-primary text-primary-foreground">
                <Check className="h-3 w-3" />
              </span>
            )}
          </span>
          <span className="mt-1 block text-xs font-semibold text-foreground">{t("settings.bg.foto")}</span>
        </button>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button type="button" disabled={pending} onClick={() => input.current?.click()} className="inline-flex items-center gap-2 rounded-md border border-border px-3 py-2 text-sm font-semibold text-foreground hover:bg-muted disabled:opacity-60">
          <ImagePlus className="h-4 w-4" /> {pending ? t("settings.saving") : photo ? t("settings.changeBackgroundPhoto") : t("settings.uploadBackgroundPhoto")}
        </button>
        {photo && (
          <button type="button" disabled={pending} onClick={removePhoto} className="inline-flex items-center gap-2 rounded-md border border-border px-3 py-2 text-sm font-semibold text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-60">
            <Trash2 className="h-4 w-4" /> {t("settings.removeBackgroundPhoto")}
          </button>
        )}
      </div>
      <p className="mt-2 text-xs text-muted-foreground">{t("settings.backgroundHint")}</p>
      {msg.error && <p className="mt-1 text-xs text-status-overdue">{t(msg.error)}</p>}
      {msg.ok && <p className="mt-1 text-xs text-status-on-track">{t(msg.ok)}</p>}
      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
        className="hidden"
        onChange={(e) => {
          upload(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
    </div>
  );
}
