-- Impor Data Lama: catatan batch (untuk membatalkan satu kali impor).
CREATE TABLE IF NOT EXISTS "legacy_imports" (
  "id" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "items" JSONB NOT NULL DEFAULT '[]',
  "count" INTEGER NOT NULL DEFAULT 0,
  "createdById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "undoneAt" TIMESTAMP(3),
  CONSTRAINT "legacy_imports_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "legacy_imports_createdAt_idx" ON "legacy_imports"("createdAt");
ALTER TABLE "legacy_imports" ENABLE ROW LEVEL SECURITY;
