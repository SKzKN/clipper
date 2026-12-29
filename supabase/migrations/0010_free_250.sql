-- The Free plan holds 250 credits a month instead of 100.
-- New accounts get them at once. Accounts that are already on Free get them when their credits refill, on the 1st.
-- Run once in Supabase → SQL Editor. Safe to re-run.
update public.credit_plans set monthly_credits = 250 where id = 'free';
select id, monthly_credits, price_usd from public.credit_plans order by price_usd;
