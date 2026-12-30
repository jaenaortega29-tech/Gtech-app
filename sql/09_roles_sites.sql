-- Run after 08. New role set and site-by-site access.
--   Roles: contractor (owner, sees every site), site_manager, qs, foreman, client.
--   Everyone except the contractor can only see the sites they are assigned to (More > Site team).
-- Safe to run on a database that already has data: old roles are converted
--   general_head -> contractor, project_manager / stock_controller / engineer -> site_manager, accountant -> qs.

-- ============ ROLES ============
do $$ declare c text; begin
  for c in select conname from pg_constraint where conrelid = 'public.profiles'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%role%' loop
    execute format('alter table profiles drop constraint %I', c);
  end loop;
end $$;
update profiles set role = case role
  when 'general_head' then 'contractor' when 'project_manager' then 'site_manager' when 'stock_controller' then 'site_manager'
  when 'engineer' then 'site_manager' when 'accountant' then 'qs' else role end;
alter table profiles add constraint profiles_role_check check (role in ('contractor','site_manager','qs','foreman','client'));

create or replace function handle_new_user() returns trigger language plpgsql security definer set search_path=public as $$
begin
  insert into profiles (id, full_name, role) values (new.id, new.raw_user_meta_data->>'full_name',
    case when not exists (select 1 from profiles) then 'contractor' else 'client' end);
  return new;
end $$;

-- ============ SITE TEAM ============
create table if not exists site_members (
  site_id uuid not null references sites(id) on delete cascade,
  user_id uuid not null references profiles(id) on delete cascade,
  added_at timestamptz default now(),
  primary key (site_id, user_id)
);
-- keep people who were already linked to a site through the old single-site column
insert into site_members (site_id, user_id)
select site_id, id from profiles where site_id is not null and role in ('site_manager','qs','foreman') on conflict do nothing;

create or replace function my_sites() returns setof uuid language sql stable security definer set search_path=public as $$
  select id from sites where app_role() = 'contractor'
  union select id from sites where app_role() = 'client' and client_id = auth.uid()
  union select site_id from site_members where user_id = auth.uid() and app_role() in ('site_manager','qs','foreman')
$$;
-- who works on a site, for notifications (the contractor is always included)
create or replace function site_users(p_site uuid, p_roles text[]) returns uuid[] language sql stable security definer set search_path=public as $$
  select coalesce(array_agg(p.id), '{}') from profiles p where p.role = any(p_roles)
    and (p.role = 'contractor' or exists (select 1 from site_members m where m.user_id = p.id and m.site_id = p_site)) $$;
revoke all on function site_users(uuid, text[]) from public, anon, authenticated;
create or replace function shares_site(a uuid, b uuid) returns boolean language sql stable security definer set search_path=public as $$
  select exists (select 1 from profiles where id in (a, b) and role = 'contractor')
      or exists (select 1 from (select site_id, user_id from site_members union select id, client_id from sites where client_id is not null) x
                 join (select site_id, user_id from site_members union select id, client_id from sites where client_id is not null) y on x.site_id = y.site_id
                 where x.user_id = a and y.user_id = b) $$;

-- ============ SCHEMA TWEAKS FOR THE QUICK LEDGER ============
alter table material_receipts alter column supplier_id drop not null;      -- supplier is now optional
alter table daily_material_usage alter column report_id drop not null;     -- usage can be logged without a daily report
create or replace view v_receipt_costs as
select r.*, m.name as material_name, m.category, m.unit, coalesce(s.name, 'Not stated') as supplier_name,
  case when r.trip_prices is not null then (select sum(p) from unnest(r.trip_prices) p) else r.qty * r.unit_price end as total_cost
from material_receipts r join materials m on m.id = r.material_id left join suppliers s on s.id = r.supplier_id;
-- views must respect the caller's access (otherwise they show every site)
do $$ declare v text; begin
  foreach v in array array['v_receipt_costs','v_site_stock','v_supplier_totals','v_weekly_report','v_weekly_materials_used','v_spend_forecast'] loop
    if to_regclass('public.' || v) is not null then execute format('alter view %I set (security_invoker = true)', v); end if;
  end loop;
end $$;

-- ============ POLICIES: DROP THE OLD ONES, BUILD THE NEW ONES ============
do $$ declare t text; r record; begin
  foreach t in array array['sites','site_members','suppliers','materials','daily_reports','daily_report_photos','daily_material_usage','daily_labour',
    'material_receipts','workers','attendance','boq_items','invoices','client_payments','labour_payments','subcontractors','subcontract_payments',
    'documents','equipment','safety_records','issues','site_bills','cash_requests','mpesa_transactions','audit_log','app_features','profiles'] loop
    if to_regclass('public.' || t) is null then continue; end if;
    for r in select policyname from pg_policies where schemaname = 'public' and tablename = t loop
      execute format('drop policy %I on %I', r.policyname, t);
    end loop;
    execute format('alter table %I enable row level security', t);
  end loop;
end $$;

create or replace function _pol(t text, pname text, cmd text, roles text[], scoped boolean default true, extra text default null) returns void language plpgsql as $f$
declare e text := format('app_role() = any(%L::text[])', roles);
begin
  if scoped then e := e || ' and site_id in (select my_sites())'; end if;
  if extra is not null then e := e || ' and (' || extra || ')'; end if;
  if cmd = 'insert' then execute format('create policy %I on %I for insert to authenticated with check (%s)', pname, t, e);
  elsif cmd = 'select' then execute format('create policy %I on %I for select to authenticated using (%s)', pname, t, e);
  else execute format('create policy %I on %I for %s to authenticated using (%s) with check (%s)', pname, t, cmd, e, e); end if;
end $f$;

do $$
declare
  FIELD text[] := array['contractor','site_manager','foreman'];
  STAFF text[] := array['contractor','site_manager','qs','foreman'];
  MGT   text[] := array['contractor','site_manager','qs'];
  FIN   text[] := array['contractor','qs'];
  ALLR  text[] := array['contractor','site_manager','qs','foreman','client'];
  t text;
begin
  -- field records: everyone on the site reads, field roles write
  foreach t in array array['daily_reports','daily_material_usage','daily_labour','material_receipts'] loop
    perform _pol(t, 'read', 'select', ALLR); perform _pol(t, 'write', 'all', FIELD);
  end loop;
  perform _pol('daily_report_photos', 'read', 'select', ALLR, false, 'report_id in (select id from daily_reports)');
  perform _pol('daily_report_photos', 'write', 'all', FIELD, false, 'report_id in (select id from daily_reports)');
  perform _pol('workers', 'read', 'select', STAFF); perform _pol('workers', 'write', 'all', FIELD);
  perform _pol('attendance', 'read', 'select', STAFF); perform _pol('attendance', 'write', 'all', FIELD);
  -- money
  perform _pol('boq_items', 'read', 'select', MGT); perform _pol('boq_items', 'write', 'all', FIN);
  foreach t in array array['invoices','client_payments'] loop
    perform _pol(t, 'read', 'select', array['contractor','site_manager','qs','client']); perform _pol(t, 'write', 'all', FIN);
  end loop;
  foreach t in array array['labour_payments','subcontractors','subcontract_payments','mpesa_transactions'] loop
    perform _pol(t, 'manage', 'all', MGT);
  end loop;
  -- everyday site records
  foreach t in array array['equipment','safety_records','issues','documents'] loop perform _pol(t, 'staff', 'all', STAFF); end loop;
  perform _pol('documents', 'client read', 'select', array['client'], true, 'shared_with_client');
  -- site bills
  perform _pol('site_bills', 'read', 'select', STAFF);
  perform _pol('site_bills', 'manage', 'all', array['contractor','site_manager']);
  perform _pol('site_bills', 'foreman add', 'insert', array['foreman']);
  perform _pol('site_bills', 'foreman edit', 'update', array['foreman'], true, $q$status = 'pending'$q$);
  perform _pol('site_bills', 'client read', 'select', array['client'], true, $q$paid_by = 'client'$q$);
  -- cash requests
  perform _pol('cash_requests', 'approve', 'all', array['contractor','site_manager']);
  perform _pol('cash_requests', 'own read', 'select', array['foreman'], true, 'requested_by = auth.uid()');
  perform _pol('cash_requests', 'own add', 'insert', array['foreman'], true, 'requested_by = auth.uid()');
  -- catalog (shared by all sites)
  foreach t in array array['suppliers','materials'] loop
    perform _pol(t, 'read', 'select', ALLR, false); perform _pol(t, 'manage', 'all', MGT, false);
  end loop;
  -- sites, team, admin
  perform _pol('sites', 'contractor', 'all', array['contractor'], false);
  create policy "sites member read" on sites for select to authenticated using (id in (select my_sites()));
  perform _pol('site_members', 'contractor', 'all', array['contractor'], false);
  create policy "own membership" on site_members for select to authenticated using (user_id = auth.uid());
  perform _pol('audit_log', 'contractor read', 'select', array['contractor'], false);
  create policy "features read" on app_features for select to authenticated using (true);
  perform _pol('app_features', 'contractor update', 'update', array['contractor'], false);
  create policy "read directory" on profiles for select to authenticated using (true);
  create policy "contractor update profiles" on profiles for update to authenticated
    using (app_role() = 'contractor') with check (app_role() = 'contractor');
end $$;
drop function _pol(text, text, text, text[], boolean, text);

-- audit the team list too
do $$ begin
  execute 'drop trigger if exists audit_t on site_members';
  execute 'create trigger audit_t after insert or update or delete on site_members for each row execute function audit_trg()';
end $$;

-- ============ STORAGE ============
drop policy if exists "auth upload photos" on storage.objects;
create policy "auth upload photos" on storage.objects for insert to authenticated
  with check (bucket_id = 'site-photos' and app_role() in ('contractor','site_manager','foreman')
              and (storage.foldername(name))[1] in (select s::text from my_sites() s));
drop policy if exists "docs staff" on storage.objects;
create policy "docs staff" on storage.objects for all to authenticated
  using (bucket_id = 'site-docs' and app_role() in ('contractor','site_manager','qs','foreman') and (storage.foldername(name))[1] in (select s::text from my_sites() s))
  with check (bucket_id = 'site-docs' and app_role() in ('contractor','site_manager','qs','foreman') and (storage.foldername(name))[1] in (select s::text from my_sites() s));

-- ============ CHAT: only people on the site ============
create or replace function my_convs() returns setof uuid language sql stable security definer set search_path=public as $$
  select id from conversations
  where (type = 'general' and site_id in (select my_sites()))
     or id in (select conversation_id from conversation_members where user_id = auth.uid())
$$;
create or replace function start_dm(other uuid, p_site uuid default null) returns uuid
language plpgsql security definer set search_path=public as $$
declare me uuid := auth.uid(); cid uuid; mr text; orr text; mgmt text[] := array['contractor','site_manager','qs'];
begin
  select role into mr from profiles where id = me; select role into orr from profiles where id = other;
  if other is null or other = me or orr is null then raise exception 'Invalid person'; end if;
  if not shares_site(me, other) then raise exception 'You can only message people on your sites'; end if;
  if (mr = 'client' and not orr = any(mgmt)) or (orr = 'client' and not mr = any(mgmt)) then
    raise exception 'Clients can only message the contractor, site manager or QS'; end if;
  select c.id into cid from conversations c where c.type = 'direct'
    and (select count(*) from conversation_members m where m.conversation_id = c.id) = 2
    and exists (select 1 from conversation_members m where m.conversation_id = c.id and m.user_id = me)
    and exists (select 1 from conversation_members m where m.conversation_id = c.id and m.user_id = other) limit 1;
  if cid is null then
    insert into conversations(type, site_id, created_by) values ('direct', p_site, me) returning id into cid;
    insert into conversation_members values (cid, me), (cid, other);
  end if;
  return cid;
end $$;

-- ============ FUNCTIONS THAT NAMED THE OLD ROLES ============
create or replace function site_bills_guard() returns trigger language plpgsql security definer set search_path=public as $$
declare r text := app_role();
begin
  new.updated_by := auth.uid(); new.updated_at := now();
  if r = 'foreman' then
    if tg_op = 'INSERT' then
      new.amount_paid := 0; new.paid_on := null; new.method := null; new.ref := null; new.proof_path := null; new.status := 'pending';
    else
      new.amount_paid := old.amount_paid; new.paid_on := old.paid_on; new.method := old.method; new.ref := old.ref;
      new.proof_path := old.proof_path; new.status := old.status; new.paid_by := old.paid_by;
    end if;
  elsif r in ('contractor','site_manager') then
    if not (tg_op = 'UPDATE' and new.status = 'awaiting_confirmation' and new.amount_paid = old.amount_paid) then
      new.status := case when new.amount > 0 and new.amount_paid >= new.amount then 'paid'
                         when new.amount_paid > 0 then 'partly_paid' else 'pending' end;
    end if;
  end if;
  return new;
end $$;

create or replace function cash_guard() returns trigger language plpgsql security definer set search_path=public as $$
begin
  if tg_op = 'INSERT' then
    if app_role() = 'foreman' then
      new.status := 'pending'; new.requested_by := auth.uid(); new.decided_by := null; new.decided_at := null; new.decision_note := null; new.disbursed_ref := null;
    end if;
  elsif new.status is distinct from old.status then
    new.decided_by := auth.uid(); new.decided_at := now();
  end if;
  return new;
end $$;

create or replace function cash_notify() returns trigger language plpgsql security definer set search_path=public as $$
begin
  if tg_op = 'INSERT' then
    perform notify_users(site_users(new.site_id, array['contractor','site_manager']), new.site_id, 'cash',
      'Cash request: KES ' || new.amount, coalesce(new.purpose, 'Needed for ' || new.needed_for), 'cash:' || new.id);
  elsif new.status is distinct from old.status then
    perform notify_users(array[new.requested_by], new.site_id, 'cash', 'Your cash request was ' || new.status,
      coalesce(new.decision_note, 'KES ' || new.amount), 'cashd:' || new.id || ':' || new.status);
  end if;
  return new;
end $$;

create or replace function bill_notify() returns trigger language plpgsql security definer set search_path=public as $$
begin
  if new.status = 'awaiting_confirmation' and (tg_op = 'INSERT' or old.status is distinct from new.status) then
    perform notify_users(site_users(new.site_id, array['contractor','site_manager']), new.site_id, 'bill',
      'Client sent payment proof', initcap(replace(new.bill_type,'_',' ')) || ' bill, KES ' || new.amount, 'billproof:' || new.id);
  end if;
  if tg_op = 'INSERT' and new.paid_by = 'client' then
    perform notify_users(array[(select client_id from sites where id = new.site_id)], new.site_id, 'bill',
      'New bill for you to pay', initcap(replace(new.bill_type,'_',' ')) || ', KES ' || new.amount, 'billnew:' || new.id);
  end if;
  return new;
end $$;

create or replace function generate_alerts() returns void language plpgsql security definer set search_path=public as $$
declare w text := to_char(date_trunc('week', current_date), 'YYYYMMDD'); d text := to_char(current_date, 'YYYYMMDD'); r record;
begin
  if auth.uid() is null or not feat_on('notifications') then return; end if;
  for r in select id, site_id, bill_type, amount - amount_paid as bal, paid_by from site_bills where status <> 'paid' and due_date < current_date loop
    perform notify_users(site_users(r.site_id, array['contractor','site_manager']), r.site_id, 'bill',
      'Overdue ' || replace(r.bill_type,'_',' ') || ' bill', 'Balance KES ' || r.bal, 'overdue:' || r.id || ':' || w);
    if r.paid_by = 'client' then
      perform notify_users(array[(select client_id from sites where id = r.site_id)], r.site_id, 'bill',
        'Overdue ' || replace(r.bill_type,'_',' ') || ' bill', 'Balance KES ' || r.bal, 'overdueC:' || r.id || ':' || w);
    end if;
  end loop;
  for r in select site_id, material_id, material_name from v_site_stock where in_stock <= 0 loop
    perform notify_users(site_users(r.site_id, array['contractor','site_manager']), r.site_id, 'stock',
      r.material_name || ' is out of stock', 'Check deliveries and usage', 'stock:' || r.site_id || ':' || r.material_id || ':' || w);
  end loop;
  for r in select id, site_id, amount from cash_requests where status = 'pending' and created_at < now() - interval '1 day' loop
    perform notify_users(site_users(r.site_id, array['contractor','site_manager']), r.site_id, 'cash',
      'Cash request waiting for approval', 'KES ' || r.amount, 'cashwait:' || r.id || ':' || d);
  end loop;
end $$;
