"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Camera, Trash2 } from "lucide-react";
import { removeAvatar, saveAvatar } from "@/app/(dashboard)/settings/actions";
import { resizeToJpeg } from "@/lib/resizeImage";
import { useT } from "@/components/i18n/LocaleProvider";

/** Foto profil: pilih gambar -> dipotong persegi & diperkecil di browser -> disimpan. */
export function AvatarSettings({ name, avatarUrl }: { name: string; avatarUrl: string | null }) {
  const t = useT();
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<string | null>(avatarUrl);
  const [msg, setMsg] = useState<{ ok?: string; error?: string }>({});
  const [pending, start] = useTransition();
  const initials =
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase() ?? "")
      .join("") || "?";

  function pick(file: File | undefined) {
    if (!file) return;
    if (!file.type.startsWith("image/")) return setMsg({ error: "settings.imageInvalid" });
    start(async () => {
      try {
        const blob = await resizeToJpeg(file, { max: 512, square: true, quality: 0.88 });
        const fd = new FormData();
        fd.append("file", new File([blob], "avatar.jpg", { type: "image/jpeg" }));
        const res = await saveAvatar({}, fd);
        setMsg(res);
        if (res.ok) {
          setPreview(URL.createObjectURL(blob));
          router.refresh();
        }
      } catch {
        setMsg({ error: "settings.imageInvalid" });
      }
    });
  }

  function remove() {
    start(async () => {
      const res = await removeAvatar();
      setMsg(res);
      if (res.ok) {
        setPreview(null);
        router.refresh();
      }
    });
  }

  return (
    <div className="flex flex-wrap items-center gap-4">
      {preview ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={preview} alt="" className="h-16 w-16 rounded-full object-cover ring-1 ring-border" />
      ) : (
        <span className="flex h-16 w-16 items-center justify-center rounded-full bg-primary-soft text-xl font-extrabold text-primary">{initials}</span>
      )}
      <div className="space-y-1.5">
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={pending} onClick={() => input.current?.click()} className="inline-flex items-center gap-2 rounded-md border border-border px-3 py-2 text-sm font-semibold text-foreground hover:bg-muted disabled:opacity-60">
            <Camera className="h-4 w-4" /> {pending ? t("settings.saving") : preview ? t("settings.changePhoto") : t("settings.uploadPhoto")}
          </button>
          {preview && (
            <button type="button" disabled={pending} onClick={remove} className="inline-flex items-center gap-2 rounded-md border border-border px-3 py-2 text-sm font-semibold text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-60">
              <Trash2 className="h-4 w-4" /> {t("settings.removePhoto")}
            </button>
          )}
        </div>
        <p className="text-xs text-muted-foreground">{t("settings.avatarHint")}</p>
        {msg.error && <p className="text-xs text-status-overdue">{t(msg.error)}</p>}
        {msg.ok && <p className="text-xs text-status-on-track">{t(msg.ok)}</p>}
      </div>
      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
        className="hidden"
        onChange={(e) => {
          pick(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
    </div>
  );
}
