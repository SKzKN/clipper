-- Remembers the plan a subscriber switches to when the paid period ends (a downgrade), so the pricing page can say so.
-- The `billing` Edge Function fills it in from Stripe. Run once in Supabase → SQL Editor, after 0004 (and again if 0004 is re-run).
alter table public.billing_accounts add column if not exists next_plan text references public.credit_plans (id);

-- The signed-in person's balance, now with the plan a subscriber has chosen to switch to.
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
      else json_build_object('status', b.status, 'ends', b.cancel_at_period_end,
        'next', case when b.cancel_at_period_end then null else b.next_plan end) end);
end $$;
revoke all on function public.my_credits() from public, anon;
grant execute on function public.my_credits() to authenticated;
