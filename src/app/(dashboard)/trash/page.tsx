import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/session";
import { isNotary, TRASH_TYPE_LABEL, isTrashType } from "@/lib/trash";
import { TrashList, type TrashGroupView } from "@/components/trash/TrashList";
import { getT } from "@/lib/i18n/server";

export const dynamic = "force-dynamic";

/** Tempat Sampah: data yang dihapus, bisa dipulihkan; hapus permanen hanya Notaris. */
export default async function TrashPage() {
  const user = await requireUser();
  const { tp } = await getT();
  const notary = await isNotary(user.id);
  const items = await prisma.trashItem.findMany({ orderBy: { trashedAt: "desc" }, take: 2000 });
  const byGroup = new Map<string, typeof items>();
  for (const i of items) byGroup.set(i.groupId, [...(byGroup.get(i.groupId) ?? []), i]);
  const userIds = [...new Set(items.map((i) => i.trashedById).filter(Boolean))] as string[];
  const users = await prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true } });
  const nameOf = new Map(users.map((u) => [u.id, u.name]));

  const groups: TrashGroupView[] = [...byGroup.entries()].map(([groupId, rows]) => {
    const root = rows.find((r) => r.isRoot) ?? rows[0]!;
    const extra: Record<string, number> = {};
    for (const r of rows) if (r !== root && isTrashType(r.entityType)) extra[TRASH_TYPE_LABEL[r.entityType]] = (extra[TRASH_TYPE_LABEL[r.entityType]] ?? 0) + 1;
    return {
      groupId,
      type: isTrashType(root.entityType) ? TRASH_TYPE_LABEL[root.entityType] : root.entityType,
      label: root.label,
      detail: root.detail,
      extra,
      trashedAt: root.trashedAt.toISOString(),
      by: root.trashedById ? (nameOf.get(root.trashedById) ?? null) : null
    };
  });

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-extrabold tracking-tight text-foreground">{tp("Tempat Sampah")}</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {notary
            ? tp("Data yang dihapus tim. Pulihkan bila salah hapus, atau hapus permanen (tidak bisa dibatalkan).")
            : tp("Data yang dihapus tim. Pulihkan bila salah hapus. Hapus permanen hanya bisa dilakukan Notaris.")}{" "}
          {tp("Isi Tempat Sampah terhapus permanen otomatis setelah 30 hari.")}
        </p>
      </div>
      <TrashList groups={groups} canPurge={notary} />
    </div>
  );
}
