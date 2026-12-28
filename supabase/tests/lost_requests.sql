-- Checks that credits on hold for work that stopped halfway come back (0009_lost_requests.sql). Paste into Supabase → SQL Editor and run.
-- It makes two temporary users, and the error at the end undoes everything:
--   "ALL LOST REQUEST CHECKS PASSED" = good. Any other message names the check that failed.
do $$
declare
  a uuid := gen_random_uuid(); b uuid := gen_random_uuid(); full_a numeric; h1 bigint; h2 bigint; h3 bigint; h4 bigint; back numeric; ok boolean; me text := current_user;
  r1 uuid := gen_random_uuid(); r2 uuid := gen_random_uuid(); r3 uuid := gen_random_uuid();
begin
  insert into auth.users (id, email) values (a, 'lost-check-' || a || '@example.invalid'), (b, 'lost-check-' || b || '@example.invalid');
  perform public.refresh_credits(a); perform public.refresh_credits(b);
  perform public.settle_credits((public.hold_credits(a, 1)->>'hold_id')::bigint, 0);
  select monthly_balance + extra_balance into full_a from public.credit_accounts where user_id = a;

  h1 := (public.hold_credits(a, 20)->>'hold_id')::bigint; insert into public.ai_requests (user_id, id, beat, hold) values (a, r1, now() - interval '2 seconds', h1);
  if public.release_lost(a) <> 0 then raise exception 'FAILED: work that is going on lost its hold'; end if;

  h2 := (public.hold_credits(a, 10)->>'hold_id')::bigint; insert into public.ai_requests (user_id, id, beat, hold) values (a, r2, now() - interval '40 seconds', h2);
  h3 := (public.hold_credits(b, 7)->>'hold_id')::bigint; insert into public.ai_requests (user_id, id, beat, hold) values (b, r3, now() - interval '40 seconds', h3);
  back := public.release_lost(a);
  if back <> 10 then raise exception 'FAILED: % given back, not 10', back; end if;
  if (select monthly_balance + extra_balance from public.credit_accounts where user_id = a) <> full_a - 20 then raise exception 'FAILED: the balance is wrong after giving back'; end if;
  if not exists (select 1 from public.credit_ledger where id = h1 and kind = 'hold') or exists (select 1 from public.credit_ledger where id = h2) then raise exception 'FAILED: the wrong hold was taken away'; end if;
  if not exists (select 1 from public.credit_ledger where id = h3 and kind = 'hold') then raise exception 'FAILED: a hold of somebody else was touched'; end if;
  if public.release_lost(a) <> 0 then raise exception 'FAILED: given back twice'; end if;

  -- a finished request keeps its charge, however old its beat is
  perform public.settle_credits(h1, 5, 'x', 'y', 1, 0, 1, 0.01); update public.ai_requests set status = 200, beat = now() - interval '1 hour' where id = r1;
  if public.release_lost(a) <> 0 or (select monthly_balance + extra_balance from public.credit_accounts where user_id = a) <> full_a - 5 then raise exception 'FAILED: a charge was given back'; end if;

  -- a hold without a request (speech, or from before this): after a quarter of an hour
  h4 := (public.hold_credits(a, 3)->>'hold_id')::bigint;
  if public.release_lost(a) <> 0 then raise exception 'FAILED: a new hold was taken away'; end if;
  update public.credit_ledger set created_at = now() - interval '16 minutes' where id = h4;
  if public.release_lost(a) <> 3 then raise exception 'FAILED: an old hold stayed'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform public.release_lost(a); ok := false; exception when insufficient_privilege then ok := true; end;
  execute format('set local role %I', me);
  if not ok then raise exception 'FAILED: a person can call it'; end if;
  raise exception 'ALL LOST REQUEST CHECKS PASSED (nothing was kept)';
end $$;
