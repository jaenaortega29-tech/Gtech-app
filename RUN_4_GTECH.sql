-- GTech Structures add-on. Run once in Supabase SQL Editor. Safe to re-run.
-- Adds: company name, site details (floors etc.), the five GTech sites, foreman
-- photos / daily stations / headcount, and live site updates in the staff feed.

-- ---------- company (the name can be changed later in the app) ----------
create table if not exists company_settings (
  id int primary key default 1 check (id = 1),
  name text not null default 'GTech Structures',
  location text default 'Kiambu town', phone text, email text);
insert into company_settings (id) values (1) on conflict do nothing;
alter table company_settings enable row level security;
drop policy if exists co_read on company_settings;
create policy co_read on company_settings for select to anon, authenticated using (true);
drop policy if exists co_write on company_settings;
create policy co_write on company_settings for update to authenticated
  using (app_role() = 'contractor') with check (app_role() = 'contractor');
grant select on company_settings to anon, authenticated;

-- ---------- site details ----------
alter table sites
  add column if not exists location text,
  add column if not exists client_name text,
  add column if not exists floors int,
  add column if not exists units_per_floor int,
  add column if not exists bedrooms_per_unit int,
  add column if not exists completed_on date;

insert into sites (name, location, client_name, project_type, floors, units_per_floor, bedrooms_per_unit, status, scope)
select v.* from (values
  ('Ruthiruini Construction Site', 'Ruthiruini, Kiambu', 'Josephat Mbogwaka Njeri', 'building', 6, 4, 2, 'active', '6 floors, 4 two-bedroom units on each floor'),
  ('Riafai Town Site', 'Riafai town, Kiambu County', null, 'building', 6, null::int, null::int, 'active', '6 floors'),
  ('Dumberi Town Site', 'Dumberi town, Kiambu County', null, 'building', 6, null::int, null::int, 'active', '6 floors'),
  ('Kirigiti Stadium Site', 'Near Kirigiti Stadium, Kiambu', null, 'building', 5, null::int, null::int, 'active', '5 floors'),
  ('Spring Valley Renovation', 'Spring Valley', null, 'renovation', null::int, null::int, null::int, 'active', 'Renovation works')
) as v(name, location, client_name, project_type, floors, units_per_floor, bedrooms_per_unit, status, scope)
where not exists (select 1 from sites s where s.name = v.name);

update sites set name = 'Ruthiruini Construction Site', location = 'Ruthiruini, Kiambu'
 where name = 'Rothiroine Construction Site';

-- ---------- foreman profiles, daily stations, headcount ----------
alter table profiles add column if not exists avatar_path text;
insert into storage.buckets (id, name, public) values ('avatars', 'avatars', true) on conflict do nothing;
drop policy if exists avatars_read on storage.objects;
create policy avatars_read on storage.objects for select using (bucket_id = 'avatars');
drop policy if exists avatars_add on storage.objects;
create policy avatars_add on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and (app_role() = 'contractor' or name like auth.uid()::text || '%'));

create or replace function set_avatar(p_user uuid, p_path text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_user <> auth.uid() and app_role() <> 'contractor' then raise exception 'Not allowed'; end if;
  update profiles set avatar_path = p_path where id = p_user;
end $$;

create table if not exists foreman_plan (
  day date not null, foreman_id uuid not null references profiles(id) on delete cascade,
  site_id uuid not null references sites(id) on delete cascade,
  primary key (day, foreman_id, site_id));
create table if not exists foreman_visits (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references sites(id) on delete cascade,
  foreman_id uuid not null references profiles(id) on delete cascade,
  visit_date date not null, arrived_at timestamptz not null default now(),
  headcount int, supervision_note text, progress_note text,
  unique (site_id, foreman_id, visit_date));
alter table foreman_plan enable row level security;
alter table foreman_visits enable row level security;
drop policy if exists plan_read on foreman_plan;
create policy plan_read on foreman_plan for select to authenticated
  using (app_role() in ('contractor','site_manager') or foreman_id = auth.uid());
drop policy if exists plan_write on foreman_plan;
create policy plan_write on foreman_plan for all to authenticated
  using (app_role() in ('contractor','site_manager') and site_id in (select my_sites()))
  with check (app_role() in ('contractor','site_manager') and site_id in (select my_sites()));
drop policy if exists visits_read on foreman_visits;
create policy visits_read on foreman_visits for select to authenticated
  using (site_id in (select my_sites()) and app_role() <> 'client');

-- ---------- live updates into the site's staff feed (General chat) ----------
create or replace function post_feed(p_site uuid, p_sender uuid, p_body text, p_path text, p_type text, p_name text)
returns void language plpgsql security definer set search_path = public as $$
declare v_conv uuid;
begin
  if p_sender is null then return; end if;
  select id into v_conv from conversations where type = 'general' and site_id = p_site limit 1;
  if v_conv is null then return; end if;
  insert into messages (conversation_id, sender_id, body, tag, attachment_path, attachment_name, attachment_type)
  values (v_conv, p_sender, p_body, 'progress', p_path, p_name, p_type);
end $$;
revoke all on function post_feed(uuid, uuid, text, text, text, text) from public, anon, authenticated;

create or replace function feed_site_photo() returns trigger
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  select dr.site_id, dr.foreman_id, dr.stage, dr.progress_pct, s.name as sname into r
    from daily_reports dr join sites s on s.id = dr.site_id where dr.id = new.report_id;
  if r.site_id is null or coalesce(new.caption, '') like '[import]%' then return new; end if;   -- bulk-loaded photos do not flood the feed
  perform post_feed(r.site_id, coalesce(r.foreman_id, auth.uid()),
    '📷 ' || r.sname || coalesce(' · ' || replace(r.stage, '_', ' '), '') || coalesce(' · ' || r.progress_pct || '% complete', ''),
    'sp:' || new.storage_path, 'image/jpeg', coalesce(new.caption, 'Site photo'));
  return new;
exception when others then return new;   -- a feed problem must never block saving a photo
end $$;
drop trigger if exists site_photo_to_feed on daily_report_photos;
create trigger site_photo_to_feed after insert on daily_report_photos
  for each row execute function feed_site_photo();

-- A foreman (or manager) checks in at a site: records people on site and notes, and tells the feed.
create or replace function log_visit(p_site uuid, p_headcount int, p_supervision text, p_progress text)
returns void language plpgsql security definer set search_path = public as $$
declare v_day date := (now() at time zone 'Africa/Nairobi')::date; v_name text; v_site text;
begin
  if app_role() not in ('foreman','site_manager','contractor') then raise exception 'Not allowed'; end if;
  if p_site not in (select my_sites()) then raise exception 'You are not on that site'; end if;
  insert into foreman_visits (site_id, foreman_id, visit_date, headcount, supervision_note, progress_note)
  values (p_site, auth.uid(), v_day, p_headcount, nullif(p_supervision, ''), nullif(p_progress, ''))
  on conflict (site_id, foreman_id, visit_date) do update
    set headcount = excluded.headcount, supervision_note = excluded.supervision_note, progress_note = excluded.progress_note;
  select full_name into v_name from profiles where id = auth.uid();
  select name into v_site from sites where id = p_site;
  perform post_feed(p_site, auth.uid(),
    '📍 ' || coalesce(v_name, 'Foreman') || ' is at ' || v_site || ' · ' || coalesce(p_headcount::text, '?') || ' people on site'
      || coalesce(E'\nProgress: ' || nullif(p_progress, ''), '') || coalesce(E'\nSupervision: ' || nullif(p_supervision, ''), ''),
    null, null, null);
end $$;
grant execute on function log_visit(uuid, int, text, text), set_avatar(uuid, text) to authenticated;
