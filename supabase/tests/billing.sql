-- Checks apply_subscription() (0004_billing.sql, with the plans from 0005_plans_15x.sql). Paste into Supabase → SQL Editor and run.
-- It makes a temporary user, and the error at the end undoes everything:
--   "ALL BILLING CHECKS PASSED" = good. Any other message names the check that failed.
do $$
declare
  u uuid := gen_random_uuid();
  t0 timestamptz := now() - interval '40 days'; t1 timestamptz := now() - interval '10 days'; t2 timestamptz := now() + interval '20 days';
  c public.credit_accounts; b public.billing_accounts;
begin
  insert into auth.users (id, email) values (u, 'billing-check-' || u || '@example.invalid');
  perform public.refresh_credits(u);
  update public.credit_accounts set monthly_balance = 40, extra_balance = 7 where user_id = u;

  perform public.apply_subscription(u, 'sub_a', 'creator', 'incomplete', t0, t1, false, false);
  select * into c from public.credit_accounts where user_id = u;
  if c.plan <> 'free' or c.monthly_balance <> 40 then raise exception 'FAILED: unpaid checkout gave something'; end if;

  perform public.apply_subscription(u, 'sub_a', 'creator', 'active', t0, t1, false, true);
  perform public.apply_subscription(u, 'sub_a', 'creator', 'active', t0, t1, false, true);
  select * into c from public.credit_accounts where user_id = u;
  if c.plan <> 'creator' or c.monthly_balance <> 2500 or c.extra_balance <> 7 then raise exception 'FAILED: first payment'; end if;

  update public.credit_accounts set monthly_balance = 500, period_start = (date_trunc('month', now()) - interval '1 month')::date where user_id = u;
  perform public.refresh_credits(u);
  perform public.apply_subscription(u, 'sub_a', 'creator', 'active', t0, t1, false, true);
  select * into c from public.credit_accounts where user_id = u;
  if c.monthly_balance <> 500 then raise exception 'FAILED: refilled on the 1st or by a repeated webhook'; end if;

  perform public.apply_subscription(u, 'sub_a', 'pro', 'active', t0, t1, false, true);
  perform public.apply_subscription(u, 'sub_a', 'creator', 'active', t0, t1, false, true);
  perform public.apply_subscription(u, 'sub_a', 'pro', 'active', t0, t1, false, true);
  select * into c from public.credit_accounts where user_id = u;
  if c.plan <> 'pro' or c.monthly_balance <> 2500 then raise exception 'FAILED: upgrade should add 2000 once'; end if;

  perform public.apply_subscription(u, 'sub_a', 'pro', 'active', t1, t2, false, false);
  select * into c from public.credit_accounts where user_id = u;
  if c.monthly_balance <> 2500 then raise exception 'FAILED: renewal gave credits before payment'; end if;
  perform public.apply_subscription(u, 'sub_a', 'pro', 'past_due', t1, t2, false, false);
  select * into b from public.billing_accounts where user_id = u;
  if b.status <> 'past_due' then raise exception 'FAILED: past_due not recorded'; end if;
  perform public.apply_subscription(u, 'sub_a', 'pro', 'active', t1, t2, true, true);
  perform public.apply_subscription(u, 'sub_a', 'creator', 'active', t0, t1, false, true); -- arrives late
  select * into c from public.credit_accounts where user_id = u;
  select * into b from public.billing_accounts where user_id = u;
  if c.plan <> 'pro' or c.monthly_balance <> 4500 or not b.cancel_at_period_end then raise exception 'FAILED: renewal'; end if;

  perform public.apply_subscription(u, 'sub_a', null, 'canceled', t1, t2, false, true);
  perform public.apply_subscription(u, 'sub_a', null, 'canceled', t1, t2, false, true);
  select * into c from public.credit_accounts where user_id = u;
  if c.plan <> 'free' or c.monthly_balance <> 100 or c.extra_balance <> 7 then raise exception 'FAILED: cancellation'; end if;

  raise exception 'ALL BILLING CHECKS PASSED (nothing was saved)';
end $$;
