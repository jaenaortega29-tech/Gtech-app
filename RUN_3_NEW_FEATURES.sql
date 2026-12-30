-- Run once, after 23 (or after RUN_1 / RUN_2). Adds the Risk register (More > Risk register).
-- Safe to run twice.
create table if not exists risks (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references sites(id) on delete cascade,
  title text not null,
  category text default 'other',
  likelihood int not null default 3 check (likelihood between 1 and 5),
  impact int not null default 3 check (impact between 1 and 5),
  score int generated always as (likelihood * impact) stored,
  mitigation text,
  owner text,
  status text default 'open',
  due_date date,
  created_at timestamptz default now()
);
create index if not exists risks_site_idx on risks (site_id);
alter table risks enable row level security;
drop policy if exists "staff rw" on risks;
create policy "staff rw" on risks for all to authenticated
  using (app_role() <> 'client' and site_id in (select my_sites()))
  with check (app_role() <> 'client' and site_id in (select my_sites()));
