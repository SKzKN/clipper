-- Checks the operator's numbers and the visitor count (0011_admin.sql). Paste into Supabase → SQL Editor and run.
-- It makes two temporary users, and the error at the end undoes everything:
--   "ALL ADMIN CHECKS PASSED" = good. Any other message names the check that failed.
do $$
declare
  a uuid := gen_random_uuid(); b uuid := gen_random_uuid(); me text := current_user; ok boolean; o jsonb; before int; h bigint;
  d date := (now() at time zone 'Europe/Tallinn')::date;
begin
  insert into auth.users (id, email, created_at) values (a, 'admin-check-' || a || '@example.invalid', now()), (b, 'admin-check-' || b || '@example.invalid', now());
  perform public.refresh_credits(a); perform public.refresh_credits(b);
  h := (public.hold_credits(b, 5)->>'hold_id')::bigint;
  perform public.settle_credits(h, 4, 'check', 'check-model', 1000, 200, 300, 0.02);
  if public.admin_add('admin-check-' || a || '@example.invalid') <> 'added' then raise exception 'FAILED: the admin was not added'; end if;
  begin perform public.admin_add('nobody-' || a || '@example.invalid'); ok := false; exception when others then ok := true; end;
  if not ok then raise exception 'FAILED: an unknown email was taken'; end if;

  -- visits: counted, tidied, and a made-up page or source does no harm
  select coalesce(sum(views), 0) into before from public.site_visits where day = d;
  perform public.note_visit('home', 'Example.com', 'et', true);
  perform public.note_visit('home', 'example.com', 'et', false);
  perform public.note_visit('<script>', 'a b;drop', 'xyz1', true);
  if (select views from public.site_visits where day = d and page = 'home' and source = 'example.com' and lang = 'et') < 2 then raise exception 'FAILED: two visits were not counted together'; end if;
  if (select visitors from public.site_visits where day = d and page = 'home' and source = 'example.com' and lang = 'et') < 1 then raise exception 'FAILED: the new visitor was not counted'; end if;
  if not exists (select 1 from public.site_visits where day = d and page = 'other' and source = 'other') then raise exception 'FAILED: a made-up page was kept as it came'; end if;
  if (select coalesce(sum(views), 0) from public.site_visits where day = d) <> before + 3 then raise exception 'FAILED: the views do not add up'; end if;

  -- anybody may count a visit; nobody may read the table
  set local role anon;
  perform public.note_visit('pricing', '', 'en', true);
  begin perform 1 from public.site_visits limit 1; ok := false; exception when insufficient_privilege then ok := true; end;
  execute format('set local role %I', me);
  if not ok then raise exception 'FAILED: a visitor can read the counts'; end if;

  -- somebody who is not an admin is refused
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform public.admin_overview(30); ok := false; exception when insufficient_privilege then ok := true; end;
  begin perform public.admin_add('x@example.invalid'); ok := false; exception when insufficient_privilege then null; end;
  execute format('set local role %I', me);
  if not ok then raise exception 'FAILED: a person who is not an admin got the numbers, or could add an admin'; end if;

  -- the admin gets them
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true); set local role authenticated;
  o := public.admin_overview(7);
  execute format('set local role %I', me);
  if jsonb_array_length(o->'days') <> 7 then raise exception 'FAILED: % days, not 7', jsonb_array_length(o->'days'); end if;
  if (o->'people'->>'total')::int < 2 or (o->'people'->>'today')::int < 2 then raise exception 'FAILED: the new users are not counted: %', o->'people'; end if;
  if (o->'usage'->'today'->>'credits')::numeric < 4 or (o->'usage'->'today'->>'tokens_in')::int < 1000 then raise exception 'FAILED: the spend is not counted: %', o->'usage'->'today'; end if;
  if not exists (select 1 from jsonb_array_elements(o->'models') m where m->>'model' = 'check-model' and (m->>'cost_usd')::numeric = 0.02) then raise exception 'FAILED: the model is missing: %', o->'models'; end if;
  if not exists (select 1 from jsonb_array_elements(o->'top') t where t->>'email' like 'admin-check-%') then raise exception 'FAILED: the person who spent is missing'; end if;
  if (o->'visits'->>'today_views')::int < 4 then raise exception 'FAILED: the visits are not in the numbers: %', o->'visits'; end if;
  if (o->'days'->6->>'signups')::int < 2 or (o->'days'->6->>'views')::int < 4 then raise exception 'FAILED: today is wrong in the days: %', o->'days'->6; end if;
  if o->'paid'->>'total' is null or o->'storage'->>'bytes' is null or o->'credits'->>'monthly_left' is null then raise exception 'FAILED: a part is missing'; end if;
  raise exception 'ALL ADMIN CHECKS PASSED (nothing was kept)';
end $$;
