-- New plans: Creator $25 = 2,500 credits a month (15× margin), Pro $40 = 4,500 (a volume bonus: 13.3×).
-- Goes together with CREDIT_MARGIN = 15 in the `ai` Edge Function (its default; a secret of that name overrides it).
-- Run once in Supabase → SQL Editor. Safe to re-run.
update public.credit_plans set monthly_credits = 2500, price_usd = 25 where id = 'creator';
update public.credit_plans set monthly_credits = 4500, price_usd = 40 where id = 'pro';
select id, monthly_credits, price_usd from public.credit_plans order by price_usd;
