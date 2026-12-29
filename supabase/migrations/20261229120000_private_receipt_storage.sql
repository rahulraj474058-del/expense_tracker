-- PocketTrack Preview: private original receipt storage.
-- Run this migration only in the Preview Supabase project (zsnubazyfimlltctopme).

alter table public.expenses
  add column if not exists receipt_path text;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'receipt-images',
  'receipt-images',
  false,
  12582912,
  array['image/jpeg','image/png','image/webp','image/heic','image/heif']
)
on conflict (id) do update
set public = false,
    file_size_limit = 12582912,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Users can view their own receipt images" on storage.objects;
create policy "Users can view their own receipt images"
on storage.objects for select
to authenticated
using (
  bucket_id = 'receipt-images'
  and (storage.foldername(name))[1] = auth.uid()::text
);

drop policy if exists "Users can upload their own receipt images" on storage.objects;
create policy "Users can upload their own receipt images"
on storage.objects for insert
to authenticated
with check (
  bucket_id = 'receipt-images'
  and (storage.foldername(name))[1] = auth.uid()::text
);

drop policy if exists "Users can update their own receipt images" on storage.objects;
create policy "Users can update their own receipt images"
on storage.objects for update
to authenticated
using (
  bucket_id = 'receipt-images'
  and (storage.foldername(name))[1] = auth.uid()::text
)
with check (
  bucket_id = 'receipt-images'
  and (storage.foldername(name))[1] = auth.uid()::text
);

drop policy if exists "Users can delete their own receipt images" on storage.objects;
create policy "Users can delete their own receipt images"
on storage.objects for delete
to authenticated
using (
  bucket_id = 'receipt-images'
  and (storage.foldername(name))[1] = auth.uid()::text
);
