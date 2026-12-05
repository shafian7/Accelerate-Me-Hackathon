-- ProfitLens schema. Run once in Supabase: SQL Editor → New query → paste → Run.
-- Safe to re-run. Every row and file belongs to one signed-in user; row-level
-- security means the publishable key can only ever reach that user's own data.

-- One workspace per account: settings, uploads, datasets, saved mappings (JSON document).
create table if not exists public.workspaces (
  owner uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  doc jsonb not null default '{}'::jsonb,
  version integer not null default 0, -- optimistic locking: concurrent saves never overwrite each other
  updated_at timestamptz not null default now()
);

alter table public.workspaces enable row level security;

-- Signed-in users may use the table (row-level security below still limits them to their own row).
-- Newer Supabase projects don't grant this automatically. Signed-out visitors get nothing.
grant select, insert, update, delete on public.workspaces to authenticated;
revoke all on public.workspaces from anon;

drop policy if exists "workspaces: owner only" on public.workspaces;
create policy "workspaces: owner only" on public.workspaces
  for all to authenticated
  using ((select auth.uid()) = owner)
  with check ((select auth.uid()) = owner);

-- Raw CSVs and imported records live in a private bucket, one folder per user:
--   <user id>/raw/<upload id>.csv
--   <user id>/records/<dataset id>.json.gz
insert into storage.buckets (id, name, public, file_size_limit)
values ('profitlens', 'profitlens', false, 52428800)
on conflict (id) do nothing;

drop policy if exists "profitlens files: owner read" on storage.objects;
create policy "profitlens files: owner read" on storage.objects
  for select to authenticated
  using (bucket_id = 'profitlens' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists "profitlens files: owner insert" on storage.objects;
create policy "profitlens files: owner insert" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'profitlens' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists "profitlens files: owner update" on storage.objects;
create policy "profitlens files: owner update" on storage.objects
  for update to authenticated
  using (bucket_id = 'profitlens' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'profitlens' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists "profitlens files: owner delete" on storage.objects;
create policy "profitlens files: owner delete" on storage.objects
  for delete to authenticated
  using (bucket_id = 'profitlens' and (storage.foldername(name))[1] = (select auth.uid())::text);
