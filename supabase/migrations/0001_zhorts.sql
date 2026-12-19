-- Zhorts: accounts, cloud projects, media storage and AI usage limits.
-- Run once in Supabase → SQL Editor (or `supabase db push`). Safe to re-run.

-- ---------------------------------------------------------------- projects
create table if not exists public.projects (
  id          text primary key,
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name        text not null default 'Untitled',
  data        jsonb not null,
  thumb       text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists projects_user_updated on public.projects (user_id, updated_at desc);

alter table public.projects enable row level security;

drop policy if exists "projects: owner reads"   on public.projects;
drop policy if exists "projects: owner inserts" on public.projects;
drop policy if exists "projects: owner updates" on public.projects;
drop policy if exists "projects: owner deletes" on public.projects;
create policy "projects: owner reads"   on public.projects for select to authenticated using ((select auth.uid()) = user_id);
create policy "projects: owner inserts" on public.projects for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "projects: owner updates" on public.projects for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "projects: owner deletes" on public.projects for delete to authenticated using ((select auth.uid()) = user_id);

-- ---------------------------------------------------------------- media (private bucket, one folder per user)
insert into storage.buckets (id, name, public, file_size_limit)
values ('media', 'media', false, 1073741824) -- 1 GB per file (the project's global limit in Storage settings must allow it too)
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit;

drop policy if exists "media: owner reads"   on storage.objects;
drop policy if exists "media: owner uploads" on storage.objects;
drop policy if exists "media: owner updates" on storage.objects;
drop policy if exists "media: owner deletes" on storage.objects;
create policy "media: owner reads"   on storage.objects for select to authenticated using (bucket_id = 'media' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "media: owner uploads" on storage.objects for insert to authenticated with check (bucket_id = 'media' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "media: owner updates" on storage.objects for update to authenticated using (bucket_id = 'media' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "media: owner deletes" on storage.objects for delete to authenticated using (bucket_id = 'media' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- AI usage is billed in credits: see 0002_credits.sql
