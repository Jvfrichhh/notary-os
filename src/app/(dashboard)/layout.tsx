import { Sidebar } from "@/components/layout/Sidebar";
import { TopBar } from "@/components/layout/TopBar";
import { SessionWatcher } from "@/components/layout/SessionWatcher";
import { Suspense } from "react";
import { cookies } from "next/headers";
import { SIDEBAR_COOKIE, SIDEBAR_FULL } from "@/lib/theme";
import { NavigationProgress } from "@/components/motion/NavigationProgress";
import { WELCOME_PENDING_SCRIPT, WelcomeOverlay } from "@/components/motion/WelcomeOverlay";
import { requireUser } from "@/lib/session";
import { getUserPermissions } from "@/lib/permissions";
import { filterNavSections, NAV_SECTIONS } from "@/lib/navigation";
import { isAiEnabled } from "@/lib/ai/client";
import { GlassBackdrop } from "@/components/skin/GlassBackdrop";
import { GlassPointer } from "@/components/skin/GlassPointer";
import { PageTransition } from "@/components/motion/PageTransition";
import { TrashUndoBar } from "@/components/trash/TrashUndoBar";
import { RouteModal } from "@/components/popup/RouteModal";
import { Toaster } from "@/components/popup/Toaster";
import { KeepInputs } from "@/components/popup/KeepInputs";
import { RowLinks } from "@/components/popup/RowLinks";
import { prisma } from "@/lib/prisma";
import { DEFAULT_BACKGROUND, isBackgroundPreset, userImageUrl } from "@/lib/userAppearance";

// Layout membaca session -> selalu dinamis (tidak boleh di-cache lintas user).
export const dynamic = "force-dynamic";

export default async function DashboardLayout({ children, modal }: { children: React.ReactNode; modal: React.ReactNode }) {
  // Middleware sudah menjamin user login; requireUser() hanya fallback aman.
  const user = await requireUser();
  // Latar pilihan pengguna (Pengaturan > Tampilan).
  const look = await prisma.user.findUnique({ where: { id: user.id }, select: { backgroundPreset: true, backgroundKey: true, appearanceVersion: true } });
  const bgPreset = isBackgroundPreset(look?.backgroundPreset) ? look!.backgroundPreset : DEFAULT_BACKGROUND;
  const bgImage = bgPreset === "foto" && look?.backgroundKey ? userImageUrl("background", look.appearanceVersion) : null;

  const mini = (await cookies()).get(SIDEBAR_COOKIE)?.value !== SIDEBAR_FULL;

  // Permission diambil SEKALI di sini (satu query) lalu dipakai untuk
  // menyaring menu. Komponen Sidebar menerima hasil yang sudah bersih,
  // sehingga daftar menu tidak pernah berbeda-beda antar komponen.
  const permissions = await getUserPermissions(user.id);
  const sections = filterNavSections(NAV_SECTIONS, permissions, { aiEnabled: isAiEnabled(), isNotary: user.role === "NOTARY" });

  return (
    <div className="app-frame flex min-h-screen bg-canvas lg:h-screen lg:overflow-hidden">
      <GlassBackdrop preset={bgPreset as never} imageUrl={bgImage} />
      <GlassPointer />
      <script dangerouslySetInnerHTML={{ __html: WELCOME_PENDING_SCRIPT }} />
      <WelcomeOverlay name={user.name ?? "Pengguna"} subtitle={user.role === "NOTARY" ? "Notaris & PPAT" : "Staf Kantor Notaris"} />
      <Suspense>
        <NavigationProgress />
      </Suspense>
      <SessionWatcher />
      <Sidebar sections={sections} defaultMini={mini} />
      <div className="flex min-w-0 flex-1 flex-col lg:overflow-hidden">
        <TopBar />
        <main className="flex-1 p-4 pb-24 sm:p-6 lg:overflow-y-auto lg:pb-6">
          <PageTransition>{children}</PageTransition>
        </main>
        <Suspense>
          <TrashUndoBar />
        </Suspense>
      </div>
      <RouteModal>{modal}</RouteModal>
      <Toaster />
      <RowLinks />
      <KeepInputs />
    </div>
  );
}
