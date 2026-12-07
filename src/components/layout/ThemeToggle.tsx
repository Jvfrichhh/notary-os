"use client";

import { useEffect, useState } from "react";
import { Moon, Sun } from "lucide-react";
import { GLASS_COOKIE, GLASS_KEY, THEME_COOKIE, THEME_KEY, type ThemePref } from "@/lib/theme";
import { useT } from "@/components/i18n/LocaleProvider";

/** Simpan pilihan mode lalu terapkan; "auto" mengikuti setelan terang/gelap perangkat. */
function persistTheme(pref: ThemePref) {
  const d = document.documentElement;
  const theme = pref === "auto" ? (window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light") : pref;
  d.dataset.theme = pref;
  d.classList.toggle("dark", theme === "dark");
  try {
    localStorage.setItem(THEME_KEY, pref);
  } catch {
    /* penyimpanan browser tidak tersedia */
  }
  // Cookie dibaca server saat render berikutnya -> tidak pernah "balik ke terang" setelah muat ulang.
  document.cookie = `${THEME_COOKIE}=${pref};path=/;max-age=31536000;SameSite=Lax${location.protocol === "https:" ? ";Secure" : ""}`;
  d.style.colorScheme = theme;
}

/** Simpan tingkat kaca (0 = bening, 100 = buram) dan terapkan seketika. */
function persistGlass(level: number) {
  const v = String(Math.min(100, Math.max(0, Math.round(level))));
  try {
    localStorage.setItem(GLASS_KEY, v);
  } catch {
    /* penyimpanan browser tidak tersedia */
  }
  document.cookie = `${GLASS_COOKIE}=${v};path=/;max-age=31536000;SameSite=Lax${location.protocol === "https:" ? ";Secure" : ""}`;
  document.documentElement.dataset.glass = v;
  document.documentElement.style.setProperty("--frost", String(Number(v) / 100));
}

/**
 * Ganti tema dengan transisi silang (View Transitions) alih-alih lompatan
 * terang/gelap yang menyilaukan; browser lama / reduce-motion langsung ganti.
 */
function applyThemeSmoothly(apply: () => void) {
  const d = document as Document & { startViewTransition?: (cb: () => void) => unknown };
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (typeof d.startViewTransition === "function" && !reduce) d.startViewTransition(apply);
  else apply();
}

export { persistTheme, persistGlass, applyThemeSmoothly };

/** Tombol ganti mode terang / gelap. Pilihan diingat di browser ini. */
export function ThemeToggle({ className = "" }: { className?: string }) {
  const [dark, setDark] = useState(false);
  const t = useT();

  useEffect(() => {
    setDark(document.documentElement.classList.contains("dark"));
  }, []);

  function toggle() {
    const next = !dark;
    setDark(next);
    applyThemeSmoothly(() => persistTheme(next ? "dark" : "light"));
  }

  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={dark ? t("topbar.toLight") : t("topbar.toDark")}
      title={dark ? t("topbar.toLight") : t("topbar.toDark")}
      className={`flex h-10 w-10 items-center justify-center rounded-md border border-border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground ${className}`}
    >
      {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
    </button>
  );
}
