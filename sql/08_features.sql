-- Run after 07. Optional features, each with an on/off switch (More > Features, general head / contractor only).
-- Adds: app_features, cash requests + approval, M-Pesa records, in-app notifications, audit log.

-- ============ FEATURE SWITCHES ============
create table if not exists app_features (
  key text primary key, label text not null, description text, sort int default 0,
  enabled boolean not null default true, updated_by uuid references profiles(id), updated_at timestamptz default now()
);
insert into app_features (key, label, description, sort) values
 ('dashboard','Dashboard with charts','Cost against budget, spend by category, weekly spend, progress against time, cost and schedule performance (CPI / SPI).',1),
 ('loss_alerts','Material loss alerts','Flags negative stock, usage spikes, price differences, duplicate delivery notes and low stock.',2),
 ('cash_approval','Cash request approval','Foreman cash requests go to management to approve, reject and mark as sent. Created automatically from daily reports.',3),
 ('mpesa','M-Pesa records','Record M-Pesa codes received or paid out, with duplicate checking.',4),
 ('notifications','Notifications','In-app alerts for approvals, overdue bills, out-of-stock materials and client payment proofs.',5),
 ('exports','Excel and PDF exports','Adds Excel (CSV) and PDF / Print buttons on every table.',6),
 ('offline','Offline mode','Works as an installable app. Records made without signal are saved on the phone and uploaded later.',7),
 ('audit','Audit log','Records who added, changed or deleted money, price, role and site records.',8),
 ('timeline','Project timeline','Gantt-style view of planned dates, stages worked and the projected finish.',9)
on conflict (key) do nothing;
alter table app_features enable row level security;
drop policy if exists "features read" on app_features; drop policy if exists "features admin" on app_features;
create policy "features read" on app_features for select to authenticated using (true);
create policy "features admin" on app_features for update to authenticated
  using (app_role() in ('general_head','contractor')) with check (app_role() in ('general_head','contractor'));
create or replace function feat_on(k text) returns boolean language sql stable security definer set search_path=public as $$
  select coalesce((select enabled from app_features where key = k), false) $$;
create or replace function features_stamp() returns trigger language plpgsql as $$
begin new.updated_by := auth.uid(); new.updated_at := now(); return new; end $$;
drop trigger if exists features_stamp_t on app_features;
create trigger features_stamp_t before update on app_features for each row execute function features_stamp();

-- ============ CASH REQUESTS ============
create table if not exists cash_requests (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references sites(id) on delete cascade,
  report_id uuid references daily_reports(id) on delete set null,
  needed_for date not null default current_date + 1,
  amount numeric(12,2) not null check (amount > 0),
  purpose text,
  requested_by uuid references profiles(id) default auth.uid(),
  status text not null default 'pending' check (status in ('pending','approved','rejected','disbursed')),
  decided_by uuid references profiles(id), decided_at timestamptz, decision_note text, disbursed_ref text,
  created_at timestamptz default now()
);
create or replace function cash_guard() returns trigger language plpgsql security definer set search_path=public as $$
begin
  if tg_op = 'INSERT' then
    if app_role() in ('foreman','stock_controller') then
      new.status := 'pending'; new.requested_by := auth.uid(); new.decided_by := null; new.decided_at := null; new.decision_note := null; new.disbursed_ref := null;
    end if;
  elsif new.status is distinct from old.status then
    new.decided_by := auth.uid(); new.decided_at := now();
  end if;
  return new;
end $$;
drop trigger if exists cash_guard_t on cash_requests;
create trigger cash_guard_t before insert or update on cash_requests for each row execute function cash_guard();
alter table cash_requests enable row level security;
drop policy if exists "cash mgmt" on cash_requests; drop policy if exists "cash own read" on cash_requests; drop policy if exists "cash own insert" on cash_requests;
create policy "cash mgmt" on cash_requests for all to authenticated
  using (app_role() in ('general_head','contractor','project_manager','accountant')) with check (app_role() in ('general_head','contractor','project_manager','accountant'));
create policy "cash own read" on cash_requests for select to authenticated using (requested_by = auth.uid());
create policy "cash own insert" on cash_requests for insert to authenticated with check (app_role() in ('foreman','stock_controller') and requested_by = auth.uid());

-- a daily report asking for cash tomorrow creates a request (only while the feature is on)
create or replace function cash_from_report() returns trigger language plpgsql security definer set search_path=public as $$
begin
  if feat_on('cash_approval') and coalesce(new.next_day_cash_needed,0) > 0 then
    insert into cash_requests (site_id, report_id, needed_for, amount, purpose, requested_by)
    values (new.site_id, new.id, new.report_date + 1, new.next_day_cash_needed, new.next_day_plan, new.foreman_id);
  end if;
  return new;
end $$;
drop trigger if exists cash_from_report_t on daily_reports;
create trigger cash_from_report_t after insert on daily_reports for each row execute function cash_from_report();

-- ============ M-PESA ============
create table if not exists mpesa_transactions (
  id uuid primary key default gen_random_uuid(),
  site_id uuid references sites(id) on delete cascade,
  direction text not null default 'in' check (direction in ('in','out')),
  code text not null unique check (code ~ '^[A-Z0-9]{10}$'),
  amount numeric(14,2) not null check (amount > 0),
  phone text, purpose text default 'other',
  invoice_id uuid references invoices(id) on delete set null,
  bill_id uuid references site_bills(id) on delete set null,
  source text default 'manual', note text,
  created_by uuid references profiles(id) default auth.uid(), created_at timestamptz default now()
);
alter table mpesa_transactions enable row level security;
drop policy if exists "mpesa mgmt" on mpesa_transactions;
create policy "mpesa mgmt" on mpesa_transactions for all to authenticated
  using (app_role() in ('general_head','contractor','project_manager','qs','accountant')) with check (app_role() in ('general_head','contractor','project_manager','qs','accountant'));

-- ============ NOTIFICATIONS ============
create table if not exists notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  site_id uuid references sites(id) on delete cascade,
  kind text, title text not null, body text, read boolean not null default false,
  dedupe_key text, created_at timestamptz default now(), unique (user_id, dedupe_key)
);
create index if not exists notif_user_idx on notifications(user_id, read, created_at desc);
alter table notifications enable row level security;
drop policy if exists "notif read own" on notifications; drop policy if exists "notif update own" on notifications;
create policy "notif read own" on notifications for select to authenticated using (user_id = auth.uid());
create policy "notif update own" on notifications for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

create or replace function ids_of(p_roles text[]) returns uuid[] language sql stable security definer set search_path=public as $$
  select coalesce(array_agg(id), '{}') from profiles where role = any(p_roles) $$;
create or replace function notify_users(p_users uuid[], p_site uuid, p_kind text, p_title text, p_body text, p_key text) returns void
language plpgsql security definer set search_path=public as $$
begin
  if not feat_on('notifications') then return; end if;
  insert into notifications (user_id, site_id, kind, title, body, dedupe_key)
  select u, p_site, p_kind, p_title, p_body, p_key from unnest(p_users) u where u is not null
  on conflict (user_id, dedupe_key) do nothing;
end $$;
revoke all on function notify_users(uuid[], uuid, text, text, text, text) from public, anon, authenticated;
revoke all on function ids_of(text[]) from public, anon, authenticated;

create or replace function cash_notify() returns trigger language plpgsql security definer set search_path=public as $$
begin
  if tg_op = 'INSERT' then
    perform notify_users(ids_of(array['general_head','contractor','project_manager','accountant']), new.site_id, 'cash',
      'Cash request: KES ' || new.amount, coalesce(new.purpose,'Needed for ' || new.needed_for), 'cash:' || new.id);
  elsif new.status is distinct from old.status then
    perform notify_users(array[new.requested_by], new.site_id, 'cash', 'Your cash request was ' || new.status,
      coalesce(new.decision_note,'KES ' || new.amount), 'cashd:' || new.id || ':' || new.status);
  end if;
  return new;
end $$;
drop trigger if exists cash_notify_t on cash_requests;
create trigger cash_notify_t after insert or update on cash_requests for each row execute function cash_notify();

create or replace function bill_notify() returns trigger language plpgsql security definer set search_path=public as $$
begin
  if new.status = 'awaiting_confirmation' and (tg_op = 'INSERT' or old.status is distinct from new.status) then
    perform notify_users(ids_of(array['general_head','contractor','project_manager','accountant']), new.site_id, 'bill',
      'Client sent payment proof', initcap(replace(new.bill_type,'_',' ')) || ' bill, KES ' || new.amount, 'billproof:' || new.id);
  end if;
  if tg_op = 'INSERT' and new.paid_by = 'client' then
    perform notify_users(array[(select client_id from sites where id = new.site_id)], new.site_id, 'bill',
      'New bill for you to pay', initcap(replace(new.bill_type,'_',' ')) || ', KES ' || new.amount, 'billnew:' || new.id);
  end if;
  return new;
end $$;
drop trigger if exists bill_notify_t on site_bills;
create trigger bill_notify_t after insert or update on site_bills for each row execute function bill_notify();

-- called when someone opens the app: overdue bills, out-of-stock materials, requests waiting over a day (once per week/day each)
create or replace function generate_alerts() returns void language plpgsql security definer set search_path=public as $$
declare w text := to_char(date_trunc('week', current_date), 'YYYYMMDD'); d text := to_char(current_date, 'YYYYMMDD'); r record;
begin
  if auth.uid() is null or not feat_on('notifications') then return; end if;
  for r in select id, site_id, bill_type, amount - amount_paid as bal, paid_by from site_bills where status <> 'paid' and due_date < current_date loop
    perform notify_users(ids_of(array['general_head','contractor','project_manager','accountant']), r.site_id, 'bill',
      'Overdue ' || replace(r.bill_type,'_',' ') || ' bill', 'Balance KES ' || r.bal, 'overdue:' || r.id || ':' || w);
    if r.paid_by = 'client' then
      perform notify_users(array[(select client_id from sites where id = r.site_id)], r.site_id, 'bill',
        'Overdue ' || replace(r.bill_type,'_',' ') || ' bill', 'Balance KES ' || r.bal, 'overdueC:' || r.id || ':' || w);
    end if;
  end loop;
  for r in select site_id, material_id, material_name from v_site_stock where in_stock <= 0 loop
    perform notify_users(ids_of(array['general_head','contractor','project_manager','stock_controller']), r.site_id, 'stock',
      r.material_name || ' is out of stock', 'Check deliveries and usage', 'stock:' || r.site_id || ':' || r.material_id || ':' || w);
  end loop;
  for r in select id, site_id, amount from cash_requests where status = 'pending' and created_at < now() - interval '1 day' loop
    perform notify_users(ids_of(array['general_head','contractor','project_manager','accountant']), r.site_id, 'cash',
      'Cash request waiting for approval', 'KES ' || r.amount, 'cashwait:' || r.id || ':' || d);
  end loop;
end $$;
grant execute on function generate_alerts() to authenticated;

-- ============ AUDIT LOG ============
create table if not exists audit_log (
  id bigint generated always as identity primary key, at timestamptz default now(),
  user_id uuid, user_name text, table_name text, row_id text, action text, site_id uuid, old_data jsonb, new_data jsonb
);
create index if not exists audit_at_idx on audit_log(at desc);
alter table audit_log enable row level security;
drop policy if exists "audit read" on audit_log;
create policy "audit read" on audit_log for select to authenticated using (app_role() in ('general_head','contractor','project_manager'));

create or replace function audit_trg() returns trigger language plpgsql security definer set search_path=public as $$
declare o jsonb; n jsonb; sid uuid;
begin
  if not feat_on('audit') then return null; end if;
  if tg_op <> 'INSERT' then o := to_jsonb(old); end if;
  if tg_op <> 'DELETE' then n := to_jsonb(new); end if;
  if tg_op = 'UPDATE' and (o - 'updated_at' - 'updated_by') = (n - 'updated_at' - 'updated_by') then return null; end if;
  begin sid := coalesce(n->>'site_id', o->>'site_id')::uuid; exception when others then sid := null; end;
  if tg_table_name = 'sites' then sid := coalesce(n->>'id', o->>'id')::uuid; end if;
  insert into audit_log (user_id, user_name, table_name, row_id, action, site_id, old_data, new_data)
  values (auth.uid(), (select full_name from profiles where id = auth.uid()), tg_table_name, coalesce(n->>'id', o->>'id'), tg_op, sid, o, n);
  return null;
end $$;
do $$ declare t text; begin
  foreach t in array array['invoices','client_payments','labour_payments','boq_items','site_bills','material_receipts','materials',
    'subcontractors','subcontract_payments','cash_requests','mpesa_transactions','profiles','sites'] loop
    if to_regclass('public.' || t) is not null then
      execute format('drop trigger if exists audit_t on %I', t);
      execute format('create trigger audit_t after insert or update or delete on %I for each row execute function audit_trg()', t);
    end if;
  end loop;
end $$;
