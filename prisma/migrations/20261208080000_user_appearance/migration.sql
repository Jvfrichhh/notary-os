-- Tampilan pribadi pengguna: foto profil & latar aplikasi.
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "avatarKey" TEXT;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "backgroundKey" TEXT;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "backgroundPreset" TEXT;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "appearanceVersion" INTEGER NOT NULL DEFAULT 0;
