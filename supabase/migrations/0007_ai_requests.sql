-- Every AI request the app sends has a number. Its answer is kept here for a day, so that a request sent again after a lost
-- connection gets the answer that was already made, and is charged once. Used only by the `ai` Edge Function.
-- Run once in Supabase → SQL Editor, before deploying the function. Safe to run again.
create table if not exists public.ai_requests (
  user_id    uuid not null references auth.users (id) on delete cascade,
  id         uuid not null,
  created_at timestamptz not null default now(),
  status     int,
  answer     jsonb,              -- null while it is being made
  primary key (user_id, id)
);
create index if not exists ai_requests_created on public.ai_requests (created_at);
alter table public.ai_requests enable row level security;   -- no policies: nobody but the server reads or writes it
revoke all on table public.ai_requests from public, anon, authenticated;
grant select, insert, update, delete on table public.ai_requests to service_role;
