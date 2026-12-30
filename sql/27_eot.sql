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
