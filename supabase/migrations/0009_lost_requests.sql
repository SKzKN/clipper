-- A request whose worker was shut down in the middle (Supabase ends a worker after a while, whatever it is doing) gives its credits back.
-- Before this the credits it had put on hold stayed away for good, and the app waited minutes for an answer nobody was making.
-- While a request is being worked on, the function writes the time in `beat` every few seconds, and which hold belongs to it in `hold`.
-- Run once in Supabase → SQL Editor, before deploying the function. Safe to run again. Check it with supabase/tests/lost_requests.sql.
alter table public.ai_requests add column if not exists beat timestamptz;
alter table public.ai_requests add column if not exists hold bigint;

-- Gives back what is on hold for work that has stopped → how many credits. The function calls it before every new hold, and when
-- somebody asks again for an answer that is not coming.
create or replace function public.release_lost(p_user uuid)
returns numeric
language plpgsql security definer set search_path = '' as $$
declare h record; back numeric := 0;
begin
  for h in
    select c.id, -c.credits as held from public.credit_ledger c
     where c.user_id = p_user and c.kind = 'hold'
       and (c.created_at < now() - interval '15 minutes'   -- no worker lives that long
            or exists (select 1 from public.ai_requests r where r.user_id = p_user and r.hold = c.id and r.status is null and r.beat < now() - interval '25 seconds'))
     order by c.id for update skip locked                  -- being settled right now: not lost
  loop
    perform public.settle_credits(h.id, 0);
    back := back + h.held;
  end loop;
  return back;
end $$;
revoke all on function public.release_lost(uuid) from public, anon, authenticated;
grant execute on function public.release_lost(uuid) to service_role;
