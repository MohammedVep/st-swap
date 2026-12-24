-- Live approval board: late requests, manager decisions, and a version number that
-- open boards watch over Realtime.

alter table public.swap_requests
  add column source text not null default 'export' check (source in ('export', 'late'));

-- Details a manager fills in on a pending request (a cover, or a mistyped return shift).
create table public.swap_fixes (
  request_id          text primary key references public.swap_requests on delete cascade,
  covering_partner_id text,
  return_shift_id     text,
  updated_at          timestamptz not null default now()
);

-- Final decisions. "findings" is what the rules said at that moment.
create table public.swap_decisions (
  request_id          text primary key references public.swap_requests on delete cascade,
  decision            text not null check (decision in ('confirmed', 'turned_down')),
  covering_partner_id text,
  return_shift_id     text,
  check_status        text not null check (check_status in ('approved', 'pending', 'blocked')),
  findings            jsonb not null default '[]',
  decided_at          timestamptz not null default clock_timestamp()
);

create table public.board_state (
  id         boolean primary key default true check (id),
  version    bigint not null default 1,
  updated_at timestamptz not null default now()
);
insert into public.board_state default values;

create function public.bump_board_version() returns trigger
language plpgsql set search_path = '' as $$
begin
  update public.board_state set version = version + 1, updated_at = now() where id;
  return null;
end $$;

create trigger bump after insert or update or delete on public.posted_schedule
  for each statement execute function public.bump_board_version();
create trigger bump after insert or update or delete on public.swap_requests
  for each statement execute function public.bump_board_version();
create trigger bump after insert or update or delete on public.swap_fixes
  for each statement execute function public.bump_board_version();
create trigger bump after insert or update or delete on public.swap_decisions
  for each statement execute function public.bump_board_version();

-- One write at a time: the app checks the rules against version N, and the write only
-- lands if the board is still at N. Two managers can't confirm conflicting swaps.
create function public.board_write(p_version bigint, p_action text, p_request_id text, p_data jsonb default '{}')
returns void language plpgsql set search_path = '' as $$
declare v bigint;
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
  else
    raise exception 'unknown action %', p_action;
  end if;
end $$;
revoke execute on function public.board_write(bigint, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.board_write(bigint, text, text, jsonb) to service_role;

alter table public.swap_fixes     enable row level security;
alter table public.swap_decisions enable row level security;
alter table public.board_state    enable row level security;
grant select, insert, update, delete on public.swap_fixes, public.swap_decisions, public.board_state to service_role;

-- The browser may read only the version number. Partner data stays behind the server.
grant select on public.board_state to anon;
create policy "anyone can read the board version" on public.board_state for select to anon using (true);
alter publication supabase_realtime add table public.board_state;

-- Private bucket for the original CSV files.
insert into storage.buckets (id, name, public) values ('store-data', 'store-data', false)
on conflict (id) do nothing;
