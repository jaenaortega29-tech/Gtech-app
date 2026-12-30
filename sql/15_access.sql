-- Run after 14. Safe to run more than once.
-- Public landing list, one open starter site, and contractor-granted site access.
alter table sites add column if not exists is_open boolean default false;
alter table profiles add column if not exists all_sites boolean default false;  -- e.g. a QS or accountant who works across every site

insert into sites (name, location, status, is_open)
select 'Main Site', 'Edit this in More > Sites', 'active', true where not exists (select 1 from sites);
update sites set is_open = true where id = (select id from sites order by created_at limit 1) and not exists (select 1 from sites where is_open);

-- Who can open which site: contractor = all; open sites = everyone signed in; the rest only if the contractor granted it
create or replace function my_sites() returns setof uuid language sql stable security definer set search_path=public as $$
  select id from sites where app_role() = 'contractor'
  union select id from sites where is_open and auth.uid() is not null
  union select id from sites where client_id = auth.uid()
  union select site_id from site_members where user_id = auth.uid()
  union select s.id from sites s where exists (select 1 from profiles p where p.id = auth.uid() and p.all_sites and p.role = 'qs')
$$;

-- Safe public list for the landing page (names only, no records)
create or replace function public_sites() returns table (id uuid, name text, location text, project_type text, is_open boolean)
language sql stable security definer set search_path=public as $$
  select id, name, location, project_type, coalesce(is_open, false) from sites where coalesce(status, 'active') <> 'archived' order by name
$$;
grant execute on function public_sites() to anon, authenticated;

create table if not exists site_access_requests (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references sites(id) on delete cascade,
  user_id uuid not null references profiles(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending','approved','denied')),
  created_at timestamptz default now(), unique (site_id, user_id)
);
alter table site_access_requests enable row level security;
drop policy if exists "req read" on site_access_requests;
create policy "req read" on site_access_requests for select to authenticated using (user_id = auth.uid() or app_role() = 'contractor');

create or replace function request_site_access(p_site uuid) returns void language plpgsql security definer set search_path=public as $$
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  insert into site_access_requests (site_id, user_id) values (p_site, auth.uid())
  on conflict (site_id, user_id) do update set status = 'pending', created_at = now() where site_access_requests.status <> 'approved';
end $$;

create or replace function review_site_access(p_id uuid, p_ok boolean) returns void language plpgsql security definer set search_path=public as $$
declare r site_access_requests;
begin
  if app_role() is distinct from 'contractor' then raise exception 'Only the contractor can do this'; end if;
  update site_access_requests set status = case when p_ok then 'approved' else 'denied' end where id = p_id returning * into r;
  if p_ok and r.id is not null then insert into site_members (site_id, user_id) values (r.site_id, r.user_id) on conflict do nothing; end if;
end $$;
