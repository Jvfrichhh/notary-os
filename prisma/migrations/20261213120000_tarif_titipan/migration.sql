-- Daftar Tarif per jenis layanan + Buku Titipan (uang titipan klien).
ALTER TABLE "service_types" ADD COLUMN IF NOT EXISTS "feeDefault" DECIMAL(20,2);
ALTER TABLE "service_types" ADD COLUMN IF NOT EXISTS "agencyFeeDefault" DECIMAL(20,2);
CREATE TABLE IF NOT EXISTS "titipan_entries" (
  "id" TEXT NOT NULL,
  "paymentId" TEXT NOT NULL,
  "direction" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "amount" DECIMAL(20,2) NOT NULL,
  "date" TIMESTAMP(3) NOT NULL,
  "reference" TEXT,
  "notes" TEXT,
  "createdById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "voidedAt" TIMESTAMP(3),
  "voidReason" TEXT,
  CONSTRAINT "titipan_entries_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "titipan_entries_paymentId_idx" ON "titipan_entries"("paymentId");
ALTER TABLE "titipan_entries" ENABLE ROW LEVEL SECURITY;
