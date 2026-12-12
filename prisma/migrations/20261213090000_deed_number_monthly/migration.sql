-- Nomor akta notaris berulang tiap bulan: nomor lama yang hanya angka ("15") dibakukan
-- menjadi "nomor/MM/YYYY" menurut tanggal akta (WIB), sama dengan akta dari draft.
UPDATE "deeds" d
SET "deedNumber" = (regexp_replace(d."deedNumber", '\D', '', 'g'))::int || '/' || to_char((d."deedDate" AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Jakarta', 'MM/YYYY')
WHERE d."deedNumber" ~ '^\s*\d+\s*$'
  AND NOT EXISTS (
    SELECT 1 FROM "deeds" x
    WHERE x."deedNumber" = (regexp_replace(d."deedNumber", '\D', '', 'g'))::int || '/' || to_char((d."deedDate" AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Jakarta', 'MM/YYYY')
  );
