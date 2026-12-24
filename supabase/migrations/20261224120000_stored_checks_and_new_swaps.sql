-- Every request's result (status, rule IDs, reason) is stored here; the board lists from it.
create table public.swap_checks (
  request_id    text primary key references public.swap_requests on delete cascade,
  status        text not null check (status in ('approved', 'pending', 'blocked')),
  rule_ids      text[] not null default '{}',
  reason        text not null default '',
  findings      jsonb not null default '[]',
  board_version bigint not null,  -- the board version these results were worked out at
  ruleset       integer not null, -- RULESET in lib/rules.ts
  checked_at    timestamptz not null default now()
);
alter table public.swap_checks enable row level security;
grant select, insert, update, delete on public.swap_checks to service_role;

-- One set of status words across the project: approved, pending, blocked.
alter table public.swap_decisions drop constraint swap_decisions_decision_check;
update public.swap_decisions
  set decision = case decision when 'confirmed' then 'approved' when 'turned_down' then 'blocked' else decision end;
alter table public.swap_decisions add constraint swap_decisions_decision_check check (decision in ('approved', 'blocked'));

-- Requests a manager adds on the board.
alter table public.swap_requests drop constraint swap_requests_source_check;
alter table public.swap_requests add constraint swap_requests_source_check check (source in ('export', 'late', 'form'));

drop function public.board_write(bigint, text, text, jsonb);
create function public.board_write(p_version bigint, p_action text, p_request_id text, p_data jsonb default '{}')
returns text language plpgsql set search_path = '' as $$
declare v bigint; new_id text := p_request_id;
begin
  select version into v from public.board_state where id for update;
  if v <> p_version then
    raise exception 'stale_board';
  end if;
  if p_action = 'decide' then
    insert into public.swap_decisions
      (request_id, decision, covering_partner_id, return_shift_id, check_status, findings)
    values (p_request_id, p_data->>'decision', p_data->>'covering_partner_id', p_data->>'return_shift_id',
            p_data->>'check_status', coalesce(p_data->'findings', '[]'));
  elsif p_action = 'reopen' then
    delete from public.swap_decisions where request_id = p_request_id;
  elsif p_action = 'fix' then
    insert into public.swap_fixes (request_id, covering_partner_id, return_shift_id)
    values (p_request_id, p_data->>'covering_partner_id', p_data->>'return_shift_id')
    on conflict (request_id) do update set covering_partner_id = excluded.covering_partner_id,
      return_shift_id = excluded.return_shift_id, updated_at = now();
  elsif p_action = 'clear_fix' then
    delete from public.swap_fixes where request_id = p_request_id;
  elsif p_action = 'create' then
    select 'NEW-' || lpad((coalesce(max(substring(request_id from 5)::int), 0) + 1)::text, 3, '0') into new_id
      from public.swap_requests where source = 'form';
    insert into public.swap_requests
      (request_id, posted_at, requesting_partner_id, requesting_partner_name, covering_partner_id, covering_partner_name,
       swap_type, shift_id, shift_date, shift_start, shift_end, shift_role, station, return_shift_id,
       chat_message, supervisor_reaction, source)
    select new_id, now(), p_data->>'requesting_partner_id', p_data->>'requesting_partner_name',
           p_data->>'covering_partner_id', p_data->>'covering_partner_name', p_data->>'swap_type',
           s.shift_id, s.shift_date, s.shift_start, s.shift_end, s.shift_role, s.station, p_data->>'return_shift_id',
           coalesce(p_data->>'chat_message', ''), 'none', 'form'
      from public.posted_schedule s where s.shift_id = p_data->>'shift_id';
    if not found then raise exception 'unknown shift'; end if;
  elsif p_action = 'remove' then
    -- Only requests added on the board, and never one that is on the schedule.
    delete from public.swap_requests r where r.request_id = p_request_id and r.source = 'form'
      and not exists (select 1 from public.swap_decisions d where d.request_id = r.request_id);
  else
    raise exception 'unknown action %', p_action;
  end if;
  return new_id;
end $$;
revoke execute on function public.board_write(bigint, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.board_write(bigint, text, text, jsonb) to service_role;
