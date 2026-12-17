-- Paid plans through Stripe (Managed Payments). Needs 0002_credits.sql.
-- Stripe is the source of truth: the `billing` Edge Function reads the subscription from Stripe and passes it to
-- apply_subscription(), which can run any number of times, in any order, without granting credits twice.
-- Subscribers' credits refill when a paid billing period starts, not on the 1st.
-- Run once in Supabase → SQL Editor. Safe to re-run.

create table if not exists public.billing_accounts (
  user_id              uuid primary key references auth.users (id) on delete cascade,
  customer_id          text unique,
  subscription_id      text,                          -- null = no subscription right now
  plan                 text references public.credit_plans (id),
  status               text,
  period_start         timestamptz,                   -- last period that was paid for
  period_end           timestamptz,
  cancel_at_period_end boolean not null default false,
  granted              numeric(12,4) not null default 0, -- credits already given for that period
  updated_at           timestamptz not null default now()
);
alter table public.billing_accounts enable row level security;
drop policy if exists "billing: owner reads" on public.billing_accounts;
create policy "billing: owner reads" on public.billing_accounts for select to authenticated using ((select auth.uid()) = user_id);

-- Same as in 0002, except that subscribers are skipped: apply_subscription() refills them.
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
  elsif a.period_start < this_month
    and not exists (select 1 from public.billing_accounts b where b.user_id = p_user and b.subscription_id is not null) then
    select monthly_credits into amt from public.credit_plans where id = a.plan;
    update public.credit_accounts set monthly_balance = amt, period_start = this_month, updated_at = now()
    where user_id = p_user returning * into a;
    insert into public.credit_ledger (user_id, kind, credits, note) values (p_user, 'monthly_grant', amt, a.plan);
  end if;
  return a;
end $$;

-- Brings one account in line with its Stripe subscription. p_paid = the latest invoice is paid.
create or replace function public.apply_subscription(
  p_user uuid, p_subscription text, p_plan text, p_status text,
  p_start timestamptz, p_end timestamptz, p_cancel boolean, p_paid boolean)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  b public.billing_accounts;
  amt numeric; add_credits numeric := 0; new_period boolean;
begin
  perform public.refresh_credits(p_user);   -- creates the credit account if needed and locks it
  insert into public.billing_accounts (user_id) values (p_user) on conflict (user_id) do nothing;
  select * into b from public.billing_accounts where user_id = p_user for update;

  -- no subscription, or it has ended: back to Free, keeping at most the free allowance (extra credits stay)
  if p_subscription is null or p_status not in ('active', 'trialing', 'past_due') then
    if b.subscription_id is not null then
      select monthly_credits into amt from public.credit_plans where id = 'free';
      update public.credit_accounts
         set plan = 'free', monthly_balance = least(monthly_balance, amt),
             period_start = date_trunc('month', now())::date, updated_at = now()
       where user_id = p_user;
      update public.billing_accounts
         set subscription_id = null, plan = null, status = coalesce(p_status, 'canceled'), period_start = null, period_end = null,
             cancel_at_period_end = false, granted = 0, updated_at = now()
       where user_id = p_user;
    end if;
    return;
  end if;

  -- an answer older than what we already have
  if b.subscription_id = p_subscription and p_start < b.period_start then return; end if;

  -- not paid (yet): remember the status, give nothing
  if not p_paid or p_status = 'past_due' then
    if b.subscription_id = p_subscription then
      update public.billing_accounts set status = p_status, cancel_at_period_end = p_cancel, updated_at = now() where user_id = p_user;
    end if;
    return;
  end if;

  select monthly_credits into amt from public.credit_plans where id = p_plan;
  if amt is null then raise exception 'no plan %', p_plan; end if;
  new_period := b.subscription_id is distinct from p_subscription or b.period_start is null or p_start > b.period_start;
  if new_period then
    update public.credit_accounts set monthly_balance = amt where user_id = p_user;
    add_credits := amt;
  elsif amt > b.granted then   -- upgrade inside a period: add the difference, once
    add_credits := amt - b.granted;
    update public.credit_accounts set monthly_balance = monthly_balance + add_credits where user_id = p_user;
  end if;
  update public.credit_accounts set plan = p_plan, period_start = date_trunc('month', now())::date, updated_at = now() where user_id = p_user;
  if add_credits > 0 then
    insert into public.credit_ledger (user_id, kind, credits, note) values (p_user, 'monthly_grant', add_credits, p_plan || ' (Stripe)');
  end if;
  update public.billing_accounts
     set subscription_id = p_subscription, plan = p_plan, status = p_status, period_start = p_start, period_end = p_end,
         cancel_at_period_end = p_cancel, granted = case when new_period then amt else greatest(granted, amt) end, updated_at = now()
   where user_id = p_user;
end $$;
revoke all on function public.apply_subscription(uuid, text, text, text, timestamptz, timestamptz, boolean, boolean) from public, anon, authenticated;
grant execute on function public.apply_subscription(uuid, text, text, text, timestamptz, timestamptz, boolean, boolean) to service_role;
grant select, insert, update on public.billing_accounts to service_role;

-- The signed-in person's balance, now with their subscription.
create or replace function public.my_credits()
returns json
language plpgsql security definer set search_path = '' as $$
declare a public.credit_accounts; p public.credit_plans; b public.billing_accounts;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  a := public.refresh_credits(auth.uid());
  select * into p from public.credit_plans where id = a.plan;
  select * into b from public.billing_accounts where user_id = auth.uid() and subscription_id is not null;
  return json_build_object(
    'plan', a.plan, 'plan_name', p.name, 'allowance', p.monthly_credits,
    'monthly', a.monthly_balance, 'extra', a.extra_balance, 'total', a.monthly_balance + a.extra_balance,
    'resets_on', coalesce(b.period_end::date, (a.period_start + interval '1 month')::date),
    'subscription', case when b.subscription_id is null then null
      else json_build_object('status', b.status, 'ends', b.cancel_at_period_end) end);
end $$;
revoke all on function public.my_credits() from public, anon;
grant execute on function public.my_credits() to authenticated;
