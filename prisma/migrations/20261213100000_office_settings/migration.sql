-- Pengaturan kantor (mis. Notaris Pengganti saat cuti).
CREATE TABLE IF NOT EXISTS "office_settings" (
  "key" TEXT NOT NULL,
  "value" JSONB NOT NULL,
  "updatedById" TEXT,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "office_settings_pkey" PRIMARY KEY ("key")
);
ALTER TABLE "office_settings" ENABLE ROW LEVEL SECURITY;
