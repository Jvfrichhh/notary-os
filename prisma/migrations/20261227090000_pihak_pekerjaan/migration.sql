-- Satu pekerjaan bisa melibatkan beberapa klien. Hanya menambah; data lama tidak diubah.
ALTER TABLE "jobs" ADD COLUMN IF NOT EXISTS "clientRole" TEXT;

CREATE TABLE IF NOT EXISTS "job_parties" (
  "id" TEXT NOT NULL,
  "jobId" TEXT NOT NULL,
  "clientId" TEXT NOT NULL,
  "role" TEXT,
  "portalAccess" BOOLEAN NOT NULL DEFAULT false,
  "createdById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "job_parties_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "job_parties_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "jobs"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "job_parties_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "clients"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "job_parties_jobId_clientId_key" ON "job_parties"("jobId", "clientId");
CREATE INDEX IF NOT EXISTS "job_parties_clientId_idx" ON "job_parties"("clientId");
ALTER TABLE "job_parties" ENABLE ROW LEVEL SECURITY;

-- PMPJ per pengguna jasa dalam satu pekerjaan (sebelumnya satu per pekerjaan).
DROP INDEX IF EXISTS "pmpj_checks_jobId_key";
CREATE UNIQUE INDEX IF NOT EXISTS "pmpj_checks_jobId_clientId_key" ON "pmpj_checks"("jobId", "clientId");
