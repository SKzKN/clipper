-- The technical log: what went wrong for whom and how long things took, from the app (js/journal.js) and from the `ai` Edge Function.
-- No words of a request, a clip or an answer. Kept for 30 days, and gone with the account.
-- Read it from the SQL Editor (README, "Finding out what went wrong"):
--   select * from admin_story('person@example.com');            everything that happened to one person, in order
--   select * from admin_story('p_abc1234', '7 days');           the same for one project (or the number of a request, a run or a tab)
--   select * from admin_troubles('7 days');                     what goes wrong most, for how many people, since which version
--   select * from admin_health('7 days');                       how often and how fast everything works, next to the time before that
-- Run once in Supabase → SQL Editor, before deploying the function. Safe to run again. Check it with supabase/tests/log.sql.

create table if not exists public.app_log (
  user_id  uuid not null references auth.users (id) on delete cascade,
  id       uuid not null default gen_random_uuid(),   -- given by the app, so that a parcel sent twice is kept once
  at       timestamptz not null default now(),
  source   text not null check (source in ('app', 'server')),
  kind     text not null,
  level    text not null default 'info' check (level in ('info', 'warn', 'error')),
  project  text,
  request  uuid,                                      -- the number of an AI request: the same in the steps of a run
  tab      text,
  version  text,                                      -- when the version of the app that was used was published
  device   text,
  data     jsonb not null default '{}'::jsonb,
  primary key (user_id, id)
);
create index if not exists app_log_user_at on public.app_log (user_id, at desc);
create index if not exists app_log_at on public.app_log (at);
alter table public.app_log enable row level security;   -- no policies: it is written through the functions below, and read by the operator
revoke all on table public.app_log from public, anon, authenticated;
grant select, insert, delete on table public.app_log to service_role;

-- ---------------------------------------------------------------- writing
-- p_events: [{ id, ago: ms since it happened (the clock of a phone may be wrong), kind, level, project, request, tab, version, device, data }]
create or replace function public.write_log(p_user uuid, p_source text, p_events jsonb)
returns int
language plpgsql security definer set search_path = '' as $$
declare
  is_uuid constant text := '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$';
  n int;
begin
  if p_user is null or jsonb_typeof(p_events) is distinct from 'array' then return 0; end if;
  if jsonb_array_length(p_events) > 60 or length(p_events::text) > 400000 then raise exception 'too much at once'; end if;
  -- somebody whose app goes round in circles does not fill the table
  if (select count(*) from public.app_log l where l.user_id = p_user and l.source = p_source and l.at > now() - interval '1 day') >= 3000 then return 0; end if;
  insert into public.app_log (user_id, id, at, source, kind, level, project, request, tab, version, device, data)
  select p_user,
         case when e->>'id' ~ is_uuid then (e->>'id')::uuid else gen_random_uuid() end,
         now() - make_interval(secs => case when jsonb_typeof(e->'ago') = 'number' then least(greatest((e->>'ago')::double precision, 0), 2592000000) / 1000 else 0 end),
         p_source,
         left(coalesce(nullif(e->>'kind', ''), 'other'), 30),
         case when e->>'level' in ('warn', 'error') then e->>'level' else 'info' end,
         left(e->>'project', 40),
         case when e->>'request' ~ is_uuid then (e->>'request')::uuid end,
         left(e->>'tab', 40), left(e->>'version', 30), left(e->>'device', 80),
         case when jsonb_typeof(e->'data') is distinct from 'object' then '{}'::jsonb
              when length((e->'data')::text) > 16000 then jsonb_build_object('too_long', length((e->'data')::text), 'what', left(e->'data'->>'what', 120), 'error', left(e->'data'->>'error', 300))
              else e->'data' end
    from jsonb_array_elements(p_events) e
   where jsonb_typeof(e) = 'object'
  on conflict (user_id, id) do nothing;
  get diagnostics n = row_count;
  delete from public.app_log l where l.ctid = any (array(select o.ctid from public.app_log o where o.at < now() - interval '30 days' limit 1000));
  return n;
end $$;

-- What the app calls: everyone writes only about themselves.
create or replace function public.log_events(p_events jsonb)
returns int
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  return public.write_log(auth.uid(), 'app', p_events);
end $$;

-- ---------------------------------------------------------------- reading (operator only, from the SQL Editor)
-- One line that can be read, out of the data of a note.
create or replace function public.log_line(p_kind text, d jsonb)
returns text
language sql stable set search_path = '' as $$
  select case when p_kind = 'run' then
    concat_ws(' · ', d->>'by', 'FAILED: ' || (d->>'error'), (d->>'took') || ' s', (d->>'credits') || ' credits', (d->>'failed') || ' steps failed',
      'cut to ' || (d->'cut'->>'kept') || ' s in ' || (d->'cut'->>'parts') || ' parts', 'style ' || (d->>'style'), (d->>'graphics') || ' graphics', 'ops ' || (d->>'ops'), d->>'run',
      (select 'STEPS ' || string_agg(concat_ws(' ', s->>'step', s->>'model', (s->>'secs') || 's', (s->>'credits') || 'cr', case when s->>'ok' = 'false' then 'FAILED ' || coalesce(s->>'error', '') end, '(' || (s->>'note') || ')'), ' | ')
         from jsonb_array_elements(case when jsonb_typeof(d->'steps') = 'array' then d->'steps' else '[]'::jsonb end) s))
  else
    (select string_agg(x.key || ' ' || x.value, ' · ' order by case x.key when 'what' then 0 when 'how' then 1 when 'error' then 2 when 'why' then 3 when 'stack' then 9 when 'before' then 10 else 5 end, x.key)
       from jsonb_each_text(d) x where x.value is not null)
  end
$$;

-- Everything that happened to one person, in order: the log, the credits, the chat and the clips of their projects.
-- p_who: an email address, or the id of a project, a run (run_…), a tab (t_…) or a request; with one of these only the project it belongs to is shown.
create or replace function public.admin_story(p_who text, p_back interval default interval '2 days')
returns table (at timestamptz, level text, what text, project text, details text)
language plpgsql stable security definer set search_path = '' as $$
declare
  who text := trim(p_who); uid uuid; pid text; since timestamptz := now() - p_back;
begin
  if who like '%@%' then
    select u.id into uid from auth.users u where lower(u.email) = lower(who);
  else
    select p.user_id, p.id into uid, pid from public.projects p where p.id = who;
    if uid is null then
      select l.user_id, l.project into uid, pid from public.app_log l
       where l.request::text = who or l.tab = who or l.project = who or l.data->>'run' = who or l.data->>'job' = who
       order by l.at desc limit 1;
    end if;
  end if;
  if uid is null then raise exception 'nobody and nothing found for %', who; end if;
  return query
  select y.t, y.l, y.w, y.p, y.d from (select x.t, x.l, x.w, x.p, x.d from (
    select l.at as t, l.level as l, case l.source when 'server' then 'server: ' else '' end || l.kind as w, l.project as p,
           concat_ws(' · ', public.log_line(l.kind, l.data), 'request ' || l.request, case when l.kind in ('start', 'crash', 'trouble') then concat_ws(' · ', l.device, 'version ' || l.version, l.tab) end) as d
      from public.app_log l where l.user_id = uid and l.at >= since and (pid is null or l.project = pid)
    union all -- a hold that stays is money somebody misses
    select c.created_at, case when c.kind = 'hold' and c.created_at < now() - interval '15 minutes' then 'error' else 'info' end, 'credits: ' || c.kind, null,
           concat_ws(' · ', round(c.credits, 2)::text, c.model, 'in ' || c.input_tokens, 'out ' || c.output_tokens, c.note, case when c.kind = 'hold' and c.created_at < now() - interval '15 minutes' then 'STILL ON HOLD' end)
      from public.credit_ledger c where c.user_id = uid and c.created_at >= since and pid is null
    union all
    select r.created_at, case when r.status is null then 'error' else 'warn' end, 'request', null, concat_ws(' · ', case when r.status is null then 'NEVER FINISHED' else 'answered ' || r.status end, left(r.answer->>'error', 200), 'request ' || r.id)
      from public.ai_requests r where r.user_id = uid and r.created_at >= since and pid is null and (r.status >= 400 or (r.status is null and r.created_at < now() - interval '10 minutes'))
    union all
    select z.t, case when m->>'warning' is not null then 'warn' else 'info' end, case m->>'role' when 'user' then 'asked' else 'answered' end, p.id,
           concat_ws(' · ', left(regexp_replace(m->>'text', '\s+', ' ', 'g'), 400), 'WARNING: ' || left(m->>'warning', 400), m->>'engineName', (m->>'thought') || ' s', (m->>'cost') || ' credits',
             case when jsonb_typeof(m->'edits') = 'array' then jsonb_array_length(m->'edits') || ' changes' end)
      from public.projects p
      cross join lateral jsonb_array_elements(case when jsonb_typeof(p.data->'chat') = 'array' then p.data->'chat' else '[]'::jsonb end) m
      cross join lateral (select case when jsonb_typeof(m->'time') = 'number' then to_timestamp((m->>'time')::double precision / 1000) end as t) z
     where p.user_id = uid and (pid is null or p.id = pid) and z.t >= since
    union all
    select z.t, case when c->'transcript'->>'status' = 'error' then 'error' else 'info' end, 'clip', p.id,
           concat_ws(' · ', c->>'id', c->>'type', round(z.secs) || ' s', (c->>'width') || '×' || (c->>'height'), round(z.size / 1000000) || ' MB',
             'words: ' || (c->'transcript'->>'status'), c->'transcript'->>'engine', c->'transcript'->>'lang', left(c->'transcript'->>'message', 200))
      from public.projects p
      cross join lateral jsonb_array_elements(case when jsonb_typeof(p.data->'media') = 'array' then p.data->'media' else '[]'::jsonb end) c
      cross join lateral (select case when jsonb_typeof(c->'addedAt') = 'number' then to_timestamp((c->>'addedAt')::double precision / 1000) end as t,
                                 case when jsonb_typeof(c->'duration') = 'number' then (c->>'duration')::numeric end as secs, case when jsonb_typeof(c->'size') = 'number' then (c->>'size')::numeric end as size) z
     where p.user_id = uid and (pid is null or p.id = pid) and z.t >= since
    union all
    select p.created_at, 'info', 'project made', p.id, p.name from public.projects p where p.user_id = uid and (pid is null or p.id = pid) and p.created_at >= since
    union all
    select v.t, 'info', v.w, null, null from auth.users u cross join lateral (values (u.created_at, 'account made'), (u.last_sign_in_at, 'logged in')) v (t, w) where u.id = uid and v.t >= since
  ) x order by x.t desc limit 5000) y order by y.t;   -- the newest 5000, the oldest of them first
end $$;

-- What goes wrong, the most people first. Numbers in a message are left out, so that the same trouble is counted as one.
create or replace function public.admin_troubles(p_back interval default interval '7 days')
returns table (level text, what text, problem text, times bigint, people bigint, first_seen timestamptz, last_seen timestamptz, since_version text, devices text, last_who text, last_project text)
language sql stable security definer set search_path = '' as $$
  select x.level, x.what, x.problem, count(*), count(distinct x.user_id), min(x.at), max(x.at), min(x.version),
         left(string_agg(distinct split_part(x.device, ' · ', 1) || ' ' || split_part(x.device, ' · ', 2), ', '), 200),
         (array_agg(x.email order by x.at desc))[1], (array_agg(x.project order by x.at desc) filter (where x.project is not null))[1]
    from (
      select l.*, u.email, case l.source when 'server' then 'server: ' else '' end || l.kind as what,
             left(regexp_replace(coalesce(nullif(concat_ws(' · ', l.data->>'task', l.data->>'model', l.data->>'what', l.data->>'how', l.data->>'text', l.data->>'error', l.data->>'why',
               (select string_agg(distinct (s->>'step') || ': ' || (s->>'error'), ' | ') from jsonb_array_elements(case when jsonb_typeof(l.data->'steps') = 'array' then l.data->'steps' else '[]'::jsonb end) s where s->>'ok' = 'false'),
               case when l.kind = 'crash' then concat_ws(' ', 'on', l.data->>'page', 'while', l.data->>'doing') end), ''), l.kind), '\d+', '#', 'g'), 300) as problem
        from public.app_log l join auth.users u on u.id = l.user_id
       where l.level in ('warn', 'error') and l.at >= now() - p_back
    ) x
   group by x.level, x.what, x.problem
   order by count(distinct x.user_id) desc, count(*) desc limit 80
$$;

-- How often everything works and how long it takes: half of the time within `usual_secs`, 19 times out of 20 within `slow_secs`.
-- `was_…` is the same length of time before that, so that what got worse after a new version stands out.
create or replace function public.admin_health(p_back interval default interval '7 days')
returns table (area text, name text, times bigint, failed bigint, failed_pct numeric, was_failed_pct numeric, usual_secs numeric, was_usual_secs numeric, slow_secs numeric, credits_each numeric)
language sql stable security definer set search_path = '' as $$
  with notes as (
    select l.at >= now() - p_back as fresh, l.level = 'error' as bad, v.*
      from public.app_log l
      cross join lateral (select
        case when l.source = 'server' and l.kind = 'ai' then 'AI model' when l.source = 'server' then 'speech model' when l.kind = 'run' then 'AI edit' when l.kind = 'heard' then 'transcription'
             when l.kind = 'export' then 'export' when l.kind = 'upload' then 'upload' when l.kind = 'clip' then 'clip added' when l.kind = 'start' then 'first screen' when l.kind = 'crash' then 'crash' when l.kind = 'undo' then 'AI edit taken back' end as area,
        case when l.source = 'server' then concat_ws(' ', l.data->>'task', l.data->>'model') when l.kind = 'run' then l.data->>'by' when l.kind = 'heard' then l.data->>'engine'
             when l.kind in ('start', 'crash') then split_part(l.device, ' · ', 1) else 'all' end as name,
        case l.kind when 'start' then l.data->'screen' when 'ai' then l.data->'ms' when 'speech' then l.data->'ms' end as ms,
        case l.kind when 'run' then l.data->'took' when 'heard' then l.data->'took' when 'export' then l.data->'took' when 'upload' then l.data->'secs' end as s,
        l.data->'credits' as cr) v
     where l.at >= now() - 2 * p_back and v.area is not null
  ), nums as (
    select r.fresh, r.bad, r.area, r.name,
           case when jsonb_typeof(r.ms) = 'number' then (r.ms#>>'{}')::double precision / 1000 when jsonb_typeof(r.s) = 'number' then (r.s#>>'{}')::double precision end as secs,
           case when jsonb_typeof(r.cr) = 'number' then (r.cr#>>'{}')::numeric end as credits
      from notes r
  )
  select n.area, n.name, count(*) filter (where n.fresh), count(*) filter (where n.fresh and n.bad),
         round(100.0 * count(*) filter (where n.fresh and n.bad) / nullif(count(*) filter (where n.fresh), 0), 1),
         round(100.0 * count(*) filter (where not n.fresh and n.bad) / nullif(count(*) filter (where not n.fresh), 0), 1),
         round((percentile_cont(0.5) within group (order by n.secs) filter (where n.fresh))::numeric, 2),
         round((percentile_cont(0.5) within group (order by n.secs) filter (where not n.fresh))::numeric, 2),
         round((percentile_cont(0.95) within group (order by n.secs) filter (where n.fresh))::numeric, 2),
         round(avg(n.credits) filter (where n.fresh), 2)
    from nums n group by n.area, n.name order by n.area, count(*) desc
$$;

revoke all on function public.write_log(uuid, text, jsonb) from public, anon, authenticated;
revoke all on function public.log_events(jsonb) from public, anon;
revoke all on function public.log_line(text, jsonb) from public, anon, authenticated;
revoke all on function public.admin_story(text, interval) from public, anon, authenticated;
revoke all on function public.admin_troubles(interval) from public, anon, authenticated;
revoke all on function public.admin_health(interval) from public, anon, authenticated;
grant execute on function public.write_log(uuid, text, jsonb) to service_role;
grant execute on function public.log_events(jsonb) to authenticated;
