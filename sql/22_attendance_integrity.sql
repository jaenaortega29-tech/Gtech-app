-- Run after 21. Safe to run more than once.
-- Attendance integrity: worker photos, ghost-worker approval, server-side sign in/out (server clock + geofence), manual-entry flags,
-- spot checks, physical headcounts, manager corrections.

alter table workers add column if not exists approved boolean default true;     -- existing workers stay approved
alter table workers alter column approved set default false;                    -- new workers wait for approval
alter table workers add column if not exists photo_path text, add column if not exists approved_by uuid references profiles(id), add column if not exists approved_at timestamptz;

alter table attendance add column if not exists in_method text, add column if not exists out_method text,
  add column if not exists in_reason text, add column if not exists out_reason text,
  add column if not exists flags text[] not null default '{}',
  add column if not exists out_marked_by uuid references profiles(id),
  add column if not exists corrected_by uuid references profiles(id), add column if not exists corrected_at timestamptz, add column if not exists correction_reason text;

-- Foreman can add workers but cannot approve them, change a rate, or change a badge code. Managers and the contractor approve.
create or replace function workers_guard() returns trigger language plpgsql as $$
declare mgr boolean := app_role() in ('contractor','site_manager');
begin
  if tg_op = 'INSERT' then
    if mgr then new.approved := coalesce(new.approved, true); else new.approved := false; end if;
    if new.approved then new.approved_by := auth.uid(); new.approved_at := now(); end if;
  else
    if not mgr then new.approved := old.approved; new.daily_rate := old.daily_rate; new.qr_code := old.qr_code; new.site_id := old.site_id;
    elsif new.approved and not coalesce(old.approved, false) then new.approved_by := auth.uid(); new.approved_at := now(); end if;
  end if;
  return new;
end $$;
drop trigger if exists trg_workers_guard on workers;
create trigger trg_workers_guard before insert or update on workers for each row execute function workers_guard();

-- Sign in and out only through the functions below: no direct writes to attendance from the app.
drop policy if exists "write" on attendance; drop policy if exists "staff rw" on attendance;
drop policy if exists "att manager fix" on attendance;

create or replace function _dist_m(a1 double precision, b1 double precision, a2 double precision, b2 double precision) returns double precision
language sql immutable as $$
  select 2 * 6371000 * asin(sqrt(power(sin(radians(a2 - a1) / 2), 2) + cos(radians(a1)) * cos(radians(a2)) * power(sin(radians(b2 - b1) / 2), 2)))
$$;

-- p_method: 'qr' (badge scanned and photo confirmed) or 'manual' (needs a reason, and is flagged)
create or replace function mark_attendance(p_worker uuid, p_kind text, p_lat double precision, p_lng double precision, p_acc double precision, p_method text, p_reason text)
returns jsonb language plpgsql security definer set search_path=public as $$
declare w workers; s sites; a attendance; d double precision; fl text[] := '{}'; nowt timestamptz := now(); td date := (now() at time zone 'Africa/Nairobi')::date;
begin
  if app_role() not in ('contractor','site_manager','foreman') then raise exception 'Not allowed'; end if;
  select * into w from workers where id = p_worker; if not found then raise exception 'Worker not found'; end if;
  if w.site_id not in (select my_sites()) then raise exception 'Not your site'; end if;
  if not coalesce(w.active, true) then raise exception 'This worker is not active'; end if;
  if not coalesce(w.approved, false) then raise exception 'This worker is waiting for the site manager to approve them'; end if;
  if p_kind not in ('in','out') then raise exception 'Bad action'; end if;
  if p_method not in ('qr','manual') then raise exception 'Bad method'; end if;
  if p_method = 'manual' then
    if coalesce(trim(p_reason), '') = '' then raise exception 'Give a reason for signing without the badge'; end if;
    fl := fl || 'manual';
  end if;
  if p_lat is null or p_lng is null then raise exception 'Your location is needed. Allow location access.'; end if;
  select * into s from sites where id = w.site_id;
  if s.lat is null or s.lng is null then fl := fl || 'site_not_located';
  else
    d := _dist_m(p_lat, p_lng, s.lat, s.lng);
    if d > coalesce(s.radius_m, 150) + least(coalesce(p_acc, 0), 100) then raise exception 'You are % m from the site. Move onto the site to sign people in or out.', round(d); end if;
  end if;
  if coalesce(p_acc, 0) > 100 then fl := fl || 'low_accuracy'; end if;

  select * into a from attendance where worker_id = p_worker and work_date = td;
  if p_kind = 'in' then
    if found then raise exception 'Already signed in today at %', to_char(a.time_in at time zone 'Africa/Nairobi', 'HH24:MI'); end if;
    insert into attendance (worker_id, site_id, work_date, time_in, in_lat, in_lng, marked_by, in_method, in_reason, flags)
      values (p_worker, w.site_id, td, nowt, p_lat, p_lng, auth.uid(), p_method, nullif(trim(coalesce(p_reason, '')), ''), fl) returning * into a;
  else
    if not found or a.time_in is null then raise exception 'This worker has not signed in today'; end if;
    if a.time_out is not null then raise exception 'Already signed out today'; end if;
    if nowt - a.time_in < interval '30 minutes' then fl := fl || 'short_shift'; end if;
    update attendance set time_out = nowt, out_lat = p_lat, out_lng = p_lng, out_method = p_method, out_marked_by = auth.uid(),
      out_reason = nullif(trim(coalesce(p_reason, '')), ''), flags = (select coalesce(array_agg(distinct f), '{}') from unnest(flags || fl) f)
      where id = a.id returning * into a;
  end if;
  return jsonb_build_object('id', a.id, 'worker', w.full_name, 'kind', p_kind, 'at', nowt, 'flags', a.flags);
end $$;
grant execute on function mark_attendance(uuid, text, double precision, double precision, double precision, text, text) to authenticated;

-- Manager corrections always need a reason and leave a visible 'corrected' flag
create or replace function fix_attendance(p_id uuid, p_in timestamptz, p_out timestamptz, p_reason text) returns void
language plpgsql security definer set search_path=public as $$
declare a attendance;
begin
  if app_role() not in ('contractor','site_manager') then raise exception 'Only the site manager or contractor can correct attendance'; end if;
  select * into a from attendance where id = p_id; if not found then raise exception 'Record not found'; end if;
  if a.site_id not in (select my_sites()) then raise exception 'Not your site'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'Give a reason for the correction'; end if;
  if p_in is not null and p_out is not null and p_out <= p_in then raise exception 'Sign-out must be after sign-in'; end if;
  update attendance set time_in = coalesce(p_in, time_in), time_out = coalesce(p_out, time_out), corrected_by = auth.uid(), corrected_at = now(), correction_reason = trim(p_reason),
    flags = (select coalesce(array_agg(distinct f), '{}') from unnest(flags || array['corrected']) f) where id = p_id;
end $$;
grant execute on function fix_attendance(uuid, timestamptz, timestamptz, text) to authenticated;

-- End of day: close everyone still signed in. Managers and contractor only, so the foreman cannot leave people "present" all day.
create or replace function close_day(p_site uuid, p_out timestamptz) returns int
language plpgsql security definer set search_path=public as $$
declare n int; td date := (now() at time zone 'Africa/Nairobi')::date;
begin
  if app_role() not in ('contractor','site_manager') then raise exception 'Only the site manager or contractor can close the day'; end if;
  if p_site not in (select my_sites()) then raise exception 'Not your site'; end if;
  update attendance set time_out = greatest(p_out, time_in + interval '1 minute'), out_method = 'manager', out_marked_by = auth.uid(),
    flags = (select coalesce(array_agg(distinct f), '{}') from unnest(flags || array['closed_by_manager']) f)
    where site_id = p_site and work_date = td and time_in is not null and time_out is null;
  get diagnostics n = row_count; return n;
end $$;
grant execute on function close_day(uuid, timestamptz) to authenticated;

-- Physical headcount: someone other than the foreman counts the people on site and the system compares it with who is signed in
create table if not exists headcount_checks (
  id uuid primary key default gen_random_uuid(), site_id uuid not null references sites(id) on delete cascade,
  counted int not null check (counted >= 0), signed_in int not null, note text,
  checked_by uuid references profiles(id) default auth.uid(), created_at timestamptz default now());
create table if not exists spot_checks (
  id uuid primary key default gen_random_uuid(), site_id uuid not null references sites(id) on delete cascade,
  worker_id uuid not null references workers(id) on delete cascade, attendance_id uuid references attendance(id) on delete set null,
  asked_by uuid references profiles(id) default auth.uid(), asked_at timestamptz default now(),
  result text check (result in ('found','not_found')), answered_at timestamptz);
alter table headcount_checks enable row level security; alter table spot_checks enable row level security;
drop policy if exists "hc read" on headcount_checks; drop policy if exists "sc read" on spot_checks;
create policy "hc read" on headcount_checks for select to authenticated using (app_role() in ('contractor','site_manager','qs') and site_id in (select my_sites()));
create policy "sc read" on spot_checks for select to authenticated using (app_role() in ('contractor','site_manager','qs') and site_id in (select my_sites()));

create or replace function log_headcount(p_site uuid, p_counted int, p_note text) returns jsonb
language plpgsql security definer set search_path=public as $$
declare n int; td date := (now() at time zone 'Africa/Nairobi')::date;
begin
  if app_role() not in ('contractor','site_manager') then raise exception 'Only the site manager or contractor can log a headcount'; end if;
  if p_site not in (select my_sites()) then raise exception 'Not your site'; end if;
  select count(*) into n from attendance where site_id = p_site and work_date = td and time_in is not null and time_out is null;
  insert into headcount_checks (site_id, counted, signed_in, note) values (p_site, p_counted, n, nullif(trim(coalesce(p_note, '')), ''));
  return jsonb_build_object('counted', p_counted, 'signed_in', n, 'difference', n - p_counted);
end $$;
grant execute on function log_headcount(uuid, int, text) to authenticated;

-- Spot check: pick workers who are signed in right now, at random. The checker walks to them and confirms they are really there.
create or replace function start_spot_check(p_site uuid, p_count int) returns setof spot_checks
language plpgsql security definer set search_path=public as $$
declare td date := (now() at time zone 'Africa/Nairobi')::date;
begin
  if app_role() not in ('contractor','site_manager') then raise exception 'Only the site manager or contractor can run a spot check'; end if;
  if p_site not in (select my_sites()) then raise exception 'Not your site'; end if;
  return query insert into spot_checks (site_id, worker_id, attendance_id)
    select a.site_id, a.worker_id, a.id from attendance a where a.site_id = p_site and a.work_date = td and a.time_in is not null and a.time_out is null
    order by random() limit greatest(1, least(coalesce(p_count, 3), 10)) returning *;
end $$;
grant execute on function start_spot_check(uuid, int) to authenticated;

create or replace function answer_spot_check(p_id uuid, p_result text) returns void
language plpgsql security definer set search_path=public as $$
declare c spot_checks;
begin
  if app_role() not in ('contractor','site_manager') then raise exception 'Not allowed'; end if;
  if p_result not in ('found','not_found') then raise exception 'Bad result'; end if;
  select * into c from spot_checks where id = p_id; if not found then raise exception 'Not found'; end if;
  if c.site_id not in (select my_sites()) then raise exception 'Not your site'; end if;
  update spot_checks set result = p_result, answered_at = now() where id = p_id;
  if p_result = 'not_found' and c.attendance_id is not null then
    update attendance set flags = (select coalesce(array_agg(distinct f), '{}') from unnest(flags || array['failed_spotcheck']) f) where id = c.attendance_id;
  end if;
end $$;
grant execute on function answer_spot_check(uuid, text) to authenticated;

-- Per person who marks attendance: how much was done by hand, and how many spot checks failed
create or replace view v_attendance_integrity with (security_invoker = true) as
select a.site_id, a.marked_by, count(*) as entries,
  count(*) filter (where 'manual' = any(a.flags)) as manual_entries,
  count(*) filter (where 'failed_spotcheck' = any(a.flags)) as failed_checks,
  count(*) filter (where a.time_in is not null and a.time_out is null and a.work_date < (now() at time zone 'Africa/Nairobi')::date) as no_signout
from attendance a group by a.site_id, a.marked_by;
grant select on v_attendance_integrity to authenticated;
