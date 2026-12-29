-- The operator's numbers (admin.html): people, paid plans, what AI costs us, and how many visit the site.
-- Needs 0002_credits.sql, 0004_billing.sql and 0008_log.sql.
--   * admins          who may read the numbers. Add yourself once, from the SQL Editor:
--                       select public.admin_add('you@example.com');
--   * site_visits     a count of visits per day, page and where they came from. No cookie, no id, no address: only numbers.
--   * note_visit()    what the site calls once per page load (js/visit.js)
--   * admin_overview  everything admin.html shows, in one answer; refused to anybody who is not in `admins`
-- Run once in Supabase → SQL Editor. Safe to run again. Check it with supabase/tests/admin.sql.

-- ---------------------------------------------------------------- who may look
create table if not exists public.admins (
  user_id  uuid primary key references auth.users (id) on delete cascade,
  added_at timestamptz not null default now()
);
alter table public.admins enable row level security;   -- no policies: read only by the functions below
revoke all on table public.admins from public, anon, authenticated;

create or replace function public.admin_add(p_email text)
returns text
language plpgsql security definer set search_path = '' as $$
declare u uuid;
begin
  select id into u from auth.users where lower(email) = lower(trim(p_email));
  if u is null then raise exception 'no account with the email %', p_email; end if;
  insert into public.admins (user_id) values (u) on conflict do nothing;
  return 'added';
end $$;
revoke all on function public.admin_add(text) from public, anon, authenticated;

-- ---------------------------------------------------------------- visitors
create table if not exists public.site_visits (
  day      date not null,
  page     text not null,
  source   text not null default '',   -- the site somebody came from, or the name in ?utm_source=; '' = came straight here
  lang     text not null default '',
  views    int  not null default 0,
  visitors int  not null default 0,    -- browsers that came for the first time that day
  primary key (day, page, source, lang)
);
alter table public.site_visits enable row level security;   -- no policies
revoke all on table public.site_visits from public, anon, authenticated;

create or replace function public.note_visit(p_page text, p_source text default '', p_lang text default '', p_new boolean default false)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  d   date := (now() at time zone 'Europe/Tallinn')::date;
  pg  text := case when p_page in ('home', 'pricing', 'editors', 'youtube', 'styles', 'login', 'privacy', 'terms', 'claim', 'app') then p_page else 'other' end;
  src text := lower(left(coalesce(p_source, ''), 60));
  lg  text := lower(left(coalesce(p_lang, ''), 2));
begin
  if src !~ '^[a-z0-9._-]*$' then src := 'other'; end if;
  if lg !~ '^[a-z]{2}$' then lg := ''; end if;
  -- somebody making up sources cannot fill the table: after 300 kinds in a day the rest are counted together
  if not exists (select 1 from public.site_visits where day = d and page = pg and source = src and lang = lg)
     and (select count(*) from public.site_visits where day = d) >= 300 then
    src := 'other'; lg := '';
  end if;
  insert into public.site_visits as v (day, page, source, lang, views, visitors)
  values (d, pg, src, lg, 1, case when p_new then 1 else 0 end)
  on conflict (day, page, source, lang) do update
    set views = v.views + 1, visitors = v.visitors + case when p_new then 1 else 0 end;
end $$;
revoke all on function public.note_visit(text, text, text, boolean) from public;
grant execute on function public.note_visit(text, text, text, boolean) to anon, authenticated;

-- ---------------------------------------------------------------- the numbers
-- Days are days in Estonia. `period` = the last p_days days, today included.
create or replace function public.admin_overview(p_days int default 30)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  tz    constant text := 'Europe/Tallinn';
  n     int := least(greatest(coalesce(p_days, 30), 1), 365);
  today date := (now() at time zone tz)::date;
  d0 date;
  since timestamptz;
  people jsonb; paid jsonb; members jsonb; plans jsonb; usage jsonb; models jsonb; top jsonb; days jsonb;
  visits jsonb; pages jsonb; sources jsonb; credits jsonb; store jsonb; trouble jsonb;
begin
  if not exists (select 1 from public.admins where user_id = (select auth.uid())) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  d0 := today - (n - 1);
  since := d0::timestamp at time zone tz;

  select jsonb_build_object(
      'total',  count(*),
      'today',  count(*) filter (where (u.created_at at time zone tz)::date = today),
      'week',   count(*) filter (where u.created_at >= now() - interval '7 days'),
      'period', count(*) filter (where u.created_at >= since),
      'came_back_week', count(*) filter (where u.last_sign_in_at >= now() - interval '7 days'),
      'used_ai_week',   (select count(distinct l.user_id) from public.credit_ledger l where l.kind = 'spend' and l.created_at >= now() - interval '7 days'),
      'used_ai_period', (select count(distinct l.user_id) from public.credit_ledger l where l.kind = 'spend' and l.created_at >= since),
      'projects',       (select count(*) from public.projects))
    into people from auth.users u;

  select coalesce(jsonb_object_agg(x.plan, x.c), '{}'::jsonb) into plans
    from (select a.plan, count(*) c from public.credit_accounts a group by a.plan) x;

  -- a subscription that is running: paid, on trial, or with a payment that is late
  select jsonb_build_object(
      'total',      count(*),
      'paying',     count(*) filter (where b.status in ('active', 'trialing')),
      'late',       count(*) filter (where b.status = 'past_due'),
      'leaving',    count(*) filter (where b.cancel_at_period_end),
      'monthly_usd', coalesce(sum(p.price_usd) filter (where b.status in ('active', 'trialing')), 0),
      'ended',      (select count(*) from public.billing_accounts e where e.subscription_id is null and e.status is not null))
    into paid
    from public.billing_accounts b left join public.credit_plans p on p.id = b.plan
   where b.subscription_id is not null;

  select coalesce(jsonb_agg(jsonb_build_object('email', u.email, 'plan', b.plan, 'status', b.status, 'until', b.period_end,
                                               'leaving', b.cancel_at_period_end, 'joined', u.created_at) order by b.period_end), '[]'::jsonb)
    into members
    from public.billing_accounts b join auth.users u on u.id = b.user_id
   where b.subscription_id is not null;

  -- what was spent: credits are what people paid with (1 credit = $0.01), cost is what the AI companies charge us
  select jsonb_object_agg(w.name, w.v) into usage from (
    select t.name, (select jsonb_build_object(
        'requests', count(*), 'people', count(distinct l.user_id),
        'credits', coalesce(sum(-l.credits), 0), 'cost_usd', coalesce(sum(l.api_cost_usd), 0),
        'tokens_in', coalesce(sum(l.input_tokens), 0), 'tokens_cached', coalesce(sum(l.cached_tokens), 0), 'tokens_out', coalesce(sum(l.output_tokens), 0))
      from public.credit_ledger l where l.kind = 'spend' and l.created_at >= t.start) as v
    from (values ('today', today::timestamp at time zone tz), ('week', now() - interval '7 days'), ('period', since), ('all', '-infinity'::timestamptz)) t(name, start)) w;

  select coalesce(jsonb_agg(to_jsonb(m) order by m.cost_usd desc, m.requests desc), '[]'::jsonb) into models from (
    select coalesce(l.provider, '?') as provider, coalesce(l.model, '?') as model, count(*) as requests,
           coalesce(sum(l.input_tokens), 0) as tokens_in, coalesce(sum(l.cached_tokens), 0) as tokens_cached, coalesce(sum(l.output_tokens), 0) as tokens_out,
           coalesce(sum(l.api_cost_usd), 0) as cost_usd, coalesce(sum(-l.credits), 0) as credits
      from public.credit_ledger l where l.kind = 'spend' and l.created_at >= since
     group by 1, 2) m;

  select coalesce(jsonb_agg(to_jsonb(t) order by t.credits desc), '[]'::jsonb) into top from (
    select u.email, a.plan, count(*) as requests, sum(-l.credits) as credits, coalesce(sum(l.api_cost_usd), 0) as cost_usd,
           a.monthly_balance + a.extra_balance as balance, max(l.created_at) as last
      from public.credit_ledger l join auth.users u on u.id = l.user_id left join public.credit_accounts a on a.user_id = l.user_id
     where l.kind = 'spend' and l.created_at >= since
     group by u.email, a.plan, a.monthly_balance, a.extra_balance
     order by sum(-l.credits) desc limit 25) t;

  select jsonb_agg(jsonb_build_object('day', g.day, 'signups', coalesce(s.c, 0), 'requests', coalesce(l.requests, 0), 'people', coalesce(l.people, 0),
                                      'credits', coalesce(l.credits, 0), 'cost_usd', coalesce(l.cost, 0),
                                      'views', coalesce(v.views, 0), 'visitors', coalesce(v.visitors, 0)) order by g.day)
    into days
    from (select d0 + i as day from generate_series(0, n - 1) i) g
    left join (select (u.created_at at time zone tz)::date as day, count(*) c from auth.users u where u.created_at >= since group by 1) s on s.day = g.day
    left join (select (x.created_at at time zone tz)::date as day, count(*) requests, count(distinct x.user_id) people, sum(-x.credits) credits, sum(x.api_cost_usd) cost
                 from public.credit_ledger x where x.kind = 'spend' and x.created_at >= since group by 1) l on l.day = g.day
    left join (select y.day, sum(y.views) views, sum(y.visitors) visitors from public.site_visits y where y.day >= d0 group by 1) v on v.day = g.day;

  select jsonb_build_object(
      'today_views',  coalesce(sum(v.views) filter (where v.day = today), 0),     'today_visitors',  coalesce(sum(v.visitors) filter (where v.day = today), 0),
      'week_views',   coalesce(sum(v.views) filter (where v.day > today - 7), 0), 'week_visitors',   coalesce(sum(v.visitors) filter (where v.day > today - 7), 0),
      'period_views', coalesce(sum(v.views), 0),                                  'period_visitors', coalesce(sum(v.visitors), 0),
      'since', (select min(z.day) from public.site_visits z))
    into visits from public.site_visits v where v.day >= d0;

  select coalesce(jsonb_agg(to_jsonb(p) order by p.views desc), '[]'::jsonb) into pages from (
    select v.page, sum(v.views) as views, sum(v.visitors) as visitors from public.site_visits v where v.day >= d0 group by 1) p;

  select coalesce(jsonb_agg(to_jsonb(s) order by s.visitors desc, s.views desc), '[]'::jsonb) into sources from (
    select v.source, sum(v.views) as views, sum(v.visitors) as visitors from public.site_visits v where v.day >= d0 group by 1
     order by sum(v.visitors) desc, sum(v.views) desc limit 20) s;

  select jsonb_build_object(
      'monthly_left', coalesce(sum(a.monthly_balance), 0), 'extra_left', coalesce(sum(a.extra_balance), 0),
      'given_by_hand', (select coalesce(sum(l.credits), 0) from public.credit_ledger l where l.kind = 'grant' and l.created_at >= since),
      'on_hold',       (select coalesce(sum(l.from_monthly + l.from_extra), 0) from public.credit_ledger l where l.kind = 'hold'))
    into credits from public.credit_accounts a;

  select jsonb_build_object('files', count(*), 'bytes', coalesce(sum((o.metadata->>'size')::bigint), 0))
    into store from storage.objects o where o.bucket_id = 'media';

  select jsonb_build_object('errors', count(*) filter (where g.level = 'error'), 'people', count(distinct g.user_id) filter (where g.level = 'error'),
                            'active', count(distinct g.user_id))
    into trouble from public.app_log g where g.at >= now() - interval '7 days';

  return jsonb_build_object('days_asked', n, 'from', d0, 'to', today, 'made', now(),
    'people', people, 'plans', plans, 'paid', paid, 'members', members, 'usage', usage, 'models', models, 'top', top, 'days', days,
    'visits', visits, 'pages', pages, 'sources', sources, 'credits', credits, 'storage', store, 'log_week', trouble);
end $$;
revoke all on function public.admin_overview(int) from public, anon;
grant execute on function public.admin_overview(int) to authenticated;
