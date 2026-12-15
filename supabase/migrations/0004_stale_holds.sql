-- Zhorts: give back credits that got stuck on hold.
-- The `ai` Edge Function holds credits before calling a model and settles them afterwards. If the function is
-- killed in between (time limit, crash, deploy), the hold is never settled and those credits would be lost.
-- Holds older than 15 minutes are refunded in full: automatically before each new hold for that person, and for
-- everyone by release_stale_holds() (run it from pg_cron, or by hand). It also stops balances going below zero.
-- Run once in Supabase → SQL Editor, after 0002_credits.sql. Safe to re-run.

-- Refund one person's stale holds. Returns the credits given back.
create or replace function public.release_stale_holds_for(p_user uuid, p_age interval default interval '15 minutes')
returns numeric
language plpgsql security definer set search_path = '' as $$
declare
  h record;
  total numeric := 0;
begin
  perform 1 from public.credit_accounts where user_id = p_user for update;
  for h in
    select id, from_monthly, from_extra from public.credit_ledger
     where user_id = p_user and kind = 'hold' and created_at < now() - p_age
     for update skip locked
  loop
    update public.credit_accounts
       set monthly_balance = monthly_balance + h.from_monthly,
           extra_balance   = extra_balance + h.from_extra,
           updated_at = now()
     where user_id = p_user;
    delete from public.credit_ledger where id = h.id;
    total := total + h.from_monthly + h.from_extra;
  end loop;
  return total;
end $$;

-- Refund every stale hold. Returns how many people got credits back.
create or replace function public.release_stale_holds(p_age interval default interval '15 minutes')
returns int
language plpgsql security definer set search_path = '' as $$
declare
  u uuid; n int := 0;
begin
  for u in select distinct user_id from public.credit_ledger where kind = 'hold' and created_at < now() - p_age loop
    if public.release_stale_holds_for(u, p_age) > 0 then n := n + 1; end if;
  end loop;
  return n;
end $$;

-- hold_credits, as in 0002, but first gives back this person's stale holds.
create or replace function public.hold_credits(p_user uuid, p_estimate numeric, p_min numeric default 0.5)
returns json
language plpgsql security definer set search_path = '' as $$
declare
  a public.credit_accounts;
  total numeric; held numeric; m numeric; e numeric; hid bigint;
begin
  a := public.refresh_credits(p_user);
  if public.release_stale_holds_for(p_user) > 0 then
    select * into a from public.credit_accounts where user_id = p_user for update;
  end if;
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

-- settle_credits, as in 0002, but an overrun is taken from monthly credits, then extra credits, and stops at zero
-- instead of going negative.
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
  select * into a from public.credit_accounts where user_id = h.user_id for update;
  -- monthly credits first (what was held from them, then what is left there), then extra credits the same way
  use_m := least(p_credits, h.from_monthly + greatest(a.monthly_balance, 0));
  use_e := least(p_credits - use_m, h.from_extra + greatest(a.extra_balance, 0));
  update public.credit_accounts
     set monthly_balance = monthly_balance + (h.from_monthly - use_m),
         extra_balance   = extra_balance   + (h.from_extra - use_e),
         updated_at = now()
   where user_id = h.user_id returning * into a;
  if p_credits = 0 and p_provider is null then
    delete from public.credit_ledger where id = p_hold;   -- failed call: nothing charged, no history row
  else
    update public.credit_ledger
       set kind = 'spend', credits = -(use_m + use_e), from_monthly = use_m, from_extra = use_e,
           provider = p_provider, model = p_model, input_tokens = p_input, cached_tokens = p_cached,
           output_tokens = p_output, api_cost_usd = p_cost,
           note = case when use_m + use_e < p_credits then 'capped at balance; full price ' || p_credits else null end
     where id = p_hold;
  end if;
  return json_build_object('monthly', a.monthly_balance, 'extra', a.extra_balance, 'total', a.monthly_balance + a.extra_balance);
end $$;

revoke all on function public.release_stale_holds_for(uuid, interval) from public, anon, authenticated;
revoke all on function public.release_stale_holds(interval) from public, anon, authenticated;
revoke all on function public.hold_credits(uuid, numeric, numeric) from public, anon, authenticated;
revoke all on function public.settle_credits(bigint, numeric, text, text, int, int, int, numeric) from public, anon, authenticated;
grant execute on function public.hold_credits(uuid, numeric, numeric) to service_role;
grant execute on function public.settle_credits(bigint, numeric, text, text, int, int, int, numeric) to service_role;
grant execute on function public.release_stale_holds(interval) to service_role;

-- Optional: refund stale holds for everyone every 10 minutes (Database → Extensions → enable pg_cron first).
--   select cron.schedule('zhorts-release-stale-holds', '*/10 * * * *', $$select public.release_stale_holds()$$);
