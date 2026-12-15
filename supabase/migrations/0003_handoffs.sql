-- Zhorts: hand-off links. An owner picks some of their projects and gets a link; whoever opens the link while signed in
-- may copy those projects (and their footage) into their own account. The owner's projects are never changed.
-- Run once in Supabase → SQL Editor (or `supabase db push`). Safe to re-run.

create table if not exists public.handoffs (
  id          text primary key default replace(gen_random_uuid()::text, '-', ''),  -- the secret part of the link
  owner       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  label       text not null default '',
  project_ids text[] not null,
  media_ids   text[] not null default '{}',
  created_at  timestamptz not null default now()
);
alter table public.handoffs enable row level security;
drop policy if exists "handoffs: owner reads"   on public.handoffs;
drop policy if exists "handoffs: owner inserts" on public.handoffs;
drop policy if exists "handoffs: owner deletes" on public.handoffs;
create policy "handoffs: owner reads"   on public.handoffs for select to authenticated using ((select auth.uid()) = owner);
create policy "handoffs: owner inserts" on public.handoffs for insert to authenticated with check ((select auth.uid()) = owner);
create policy "handoffs: owner deletes" on public.handoffs for delete to authenticated using ((select auth.uid()) = owner);

-- who has opened which link (written only by handoff_open below)
create table if not exists public.handoff_claims (
  handoff_id text not null references public.handoffs (id) on delete cascade,
  user_id    uuid not null references auth.users (id) on delete cascade,
  claimed_at timestamptz not null default now(),
  primary key (handoff_id, user_id)
);
alter table public.handoff_claims enable row level security;
drop policy if exists "handoff_claims: own rows" on public.handoff_claims;
create policy "handoff_claims: own rows" on public.handoff_claims for select to authenticated using ((select auth.uid()) = user_id);

-- Open a link: remembers that this person may read its footage and returns the projects to copy (without the owner's chat).
create or replace function public.handoff_open(link text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  h public.handoffs;
  result jsonb;
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  select * into h from public.handoffs where id = link;
  if not found then return null; end if;
  insert into public.handoff_claims (handoff_id, user_id) values (h.id, auth.uid()) on conflict do nothing;
  select jsonb_build_object(
           'label', h.label, 'owner', h.owner, 'mine', h.owner = auth.uid(),
           'projects', coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'thumb', p.thumb, 'data', p.data - 'chat') order by p.name), '[]'::jsonb))
    into result
    from public.projects p
   where p.user_id = h.owner and p.id = any (h.project_ids);
  return result;
end $$;
revoke all on function public.handoff_open(text) from public, anon;
grant execute on function public.handoff_open(text) to authenticated;

-- May the signed-in person read this file of someone else's? Only if it belongs to a link they opened.
create or replace function public.handoff_can_read(folder text, file text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.handoff_claims c join public.handoffs h on h.id = c.handoff_id
     where c.user_id = auth.uid() and h.owner::text = folder and file = any (h.media_ids));
$$;
revoke all on function public.handoff_can_read(text, text) from public, anon;
grant execute on function public.handoff_can_read(text, text) to authenticated;

drop policy if exists "media: handed-off reads" on storage.objects;
create policy "media: handed-off reads" on storage.objects for select to authenticated
  using (bucket_id = 'media' and public.handoff_can_read((storage.foldername(name))[1], storage.filename(name)));
