"use client";

import { useEffect, useRef, useState } from "react";
import { applyThemeSmoothly, persistGlass, persistTheme } from "@/components/layout/ThemeToggle";
import { useT } from "@/components/i18n/LocaleProvider";
import { DEFAULT_GLASS, isThemePref, parseGlass, type ThemePref } from "@/lib/theme";

/**
 * Pengaturan Tampilan: mode (Otomatis/Terang/Gelap) dan kaca dari bening ke buram.
 * Disimpan di browser + cookie (dibaca server saat render), berlaku seketika.
 */
export function AppearanceSettings() {
  const t = useT();
  const [pref, setPref] = useState<ThemePref>("dark");
  const [glass, setGlass] = useState<number>(DEFAULT_GLASS);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const d = document.documentElement;
    const p = d.dataset.theme;
    setPref(isThemePref(p) ? p : d.classList.contains("dark") ? "dark" : "light");
    setGlass(parseGlass(d.dataset.glass));
  }, []);

  function chooseMode(next: ThemePref) {
    setPref(next);
    applyThemeSmoothly(() => persistTheme(next));
  }

  function changeGlass(v: number) {
    setGlass(v);
    // Terapkan langsung saat slider digeser (umpan balik 1:1); simpan ke cookie sesudah berhenti.
    document.documentElement.style.setProperty("--frost", String(v / 100));
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => persistGlass(v), 250);
  }

  const MODES: { value: ThemePref; label: string }[] = [
    { value: "auto", label: t("settings.auto") },
    { value: "light", label: t("settings.light") },
    { value: "dark", label: t("settings.dark") }
  ];
  const levelName = glass <= 33 ? t("settings.glassClear") : glass <= 66 ? t("settings.glassBalanced") : t("settings.glassFrosted");

  return (
    <div className="space-y-5">
      <div>
        <p className="mb-2 text-sm font-medium text-foreground">{t("settings.mode")}</p>
        <div role="radiogroup" aria-label={t("settings.mode")} className="appearance-seg">
          {MODES.map((m) => (
            <button key={m.value} type="button" role="radio" aria-checked={pref === m.value} onClick={() => chooseMode(m.value)}>
              {m.label}
            </button>
          ))}
        </div>
        <p className="mt-2 text-sm text-foreground">{t("settings.autoHint")}</p>
      </div>

      <div>
        <label htmlFor="glass-level" className="mb-2 flex flex-wrap items-baseline gap-x-2 text-sm font-medium text-foreground">
          {t("settings.glassLevel")}
          <span className="font-semibold text-primary">
            {levelName} · {glass}%
          </span>
        </label>
        <input
          id="glass-level"
          type="range"
          min={0}
          max={100}
          step={1}
          value={glass}
          onChange={(e) => changeGlass(Number(e.target.value))}
          aria-valuetext={`${levelName} ${glass}%`}
          className="glass-range w-full"
          style={{ ["--val" as string]: `${glass}%` }}
        />
        <div className="mt-1 flex justify-between text-xs text-muted-foreground">
          <span>{t("settings.glassClear")}</span>
          <span>{t("settings.glassFrosted")}</span>
        </div>

        <div className="mt-3 grid grid-cols-3 gap-3" aria-hidden="true">
          {[t("settings.previewCard"), t("settings.previewMenu"), t("settings.previewButton")].map((label) => (
            <div key={label} className="glass-preview">
              <div className="surface glass-preview-chip">{label}</div>
            </div>
          ))}
        </div>
        <p className="mt-2 text-xs text-muted-foreground">{t("settings.glassNote")}</p>
      </div>
    </div>
  );
}
