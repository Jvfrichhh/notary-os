-- Penyesuaian aturan 2026. Hanya MENAMBAH kolom/tabel; data lama tidak diubah.

-- 1) Identitas klien sesuai Permenkum 10/2026 Pasal 7 (PMPJ Notaris).
ALTER TABLE "clients" ADD COLUMN IF NOT EXISTS "birthPlace" TEXT;
ALTER TABLE "clients" ADD COLUMN IF NOT EXISTS "birthDate" TIMESTAMP(3);
ALTER TABLE "clients" ADD COLUMN IF NOT EXISTS "nationality" TEXT;
ALTER TABLE "clients" ADD COLUMN IF NOT EXISTS "currentAddress" TEXT;
ALTER TABLE "clients" ADD COLUMN IF NOT EXISTS "businessField" TEXT;
ALTER TABLE "clients" ADD COLUMN IF NOT EXISTS "businessLicense" TEXT;

-- 2) Pemeriksaan PMPJ per pekerjaan (transaksi), bukan hanya per klien.
CREATE TABLE IF NOT EXISTS "pmpj_checks" (
  "id" TEXT NOT NULL,
  "jobId" TEXT NOT NULL,
  "clientId" TEXT NOT NULL,
  "sourceOfFunds" TEXT,
  "sourceOfWealth" TEXT,
  "transactionPurpose" TEXT,
  "transactionValue" DECIMAL(18,2),
  "actingFor" TEXT NOT NULL DEFAULT 'SENDIRI',
  "beneficialOwner" TEXT,
  "beneficialOwnerId" TEXT,
  "isPep" BOOLEAN NOT NULL DEFAULT false,
  "riskProfile" INTEGER,
  "riskBusiness" INTEGER,
  "riskCountry" INTEGER,
  "riskProduct" INTEGER,
  "riskLevel" TEXT,
  "metAt" TIMESTAMP(3),
  "metPlace" TEXT,
  "screenedAt" TIMESTAMP(3),
  "screeningClear" BOOLEAN,
  "analysis" TEXT,
  "completedAt" TIMESTAMP(3),
  "completedById" TEXT,
  "approvedAt" TIMESTAMP(3),
  "approvedById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "pmpj_checks_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "pmpj_checks_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "jobs"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "pmpj_checks_jobId_key" ON "pmpj_checks"("jobId");
CREATE INDEX IF NOT EXISTS "pmpj_checks_clientId_idx" ON "pmpj_checks"("clientId");
ALTER TABLE "pmpj_checks" ENABLE ROW LEVEL SECURITY;

-- 3) Daftar periksa saat penandatanganan (dibacakan, saksi, tanda tangan & paraf, sidik jari).
ALTER TABLE "deeds" ADD COLUMN IF NOT EXISTS "signingChecks" JSONB;
ALTER TABLE "ppat_deeds" ADD COLUMN IF NOT EXISTS "signingChecks" JSONB;

-- 4) Masa berlaku SKMHT (UUHT Pasal 15 & Permen ATR 22/2017): 1_BULAN / 3_BULAN / POKOK.
ALTER TABLE "ppat_deeds" ADD COLUMN IF NOT EXISTS "skmhtTerm" TEXT;

-- 5) Salinan/grosse/kutipan: diberikan kepada siapa, kapan, atas dasar apa (UUJN Pasal 54-55).
ALTER TABLE "salinan" ADD COLUMN IF NOT EXISTS "basis" TEXT;
ALTER TABLE "grosse" ADD COLUMN IF NOT EXISTS "recipient" TEXT;
ALTER TABLE "grosse" ADD COLUMN IF NOT EXISTS "issuedAt" TIMESTAMP(3);
ALTER TABLE "grosse" ADD COLUMN IF NOT EXISTS "basis" TEXT;
ALTER TABLE "kutipan" ADD COLUMN IF NOT EXISTS "recipient" TEXT;
ALTER TABLE "kutipan" ADD COLUMN IF NOT EXISTS "issuedAt" TIMESTAMP(3);
ALTER TABLE "kutipan" ADD COLUMN IF NOT EXISTS "basis" TEXT;

-- 6) Data Perseroan: laporan tahunan terakhir & pengkinian pemilik manfaat.
ALTER TABLE "companies" ADD COLUMN IF NOT EXISTS "annualReportYear" INTEGER;
ALTER TABLE "companies" ADD COLUMN IF NOT EXISTS "beneficialOwnerReportedAt" TIMESTAMP(3);
