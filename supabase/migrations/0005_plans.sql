-- New plans: Creator $25 = 2,500 credits a month, Pro $40 = 4,500 (a volume bonus).
-- What an edit costs in credits is set by CREDIT_MARGIN in the `ai` Edge Function.
-- Run once in Supabase → SQL Editor. Safe to re-run.
update public.credit_plans set monthly_credits = 2500, price_usd = 25 where id = 'creator';
update public.credit_plans set monthly_credits = 4500, price_usd = 40 where id = 'pro';
select id, monthly_credits, price_usd from public.credit_plans order by price_usd;
