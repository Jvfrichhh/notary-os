-- Data Perseroan / badan usaha klien.
CREATE TABLE IF NOT EXISTS "companies" (
  "id" TEXT NOT NULL,
  "jenis" TEXT NOT NULL DEFAULT 'PT',
  "nama" TEXT NOT NULL,
  "kedudukan" TEXT,
  "alamat" TEXT,
  "npwp" TEXT,
  "nib" TEXT,
  "aktaPendirian" TEXT,
  "aktaPerubahan" TEXT,
  "modalDasar" DECIMAL(20,2),
  "modalDisetor" DECIMAL(20,2),
  "nilaiNominal" DECIMAL(20,2),
  "pemegangSaham" JSONB NOT NULL DEFAULT '[]',
  "pengurus" JSONB NOT NULL DEFAULT '[]',
  "notes" TEXT,
  "clientId" TEXT,
  "recordStatus" "RecordStatus" NOT NULL DEFAULT 'ACTIVE',
  "createdById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "companies_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "companies_nama_idx" ON "companies"("nama");
CREATE INDEX IF NOT EXISTS "companies_clientId_idx" ON "companies"("clientId");
ALTER TABLE "companies" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "jobs" ADD COLUMN IF NOT EXISTS "companyId" TEXT;
DO $$ BEGIN
  ALTER TABLE "jobs" ADD CONSTRAINT "jobs_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
CREATE INDEX IF NOT EXISTS "jobs_companyId_idx" ON "jobs"("companyId");
