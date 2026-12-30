-- Run after 19. Safe to run more than once.
-- Daily report review, client weekly summary, security log, rectification notices, upcoming-work requirements.
alter table daily_reports add column if not exists contractor_comment text, add column if not exists next_work text,
  add column if not exists reviewed_by uuid references profiles(id), add column if not exists reviewed_at timestamptz;

create table if not exists guard_shifts (
  id uuid primary key default gen_random_uuid(), site_id uuid not null references sites(id) on delete cascade,
  guard_name text not null, shift_date date not null default current_date,
  started_at timestamptz, ended_at timestamptz, note text,
  created_by uuid references profiles(id) default auth.uid(), created_at timestamptz default now());
create table if not exists weekly_client_reports (
  id uuid primary key default gen_random_uuid(), site_id uuid not null references sites(id) on delete cascade,
  week_start date not null, work_text text, trades_text text, amounts_text text, access_text text, note text, next_week text,
  status text not null default 'draft' check (status in ('draft','released')),
  released_at timestamptz, released_by uuid references profiles(id), updated_at timestamptz default now(),
  unique (site_id, week_start));
create table if not exists rectification_notices (
  id uuid primary key default gen_random_uuid(), site_id uuid not null references sites(id) on delete cascade,
  notice_no text, raised_by uuid references profiles(id) default auth.uid(), raised_by_role text,
  location text not null, description text not null, photo_path text,
  status text not null default 'open' check (status in ('open','instructed','fixed','closed')),
  instruction text, assigned_to text, due_date date, instructed_at timestamptz,
  fixed_on date, fix_note text, fix_photo_path text, closed_on date, client_comment text,
  created_at timestamptz default now());
create table if not exists work_requirements (
  id uuid primary key default gen_random_uuid(), site_id uuid not null references sites(id) on delete cascade,
  upcoming_work text not null, needed_by date, requirements text not null,
  status text not null default 'submitted' check (status in ('submitted','approved','returned')),
  contractor_additions text, decided_by uuid references profiles(id), decided_at timestamptz,
  created_by uuid references profiles(id) default auth.uid(), created_at timestamptz default now());

alter table guard_shifts enable row level security; alter table weekly_client_reports enable row level security;
alter table rectification_notices enable row level security; alter table work_requirements enable row level security;

drop policy if exists "gs field" on guard_shifts; drop policy if exists "gs qs read" on guard_shifts;
create policy "gs field" on guard_shifts for all to authenticated
  using (app_role() in ('contractor','site_manager','foreman') and site_id in (select my_sites()))
  with check (app_role() in ('contractor','site_manager','foreman') and site_id in (select my_sites()));
create policy "gs qs read" on guard_shifts for select to authenticated using (app_role() = 'qs' and site_id in (select my_sites()));

drop policy if exists "wcr manage" on weekly_client_reports; drop policy if exists "wcr client read" on weekly_client_reports;
create policy "wcr manage" on weekly_client_reports for all to authenticated
  using (app_role() in ('contractor','site_manager','qs') and site_id in (select my_sites()))
  with check (app_role() in ('contractor','site_manager','qs') and site_id in (select my_sites()));
create policy "wcr client read" on weekly_client_reports for select to authenticated using (status = 'released' and site_id in (select my_client_sites()));

drop policy if exists "rn staff" on rectification_notices; drop policy if exists "rn client read" on rectification_notices;
drop policy if exists "rn client add" on rectification_notices; drop policy if exists "rn client update" on rectification_notices;
create policy "rn staff" on rectification_notices for all to authenticated
  using (app_role() in ('contractor','site_manager','foreman','qs') and site_id in (select my_sites()))
  with check (app_role() in ('contractor','site_manager','foreman','qs') and site_id in (select my_sites()));
create policy "rn client read" on rectification_notices for select to authenticated using (site_id in (select my_client_sites()));
create policy "rn client add" on rectification_notices for insert to authenticated
  with check (app_role() = 'client' and site_id in (select my_client_sites()) and raised_by = auth.uid());
create policy "rn client update" on rectification_notices for update to authenticated
  using (app_role() = 'client' and site_id in (select my_client_sites())) with check (app_role() = 'client' and site_id in (select my_client_sites()));

drop policy if exists "wr staff" on work_requirements; drop policy if exists "wr client read" on work_requirements;
create policy "wr staff" on work_requirements for all to authenticated
  using (app_role() in ('contractor','site_manager','foreman','qs') and site_id in (select my_sites()))
  with check (app_role() in ('contractor','site_manager','foreman','qs') and site_id in (select my_sites()));
create policy "wr client read" on work_requirements for select to authenticated using (status = 'approved' and site_id in (select my_client_sites()));
