-- Zhorts credits. Every AI edit costs its real API price × CREDIT_MARGIN (10), in credits:
-- 1 credit = $0.01 to the user = $0.001 of API cost.
-- Monthly credits come from the plan and reset each month; extra credits (grants, later purchases) never expire.
-- Only the `ai` Edge Function (service role) can spend credits; people can only read their own.
-- Run once in Supabase → SQL Editor. Safe to re-run.

-- the old flat daily limit is replaced by credits
drop function if exists public.bump_ai_usage();
drop function if exists public.bump_ai_usage(uuid);
drop table if exists public.ai_usage;

-- ---------------------------------------------------------------- plans
create table if not exists public.credit_plans (
  id              text primary key,
  name            text not null,
  monthly_credits numeric(12,4) not null,
  price_usd       numeric(8,2)
);
insert into public.credit_plans (id, name, monthly_credits, price_usd) values
  ('free',    'Free',    100,  0),
  ('creator', 'Creator', 1500, 15),   -- based on the yearly price ($15/mo), so the margin is ≥10× either way
  ('pro',     'Pro',     3100, 31)
on conflict (id) do update set name = excluded.name, monthly_credits = excluded.monthly_credits, price_usd = excluded.price_usd;
alter table public.credit_plans enable row level security;
drop policy if exists "plans: anyone reads" on public.credit_plans;
create policy "plans: anyone reads" on public.credit_plans for select to anon, authenticated using (true);

-- ---------------------------------------------------------------- balances
create table if not exists public.credit_accounts (
  user_id         uuid primary key references auth.users (id) on delete cascade,
  plan            text not null default 'free' references public.credit_plans (id),
  monthly_balance numeric(12,4) not null default 0,
  extra_balance   numeric(12,4) not null default 0,
  period_start    date not null default date_trunc('month', now())::date,
  updated_at      timestamptz not null default now()
);
alter table public.credit_accounts enable row level security;
drop policy if exists "credits: owner reads" on public.credit_accounts;
create policy "credits: owner reads" on public.credit_accounts for select to authenticated using ((select auth.uid()) = user_id);

-- ---------------------------------------------------------------- history
create table if not exists public.credit_ledger (
  id            bigint generated always as identity primary key,
  user_id       uuid not null references auth.users (id) on delete cascade,
  created_at    timestamptz not null default now(),
  kind          text not null check (kind in ('hold', 'spend', 'monthly_grant', 'grant')),
  credits       numeric(12,4) not null,          -- negative = spent
  from_monthly  numeric(12,4) not null default 0,
  from_extra    numeric(12,4) not null default 0,
  provider      text,
  model         text,
  input_tokens  int,
  cached_tokens int,
  output_tokens int,
  api_cost_usd  numeric(14,8),
  note          text
);
create index if not exists credit_ledger_user_time on public.credit_ledger (user_id, created_at desc);
alter table public.credit_ledger enable row level security;
drop policy if exists "ledger: owner reads" on public.credit_ledger;
create policy "ledger: owner reads" on public.credit_ledger for select to authenticated using ((select auth.uid()) = user_id);

-- ---------------------------------------------------------------- internals (service role only)
-- Creates the account on first use and refills monthly credits when a new month starts. Locks the row.
create or replace function public.refresh_credits(p_user uuid)
returns public.credit_accounts
language plpgsql security definer set search_path = '' as $$
declare
  a public.credit_accounts;
  this_month date := date_trunc('month', now())::date;
  amt numeric;
begin
  select * into a from public.credit_accounts where user_id = p_user for update;
  if not found then
    select monthly_credits into amt from public.credit_plans where id = 'free';
    insert into public.credit_accounts (user_id, plan, monthly_balance, period_start)
    values (p_user, 'free', amt, this_month) on conflict (user_id) do nothing;
    if found then
      insert into public.credit_ledger (user_id, kind, credits, note) values (p_user, 'monthly_grant', amt, 'free');
    end if;
    select * into a from public.credit_accounts where user_id = p_user for update;
  elsif a.period_start < this_month then
    select monthly_credits into amt from public.credit_plans where id = a.plan;
    update public.credit_accounts set monthly_balance = amt, period_start = this_month, updated_at = now()
    where user_id = p_user returning * into a;
    insert into public.credit_ledger (user_id, kind, credits, note) values (p_user, 'monthly_grant', amt, a.plan);
  end if;
  return a;
end $$;

-- Puts up to p_estimate credits on hold before an AI call (monthly credits first).
-- Returns null when the balance is below p_min. Holding the whole remaining balance at most
-- stops parallel requests from overspending.
create or replace function public.hold_credits(p_user uuid, p_estimate numeric, p_min numeric default 0.5)
returns json
language plpgsql security definer set search_path = '' as $$
declare
  a public.credit_accounts;
  total numeric; held numeric; m numeric; e numeric; hid bigint;
begin
  a := public.refresh_credits(p_user);
  total := greatest(a.monthly_balance, 0) + greatest(a.extra_balance, 0);
  if total < p_min then
    return null;
  end if;
  held := least(p_estimate, total);
  m := least(held, greatest(a.monthly_balance, 0));
  e := held - m;
  update public.credit_accounts set monthly_balance = monthly_balance - m, extra_balance = extra_balance - e, updated_at = now() where user_id = p_user;
  insert into public.credit_ledger (user_id, kind, credits, from_monthly, from_extra) values (p_user, 'hold', -held, m, e) returning id into hid;
  return json_build_object('hold_id', hid, 'held', held);
end $$;

-- Turns a hold into the real charge: refunds what wasn't used, or takes the (small) overrun from extra credits.
create or replace function public.settle_credits(
  p_hold bigint, p_credits numeric, p_provider text default null, p_model text default null,
  p_input int default null, p_cached int default null, p_output int default null, p_cost numeric default null)
returns json
language plpgsql security definer set search_path = '' as $$
declare
  h public.credit_ledger;
  a public.credit_accounts;
  use_m numeric; use_e numeric;
begin
  select * into h from public.credit_ledger where id = p_hold and kind = 'hold' for update;
  if not found then raise exception 'unknown hold %', p_hold; end if;
  perform 1 from public.credit_accounts where user_id = h.user_id for update;
  use_m := least(p_credits, h.from_monthly);
  use_e := p_credits - use_m;
  update public.credit_accounts
     set monthly_balance = monthly_balance + (h.from_monthly - use_m),
         extra_balance   = extra_balance   + (h.from_extra - use_e),
         updated_at = now()
   where user_id = h.user_id returning * into a;
  if p_credits = 0 and p_provider is null then
    delete from public.credit_ledger where id = p_hold;   -- failed call: nothing charged, no history row
  else
    update public.credit_ledger
       set kind = 'spend', credits = -p_credits, from_monthly = use_m, from_extra = use_e,
           provider = p_provider, model = p_model, input_tokens = p_input, cached_tokens = p_cached,
           output_tokens = p_output, api_cost_usd = p_cost
     where id = p_hold;
  end if;
  return json_build_object('monthly', a.monthly_balance, 'extra', a.extra_balance, 'total', a.monthly_balance + a.extra_balance);
end $$;

-- For you, from the SQL editor: give someone extra credits or change their plan.
--   select public.admin_grant_credits('person@example.com', 500, 'welcome bonus');
--   select public.admin_set_plan('person@example.com', 'creator');
create or replace function public.admin_grant_credits(p_email text, p_credits numeric, p_note text default null)
returns json
language plpgsql security definer set search_path = '' as $$
declare uid uuid; a public.credit_accounts;
begin
  select id into uid from auth.users where lower(email) = lower(p_email);
  if uid is null then raise exception 'no user with email %', p_email; end if;
  perform public.refresh_credits(uid);
  update public.credit_accounts set extra_balance = extra_balance + p_credits, updated_at = now() where user_id = uid returning * into a;
  insert into public.credit_ledger (user_id, kind, credits, note) values (uid, 'grant', p_credits, p_note);
  return json_build_object('monthly', a.monthly_balance, 'extra', a.extra_balance);
end $$;

create or replace function public.admin_set_plan(p_email text, p_plan text)
returns json
language plpgsql security definer set search_path = '' as $$
declare uid uuid; amt numeric; a public.credit_accounts;
begin
  select id into uid from auth.users where lower(email) = lower(p_email);
  if uid is null then raise exception 'no user with email %', p_email; end if;
  select monthly_credits into amt from public.credit_plans where id = p_plan;
  if amt is null then raise exception 'no plan %', p_plan; end if;
  perform public.refresh_credits(uid);
  update public.credit_accounts set plan = p_plan, monthly_balance = amt, updated_at = now() where user_id = uid returning * into a;
  insert into public.credit_ledger (user_id, kind, credits, note) values (uid, 'monthly_grant', amt, p_plan);
  return json_build_object('plan', a.plan, 'monthly', a.monthly_balance, 'extra', a.extra_balance);
end $$;

revoke all on function public.refresh_credits(uuid) from public, anon, authenticated;
revoke all on function public.hold_credits(uuid, numeric, numeric) from public, anon, authenticated;
revoke all on function public.settle_credits(bigint, numeric, text, text, int, int, int, numeric) from public, anon, authenticated;
revoke all on function public.admin_grant_credits(text, numeric, text) from public, anon, authenticated;
revoke all on function public.admin_set_plan(text, text) from public, anon, authenticated;
grant execute on function public.refresh_credits(uuid) to service_role;
grant execute on function public.hold_credits(uuid, numeric, numeric) to service_role;
grant execute on function public.settle_credits(bigint, numeric, text, text, int, int, int, numeric) to service_role;

-- ---------------------------------------------------------------- for the app
-- The signed-in person's balance (creates the account / refills the month if needed).
create or replace function public.my_credits()
returns json
language plpgsql security definer set search_path = '' as $$
declare a public.credit_accounts; p public.credit_plans;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  a := public.refresh_credits(auth.uid());
  select * into p from public.credit_plans where id = a.plan;
  return json_build_object(
    'plan', a.plan, 'plan_name', p.name, 'allowance', p.monthly_credits,
    'monthly', a.monthly_balance, 'extra', a.extra_balance, 'total', a.monthly_balance + a.extra_balance,
    'resets_on', (a.period_start + interval '1 month')::date);
end $$;
revoke all on function public.my_credits() from public, anon;
grant execute on function public.my_credits() to authenticated;
