-- Run this once in your Supabase project: SQL Editor → New Query → paste → Run
-- Run AFTER supabase-migration-scans-table.sql.
--
-- Adds private photo storage for signed-in users' saved scans ONLY.
-- Keeps `identification_cache` completely photo-free (privacy boundary).

-- 1. Store the storage object path (never a public URL or raw base64) on `scans`
alter table scans
  add column if not exists photo_path text;

-- 2. Create a PRIVATE Supabase Storage bucket for scan photos
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'scan-photos',
  'scan-photos',
  false,
  5242880, -- 5 MB ceiling per resized photo
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- 3. Storage RLS: authenticated users can read ONLY objects inside their own
--    `<auth.uid()>/...` folder (via short-lived signed URLs).
--    Uploads happen exclusively server-side through SUPABASE_SERVICE_KEY.
drop policy if exists "Users can read own scan photos" on storage.objects;

create policy "Users can read own scan photos"
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'scan-photos'
    and (storage.foldername(name))[1] = auth.uid()::text
  );
