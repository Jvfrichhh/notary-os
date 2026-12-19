-- 1) Izin default staf diperluas supaya staf bisa menjalankan alur harian:
--    klien & pekerjaan baru, draft akta & arsip (termasuk Impor Data Lama),
--    lihat repertorium, legalisasi & waarmerking. Pengesahan akta (butuh
--    edit_repertorium), keuangan, wasiat dan hapus tetap khusus Notaris.
--    Hanya MENAMBAH; izin yang sudah dicabut/ditambah Notaris tidak disentuh.
INSERT INTO "role_permissions" ("roleId", "permissionId")
SELECT r."id", p."id"
FROM "roles" r
JOIN "permissions" p ON p."key" IN (
  'create_clients', 'edit_clients', 'create_jobs',
  'view_minuta', 'edit_minuta', 'view_repertorium',
  'view_legalisasi', 'edit_legalisasi', 'view_waarmerking', 'edit_waarmerking'
)
WHERE r."name" = 'STAFF'
ON CONFLICT DO NOTHING;

-- 2) Tenggat standar (hari kalender) per jenis layanan untuk pekerjaan baru.
ALTER TABLE "service_types" ADD COLUMN IF NOT EXISTS "defaultDeadlineDays" INTEGER;
