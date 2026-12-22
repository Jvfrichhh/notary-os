"use client";

import { GlassBackdrop } from "@/components/skin/GlassBackdrop";
import { Suspense, useState } from "react";
import { signIn } from "next-auth/react";
import { WELCOME_FLAG } from "@/components/motion/WelcomeOverlay";
import { useRouter, useSearchParams } from "next/navigation";
import { Eye, EyeOff } from "lucide-react";
import { OfficeIllustration } from "@/components/motion/OfficeIllustration";
import { useT } from "@/components/i18n/LocaleProvider";
import { usePhrase } from "@/components/i18n/LocaleProvider";

// useSearchParams butuh Suspense agar halaman login tetap bisa dirender statis.
export default function LoginPage() {
  return (
    <Suspense>
      <LoginForm />
    </Suspense>
  );
}

function LoginForm() {
  const tp = usePhrase();
  const t = useT();
  const router = useRouter();
  const replaced = useSearchParams().get("reason") === "elsewhere";
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);

    const res = await signIn("credentials", {
      email,
      password,
      redirect: false
    });

    if (res?.error) {
      setLoading(false);
      setError(
        res.error === "TOO_MANY_ATTEMPTS"
          ? t("login.tooMany")
          : t("login.wrong")
      );
      return;
    }

    // Sambutan singkat ditampilkan sekali di halaman berikutnya.
    try {
      sessionStorage.setItem(WELCOME_FLAG, "1");
    } catch {
      /* abaikan bila penyimpanan browser tidak tersedia */
    }
    router.push("/dashboard");
  }

  return (
    <div className="flex min-h-screen flex-col bg-canvas lg:flex-row">
      <GlassBackdrop preset="nexora" />
      <section className="flex flex-col justify-between gap-4 bg-brand-deep px-6 py-6 text-white sm:gap-6 sm:px-10 sm:py-8 lg:w-1/2 lg:gap-8 lg:p-14">
        <div className="flex items-center gap-3">
          <img src="/brand/nexora-mark.png" alt="" className="h-11 w-auto" />
          <span>
            <span className="block text-xl font-bold tracking-[0.28em] text-brand-gold">{tp("NEXORA")}</span>
            <span className="block text-[10px] font-medium uppercase tracking-[0.22em] text-brand-gold/80">{tp("Smarter work. Seamless trust.")}</span>
          </span>
        </div>
        <OfficeIllustration className="mx-auto w-full max-w-[230px] sm:max-w-[420px] lg:max-w-[520px]" />
        <div className="max-w-md">
          <p className="text-xl font-extrabold leading-tight tracking-tight sm:text-3xl">
            {t("login.heroTitle")}
          </p>
          <p className="mt-3 hidden text-base leading-relaxed text-white/85 sm:block">
            {t("login.heroSub")}
          </p>
        </div>
        <p className="hidden text-sm text-white/80 xl:block">{tp("Kantor Notaris & PPAT Ari Yudani Aprianti, S.H., M.Kn. · Kota Bogor")}</p>
      </section>

      <div className="flex flex-1 items-center justify-center px-4 py-10">
      <div className="surface login-enter w-full max-w-sm p-6 sm:p-8">
        <h1 className="text-[22px] font-extrabold text-foreground">{t("login.title")}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{t("login.subtitle")}</p>

        {replaced && (
          <p className="mt-4 rounded-md border border-status-due-soon/40 bg-status-due-soon/10 px-3 py-2 text-sm text-foreground">
            {t("login.replaced")}
          </p>
        )}

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <div>
            <label className="block text-sm font-semibold text-fg-2">{tp("Email")}</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="mt-1.5 h-12 w-full rounded-md border border-input px-3.5 text-[15px] focus:border-primary focus:outline-none focus:ring-4 focus:ring-primary/15"
              placeholder={t("login.emailPlaceholder")}
            />
          </div>

          <div>
            <label className="block text-sm font-semibold text-fg-2">{tp("Password")}</label>
            <div className="relative mt-1.5">
              <input
                type={showPassword ? "text" : "password"}
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="h-12 w-full rounded-md border border-input px-3.5 pr-11 text-[15px] focus:border-primary focus:outline-none focus:ring-4 focus:ring-primary/15"
                placeholder={t("login.passwordPlaceholder")}
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? t("login.hidePassword") : t("login.showPassword")}
                aria-pressed={showPassword}
                tabIndex={-1}
                className="absolute inset-y-0 right-0 flex items-center px-3 text-muted-foreground hover:text-foreground"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          {error && <p className="text-sm text-status-overdue">{error}</p>}

          <button
            type="submit"
            disabled={loading}
            className="h-12 w-full rounded-md bg-primary text-[15px] font-bold text-primary-foreground hover:opacity-90 disabled:opacity-60"
          >
            {loading ? t("common.processing") : t("login.submit")}
          </button>
          <p className="text-center text-xs text-muted-foreground">
            {tp("Lupa password? Minta Notaris meresetnya di Admin → Pengguna.")}
          </p>
        </form>

        <p className="mt-6 text-xs text-muted-foreground">
          {tp("© 2026 Java Fauzan. All rights reserved.")}
        </p>
      </div>
      </div>
    </div>
  );
}
