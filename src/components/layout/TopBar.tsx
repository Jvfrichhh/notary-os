import { TopBarSearch } from "./TopBarSearch";
import { NotificationBell } from "./NotificationBell";
import { UserMenu } from "./UserMenu";
import { MobileMenuButton } from "./Sidebar";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { userImageUrl } from "@/lib/userAppearance";

export async function TopBar() {
  const session = await getServerSession(authOptions);
  const me = session?.user ? await prisma.user.findUnique({ where: { id: session.user.id }, select: { avatarKey: true, appearanceVersion: true } }) : null;
  const avatarUrl = me?.avatarKey ? userImageUrl("avatar", me.appearanceVersion) : null;

  return (
    <header className="topbar-panel surface sticky top-0 z-30 flex h-16 shrink-0 items-center justify-between gap-2 rounded-none border-0 border-b border-border px-3 shadow-none sm:gap-3 sm:px-4 lg:static lg:px-8">
      <MobileMenuButton />
      <TopBarSearch />
      <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
        <NotificationBell />
        {session?.user && <UserMenu name={session.user.name ?? "User"} role={session.user.role} avatarUrl={avatarUrl} />}
      </div>
    </header>
  );
}
