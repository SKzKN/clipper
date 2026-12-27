-- Checks the technical log (0008_log.sql). Paste into Supabase → SQL Editor and run.
-- It makes two temporary users, and the error at the end undoes everything:
--   "ALL LOG CHECKS PASSED" = good. Any other message names the check that failed.
do $$
declare
  a uuid := gen_random_uuid(); b uuid := gen_random_uuid(); req uuid := gen_random_uuid(); ev uuid := gen_random_uuid();
  mail text := 'log-check-' || a || '@example.invalid'; pid text := 'p_logcheck' || left(a::text, 8);
  n int; r record; ok boolean; me text := current_user;
begin
  insert into auth.users (id, email, created_at) values (a, mail, now() - interval '3 hours'), (b, 'log-check-' || b || '@example.invalid', now());
  insert into public.projects (id, user_id, name, data) values (pid, a, 'Log check', jsonb_build_object(
    'chat', jsonb_build_array(jsonb_build_object('role', 'user', 'text', 'make it faster', 'time', extract(epoch from now() - interval '1 hour') * 1000),
                              jsonb_build_object('role', 'assistant', 'text', 'Done.', 'warning', 'one part is missing', 'cost', 12.5, 'edits', jsonb_build_array('x'), 'time', extract(epoch from now() - interval '58 minutes') * 1000),
                              jsonb_build_object('role', 'assistant', 'text', 'no time on this one')),
    'media', jsonb_build_array(jsonb_build_object('id', 'm_1', 'type', 'video', 'duration', 61.4, 'size', 52000000, 'width', 1080, 'height', 1920, 'addedAt', extract(epoch from now() - interval '2 hours') * 1000, 'transcript', jsonb_build_object('status', 'error', 'message', 'no sound')))));

  -- writing: a parcel sent twice is kept once, a wrong one does no harm, a clock that is off does not matter
  n := public.write_log(a, 'app', jsonb_build_array(
    jsonb_build_object('id', ev, 'ago', 60000, 'kind', 'trouble', 'level', 'error', 'project', pid, 'device', 'iPhone 26.1 · Safari 26.1 · 390×844', 'version', '2026-12-27T01:00', 'data', jsonb_build_object('what', 'page error', 'error', 'x is 12 long', 'before', jsonb_build_array('1s page home'))),
    jsonb_build_object('kind', 'run', 'level', 'warn', 'project', pid, 'ago', 3480000, 'data', jsonb_build_object('run', 'run_check1', 'by', 'Zhorts Pro', 'took', 80, 'credits', 12.5, 'ops', jsonb_build_array('clip_ranges'), 'steps', jsonb_build_array(
      jsonb_build_object('step', 'edit', 'model', 'one', 'ok', true, 'secs', 10, 'credits', 2, 'req', req), jsonb_build_object('step', 'draw', 'model', 'two', 'ok', false, 'secs', 70, 'credits', 0, 'error', 'took too long')))),
    jsonb_build_object('kind', 'start', 'ago', 5, 'device', 'Mac · Chrome 143 · 1280×800', 'data', jsonb_build_object('screen', 640)),
    jsonb_build_object('kind', 'crash', 'level', 'error', 'ago', 'yesterday', 'project', pid, 'device', 'iPhone 26.1 · Safari 26.1 · 390×844', 'data', jsonb_build_object('page', 'p', 'doing', jsonb_build_array('export'))),
    '"not an event"'::jsonb));
  if n <> 4 then raise exception 'FAILED: % events kept, not 4', n; end if;
  n := public.write_log(a, 'app', jsonb_build_array(jsonb_build_object('id', ev, 'kind', 'trouble')));
  if n <> 0 then raise exception 'FAILED: the same event was kept twice'; end if;
  n := public.write_log(b, 'app', jsonb_build_array(jsonb_build_object('kind', 'trouble', 'level', 'error', 'data', jsonb_build_object('what', 'page error', 'error', 'x is 7 long'))));
  n := public.write_log(a, 'server', jsonb_build_array(jsonb_build_object('kind', 'ai', 'level', 'error', 'request', req, 'project', pid, 'data', jsonb_build_object('task', 'draw', 'model', 'two', 'ms', 70000, 'status', 504, 'error', 'The model took too long.', 'why', 'TimeoutError')),
    jsonb_build_object('kind', 'ai', 'data', jsonb_build_object('task', 'draw', 'model', 'two', 'ms', 30000, 'status', 200, 'credits', 9))));
  if n <> 2 or public.write_log(a, 'app', '{}'::jsonb) <> 0 or public.write_log(null, 'app', '[]'::jsonb) <> 0 then raise exception 'FAILED: writing from the server, or a wrong parcel'; end if;
  begin perform public.write_log(a, 'app', (select jsonb_agg(jsonb_build_object('kind', 'x')) from generate_series(1, 61))); ok := false; exception when others then ok := sqlerrm = 'too much at once'; end;
  if not ok then raise exception 'FAILED: a parcel that is too big was taken'; end if;
  insert into public.app_log (user_id, at, source, kind) values (a, now() - interval '31 days', 'app', 'old');
  perform public.write_log(a, 'app', jsonb_build_array(jsonb_build_object('kind', 'other', 'data', jsonb_build_object('what', repeat('long ', 5000)))));
  if exists (select 1 from public.app_log where user_id = a and kind = 'old') then raise exception 'FAILED: older than 30 days and still there'; end if;
  if not exists (select 1 from public.app_log where user_id = a and kind = 'other' and data ? 'too_long') then raise exception 'FAILED: a note that is too long was kept whole'; end if;

  -- who may do what: people write about themselves and read nothing
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if public.log_events(jsonb_build_array(jsonb_build_object('kind', 'mine'))) <> 1 then raise exception 'FAILED: writing as a person'; end if;
  begin perform 1 from public.app_log; ok := false; exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'FAILED: a person can read the log'; end if;
  begin perform public.write_log(a, 'app', '[]'::jsonb); ok := false; exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'FAILED: a person can write about somebody else'; end if;
  begin perform * from public.admin_story(mail); ok := false; exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'FAILED: a person can read the story of somebody else'; end if;
  begin perform * from public.admin_troubles(); ok := false; exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'FAILED: a person can read the troubles'; end if;
  begin perform * from public.admin_health(); ok := false; exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'FAILED: a person can read how things go'; end if;
  execute format('set local role %I', me); set local role anon;
  begin perform public.log_events('[]'::jsonb); ok := false; exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'FAILED: a visitor can write'; end if;
  execute format('set local role %I', me);
  if not exists (select 1 from public.app_log where user_id = b and kind = 'mine' and source = 'app') then raise exception 'FAILED: what a person wrote is not theirs'; end if;

  -- reading
  select bool_or(s.what = 'asked' and s.details like 'make it faster%') as asked, bool_or(s.what = 'answered' and s.level = 'warn' and s.details like '%one part is missing%' and s.details like '%1 changes%') as answered,
         bool_or(s.what = 'clip' and s.level = 'error' and s.details like '%61 s%52 MB%no sound%') as clip, bool_or(s.what = 'run' and s.details like '%draw two 70s 0cr FAILED took too long%') as run,
         bool_or(s.what = 'server: ai' and s.details like '%' || req || '%') as server, bool_or(s.what = 'crash') as crash, bool_or(s.what = 'account made') as account
    into r from public.admin_story(mail) s;
  if (r.asked and r.answered and r.clip and r.run and r.server and r.crash and r.account) is not true then raise exception 'FAILED: something is missing in the story of a person: %', r; end if;
  if not exists (select 1 from public.admin_story(pid) s where s.what = 'crash') or exists (select 1 from public.admin_story(pid) s where s.what = 'start') then raise exception 'FAILED: the story of a project'; end if;
  if not exists (select 1 from public.admin_story('run_check1') s where s.what = 'run') or not exists (select 1 from public.admin_story(req::text) s where s.what = 'server: ai') then raise exception 'FAILED: the story of a run or a request'; end if;
  begin perform * from public.admin_story('nobody@example.invalid'); ok := false; exception when others then ok := sqlerrm like 'nobody and nothing%'; end;
  if not ok then raise exception 'FAILED: a story of nobody'; end if;
  select * into r from public.admin_troubles('1 day') t where t.problem = 'page error · x is # long';
  if r.people is distinct from 2 or r.times <> 2 then raise exception 'FAILED: the same trouble of two people is not counted as one: %', r; end if;
  select * into r from public.admin_health('1 day') h where h.area = 'AI model' and h.name = 'draw two';
  if r.times is distinct from 2 or r.failed <> 1 or r.failed_pct <> 50 or r.usual_secs <> 50 or r.credits_each <> 9 then raise exception 'FAILED: how a model does: %', r; end if;

  raise exception 'ALL LOG CHECKS PASSED (nothing was saved)';
end $$;
