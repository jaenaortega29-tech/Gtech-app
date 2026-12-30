alter table sites add column if not exists status_reason text, add column if not exists deleted_at timestamptz;
create table if not exists cost_entries (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references sites(id) on delete cascade,
  entry_date date, date_note text,
  supplier text not null, section text not null default 'General',
  description text not null, amount numeric not null,
  created_by uuid default auth.uid(), created_at timestamptz default now());
alter table cost_entries enable row level security;
drop policy if exists "cost staff" on cost_entries;
create policy "cost staff" on cost_entries for all to authenticated
  using (app_role() in ('contractor','qs','site_manager') and site_id in (select my_sites()))
  with check (app_role() in ('contractor','qs','site_manager') and site_id in (select my_sites()));
