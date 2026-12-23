-- Posted schedule (30 Nov - 13 Dec 2026) and group chat swap requests (week of 7-13 Dec 2026).
-- Columns mirror the two CSV files in the repo root.

create table public.posted_schedule (
  shift_id               text primary key,
  shift_date             date not null,
  shift_start            time not null,
  shift_end              time not null,
  shift_hours            numeric(4,1) not null,
  shift_type             text not null check (shift_type in ('opening', 'mid', 'closing')),
  shift_role             text not null check (shift_role in ('barista', 'shift_supervisor')),
  station                text not null check (station in ('bar', 'register')),
  partner_id             text not null,
  partner_name           text not null,
  is_minor               boolean not null,
  partner_age            integer not null,
  bar_trained            boolean not null,
  register_trained       boolean not null,
  key_holder             boolean not null,
  supervisor_trained     boolean not null,
  weekly_scheduled_hours integer not null
);

create index posted_schedule_partner_idx on public.posted_schedule (partner_id, shift_date);

-- No foreign key to posted_schedule: some requests name shifts or partners
-- that are not on the schedule (see Rule 6 in the spec), and they must still load.
create table public.swap_requests (
  request_id              text primary key,
  posted_at               timestamp not null,
  requesting_partner_id   text not null,
  requesting_partner_name text not null,
  covering_partner_id     text,
  covering_partner_name   text,
  swap_type               text not null check (swap_type in ('giveaway', 'trade')),
  shift_id                text not null,
  shift_date              date not null,
  shift_start             time not null,
  shift_end               time not null,
  shift_role              text not null,
  station                 text not null,
  return_shift_id         text,
  chat_message            text not null,
  supervisor_reaction     text not null check (supervisor_reaction in ('none', 'thumbs_up'))
);

-- Row level security on, with no policies: only the service role and the
-- dashboard can read these tables until you add policies for app users.
alter table public.posted_schedule enable row level security;
alter table public.swap_requests   enable row level security;
