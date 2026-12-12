-- Tempat Sampah: hapus -> bisa dipulihkan; hapus permanen hanya Notaris.
ALTER TABLE "appointments" ADD COLUMN IF NOT EXISTS "recordStatus" "RecordStatus" NOT NULL DEFAULT 'ACTIVE';

CREATE TABLE IF NOT EXISTS "trash_items" (
  "id" TEXT NOT NULL,
  "groupId" TEXT NOT NULL,
  "entityType" TEXT NOT NULL,
  "entityId" TEXT NOT NULL,
  "label" TEXT NOT NULL,
  "detail" TEXT,
  "prevStatus" TEXT NOT NULL,
  "isRoot" BOOLEAN NOT NULL DEFAULT false,
  "trashedById" TEXT,
  "trashedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "trash_items_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "trash_items_entityType_entityId_key" ON "trash_items"("entityType", "entityId");
CREATE INDEX IF NOT EXISTS "trash_items_groupId_idx" ON "trash_items"("groupId");
CREATE INDEX IF NOT EXISTS "trash_items_trashedAt_idx" ON "trash_items"("trashedAt");
ALTER TABLE "trash_items" ENABLE ROW LEVEL SECURITY;
