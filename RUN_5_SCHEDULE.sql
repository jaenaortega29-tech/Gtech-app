-- RUN_5_SCHEDULE.sql: Schedule, Gantt, Programme, Extension of time, S-curve. Run once in Supabase SQL Editor.
-- Programme of works: tasks, dependencies, baseline, progress. Run once after 25.
create table if not exists site_tasks (
 id uuid primary key default gen_random_uuid(),
 site_id uuid not null references sites(id) on delete cascade,
 name text not null, phase text,
 start_date date not null, end_date date not null,
 baseline_start date, baseline_end date,
 progress int not null default 0 check (progress between 0 and 100),
 depends_on uuid references site_tasks(id) on delete set null,
 is_milestone boolean not null default false,
 assigned_to uuid references profiles(id), notes text,
 sort int not null default 0,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 check (end_date >= start_date));
create index if not exists site_tasks_site_idx on site_tasks(site_id,start_date);
alter table site_tasks enable row level security;
drop policy if exists "task read" on site_tasks; drop policy if exists "task write" on site_tasks; drop policy if exists "task foreman progress" on site_tasks;
create policy "task read" on site_tasks for select to authenticated using (site_id in (select my_sites()));
create policy "task write" on site_tasks for all to authenticated
 using (app_role() in ('contractor','site_manager') and site_id in (select my_sites()))
 with check (app_role() in ('contractor','site_manager') and site_id in (select my_sites()));
create policy "task foreman progress" on site_tasks for update to authenticated
 using (app_role()='foreman' and site_id in (select my_sites()))
 with check (app_role()='foreman' and site_id in (select my_sites()));

-- Extension of Time (EOT) claims. Run once after 26.
create table if not exists site_eot (
 id uuid primary key default gen_random_uuid(),
 site_id uuid not null references sites(id) on delete cascade,
 event_date date not null default current_date,
 cause text not null, days_claimed int not null check (days_claimed > 0),
 days_granted int, status text not null default 'pending' check (status in ('pending','approved','rejected')),
 decision_note text, raised_by uuid default auth.uid(),
 created_at timestamptz not null default now());
alter table site_eot enable row level security;
drop policy if exists "eot read" on site_eot; drop policy if exists "eot write" on site_eot;
create policy "eot read" on site_eot for select to authenticated using (site_id in (select my_sites()));
create policy "eot write" on site_eot for all to authenticated
 using (app_role() in ('contractor','site_manager','qs') and site_id in (select my_sites()))
 with check (app_role() in ('contractor','site_manager','qs') and site_id in (select my_sites()));
