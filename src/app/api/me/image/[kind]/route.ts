import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getFileStorage } from "@/lib/storage";

export const dynamic = "force-dynamic";

/** Foto profil / latar milik user yang sedang login: diarahkan ke URL storage bertanda tangan. */
export async function GET(_req: Request, { params }: { params: Promise<{ kind: string }> }) {
  const { kind } = await params;
  if (kind !== "avatar" && kind !== "background") return NextResponse.json({ error: "Tidak dikenal." }, { status: 404 });
  const session = await getServerSession(authOptions);
  if (!session?.user || session.user.kind === "client") return NextResponse.json({ error: "Harus login." }, { status: 401 });
  const row = await prisma.user.findUnique({ where: { id: session.user.id }, select: { avatarKey: true, backgroundKey: true } });
  const key = kind === "avatar" ? row?.avatarKey : row?.backgroundKey;
  if (!key) return NextResponse.json({ error: "Belum ada." }, { status: 404 });
  const url = await getFileStorage().getSignedUrl(key, 3600, { contentType: "image/jpeg" });
  return NextResponse.redirect(url, { status: 302, headers: { "cache-control": "private, max-age=600" } });
}
