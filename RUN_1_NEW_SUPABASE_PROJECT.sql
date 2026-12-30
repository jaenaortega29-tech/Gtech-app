-- RUN 1: for a Supabase project where NOTHING has been run yet (files 00 to 14, test building and test logins included).
-- Do not run this on a project that already has 00 to 11. Use RUN_2 instead.
-- Paste this WHOLE file into Supabase > SQL Editor > New query, then click Run. Once.

-- ===================== 00_auth.sql =====================
-- Run FIRST in Supabase SQL editor (skip parts that already exist)
create table if not exists sites (
  id uuid primary key default gen_random_uuid(),
  name text not null, location text, client_id uuid,
  status text default 'active', created_at timestamptz default now()
);
create table if not exists profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text, role text not null default 'client'
    check (role in ('general_head','contractor','project_manager','foreman','stock_controller','client','engineer','qs','accountant')),
  site_id uuid references sites(id),
  created_at timestamptz default now()
);
alter table profiles enable row level security;
create policy "read own profile" on profiles for select to authenticated using (id = auth.uid());

-- auto-create a profile on signup (role comes from user metadata, default client)
create or replace function handle_new_user() returns trigger as $$
begin
  insert into profiles (id, full_name, role)
  values (new.id, new.raw_user_meta_data->>'full_name',
          coalesce(new.raw_user_meta_data->>'role','client'));
  return new;
end $$ language plpgsql security definer;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function handle_new_user();

-- ===================== 01_site_reports.sql =====================
-- CSMIS: foreman daily reports, material ledger, labour, weekly client report
-- Run in Supabase SQL editor. Assumes tables: sites(id), profiles(id, role).

create extension if not exists pgcrypto;

-- ============ SUPPLIERS ============
create table if not exists suppliers (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  type text default 'hardware',          -- hardware | quarry | manufacturer | other
  phone text,
  location text,
  created_at timestamptz default now()
);

-- ============ MATERIAL CATALOG (default prices) ============
create table if not exists materials (
  id uuid primary key default gen_random_uuid(),
  name text not null,                    -- e.g. "Steel bar D12"
  category text not null check (category in
    ('cement','aggregate','steel','binding_wire','electrical_pipe','plumbing_pipe','other')),
  unit text not null,                    -- bag | trip | piece | roll | kg | length
  default_price numeric(12,2) not null default 0,
  unique (name)
);

insert into materials (name, category, unit, default_price) values
 ('Cement 50kg',        'cement',          'bag',   850),
 ('Ballast (trip)',     'aggregate',       'trip',  30000),
 ('Rock sand (trip)',   'aggregate',       'trip',  28000),
 ('Stones (trip)',      'aggregate',       'trip',  32000),
 ('Steel bar D8',       'steel',           'piece', 450),
 ('Steel bar D10',      'steel',           'piece', 750),
 ('Steel bar D12',      'steel',           'piece', 1100),
 ('Steel bar D16',      'steel',           'piece', 1950),
 ('Steel bar D20',      'steel',           'piece', 3000),
 ('Steel bar D25',      'steel',           'piece', 4700),
 ('Binding wire',       'binding_wire',    'roll',  1800),
 ('Electrical conduit', 'electrical_pipe', 'length',250),
 ('Plumbing pipe',      'plumbing_pipe',   'length',600)
on conflict (name) do nothing;

-- ============ DAILY REPORT ============
create table if not exists daily_reports (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references sites(id) on delete cascade,
  foreman_id uuid references profiles(id),
  report_date date not null default current_date,
  stage text check (stage in
    ('formwork','steel_fixing','casting','curing','painting','material_hoisting','other')),
  work_done text not null,
  progress_pct numeric(5,2) check (progress_pct between 0 and 100),
  next_day_cash_needed numeric(12,2) default 0,
  next_day_plan text,
  status text default 'submitted',       -- submitted | reviewed
  created_at timestamptz default now(),
  unique (site_id, report_date)
);

create table if not exists daily_report_photos (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null references daily_reports(id) on delete cascade,
  storage_path text not null,            -- path in Supabase Storage bucket 'site-photos'
  caption text,
  created_at timestamptz default now()
);

-- Materials USED that day (deducts from site stock)
create table if not exists daily_material_usage (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null references daily_reports(id) on delete cascade,
  site_id uuid not null references sites(id),
  material_id uuid not null references materials(id),
  qty_used numeric(12,2) not null check (qty_used > 0),
  used_on date not null default current_date
);

-- Workers on site that day
create table if not exists daily_labour (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null references daily_reports(id) on delete cascade,
  site_id uuid not null references sites(id),
  worker_name text not null,
  role text not null,                    -- mason | fundi | steel fixer | carpenter | helper | etc
  daily_rate numeric(10,2) not null,
  amount_paid numeric(10,2) not null default 0,
  worked_on date not null default current_date
);

-- ============ MATERIAL RECEIPTS (INVENTORY LEDGER) ============
-- One line per delivery. For trips with different prices, add one line per
-- price group, or fill trip_prices (one entry per trip) and total uses that.
create table if not exists material_receipts (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references sites(id) on delete cascade,
  material_id uuid not null references materials(id),
  supplier_id uuid not null references suppliers(id),   -- supplier is mandatory
  received_date date not null default current_date,
  qty numeric(12,2) not null check (qty > 0),
  unit_price numeric(12,2),              -- null = use materials.default_price
  trip_prices numeric[],                 -- optional per-trip prices, e.g. {25000,35000,30000}
  price_status text default 'default',   -- default | adjusted (QS/contractor changed it)
  received_by uuid references profiles(id),
  adjusted_by uuid references profiles(id),
  delivery_note_no text,
  notes text,
  created_at timestamptz default now()
);

-- Auto-fill default price and mark adjustments
create or replace function fill_receipt_price() returns trigger as $$
declare dp numeric;
begin
  select default_price into dp from materials where id = new.material_id;
  if new.trip_prices is not null and array_length(new.trip_prices,1) > 0 then
    new.qty := array_length(new.trip_prices,1);
    new.unit_price := (select avg(p) from unnest(new.trip_prices) p);
    new.price_status := 'adjusted';
  elsif new.unit_price is null then
    new.unit_price := dp;
    new.price_status := 'default';
  elsif new.unit_price <> dp then
    new.price_status := 'adjusted';
  end if;
  return new;
end $$ language plpgsql;

drop trigger if exists trg_fill_receipt_price on material_receipts;
create trigger trg_fill_receipt_price before insert or update on material_receipts
for each row execute function fill_receipt_price();

-- Total cost per receipt line
create or replace view v_receipt_costs as
select r.*,
  m.name as material_name, m.category, m.unit, s.name as supplier_name,
  case when r.trip_prices is not null then (select sum(p) from unnest(r.trip_prices) p)
       else r.qty * r.unit_price end as total_cost
from material_receipts r
join materials m on m.id = r.material_id
join suppliers s on s.id = r.supplier_id;

-- Live stock = received - used
create or replace view v_site_stock as
select rc.site_id, rc.material_id, rc.material_name, rc.category,
  sum(rc.qty) as received,
  coalesce((select sum(u.qty_used) from daily_material_usage u
            where u.site_id = rc.site_id and u.material_id = rc.material_id),0) as used,
  sum(rc.qty) - coalesce((select sum(u.qty_used) from daily_material_usage u
            where u.site_id = rc.site_id and u.material_id = rc.material_id),0) as in_stock
from v_receipt_costs rc
group by rc.site_id, rc.material_id, rc.material_name, rc.category;

-- Stock by supplier (e.g. "600 bags of cement came from X")
create or replace view v_supplier_totals as
select site_id, supplier_name, material_name, category,
  sum(qty) as total_qty, sum(total_cost) as total_cost
from v_receipt_costs
group by site_id, supplier_name, material_name, category;

-- ============ WEEKLY CLIENT REPORT ============
create or replace view v_weekly_report as
with weeks as (
  select site_id, date_trunc('week', report_date)::date as week_start
  from daily_reports group by 1,2
)
select w.site_id, w.week_start,
  (select string_agg(distinct coalesce(d.stage,'other') || ': ' || d.work_done, ' | ')
     from daily_reports d where d.site_id = w.site_id
     and date_trunc('week', d.report_date)::date = w.week_start) as work_done,
  (select max(progress_pct) from daily_reports d where d.site_id = w.site_id
     and date_trunc('week', d.report_date)::date = w.week_start) as progress_pct,
  (select coalesce(sum(c.total_cost),0) from v_receipt_costs c where c.site_id = w.site_id
     and date_trunc('week', c.received_date)::date = w.week_start) as material_spend,
  (select coalesce(sum(l.amount_paid),0) from daily_labour l where l.site_id = w.site_id
     and date_trunc('week', l.worked_on)::date = w.week_start) as labour_spend
from weeks w;

-- Materials used per week (with value at default/adjusted avg price)
create or replace view v_weekly_materials_used as
select u.site_id, date_trunc('week', u.used_on)::date as week_start,
  m.name as material_name, m.category, sum(u.qty_used) as qty_used,
  sum(u.qty_used * m.default_price) as est_value
from daily_material_usage u join materials m on m.id = u.material_id
group by 1,2,3,4;

-- Forecast helper: average of last 4 weeks, per site (app adds stage-based advice)
create or replace view v_spend_forecast as
select site_id,
  round(avg(material_spend)) as avg_weekly_materials,
  round(avg(labour_spend))   as avg_weekly_labour,
  round(avg(material_spend + labour_spend)) as est_next_week,
  round(avg(material_spend + labour_spend) * 4) as est_next_month
from (select * from v_weekly_report order by week_start desc limit 4000) t
group by site_id;

-- ============ RLS (adjust role names to your profiles.role values) ============
alter table daily_reports        enable row level security;
alter table daily_report_photos  enable row level security;
alter table daily_material_usage enable row level security;
alter table daily_labour         enable row level security;
alter table material_receipts    enable row level security;

create policy "staff rw" on daily_reports for all to authenticated using (true) with check (true);
create policy "staff rw" on daily_report_photos for all to authenticated using (true) with check (true);
create policy "staff rw" on daily_material_usage for all to authenticated using (true) with check (true);
create policy "staff rw" on daily_labour for all to authenticated using (true) with check (true);
create policy "staff rw" on material_receipts for all to authenticated using (true) with check (true);
-- TODO: tighten so clients only see their own site's weekly report.

-- Storage: create a bucket named 'site-photos' in Supabase Storage.

-- ===================== 02_storage.sql =====================
insert into storage.buckets (id, name, public) values ('site-photos','site-photos',true) on conflict do nothing;
create policy "auth upload photos" on storage.objects for insert to authenticated with check (bucket_id='site-photos');
create policy "read photos" on storage.objects for select using (bucket_id='site-photos');

-- ===================== 03_attendance.sql =====================
alter table sites add column if not exists lat double precision, add column if not exists lng double precision, add column if not exists radius_m int default 150;

create table if not exists workers (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references sites(id) on delete cascade,
  full_name text not null, id_number text, phone text,
  role text not null default 'worker', daily_rate numeric(10,2) not null default 0,
  qr_code text unique not null default replace(gen_random_uuid()::text,'-',''),
  active boolean default true, created_at timestamptz default now()
);
create table if not exists attendance (
  id uuid primary key default gen_random_uuid(),
  worker_id uuid not null references workers(id) on delete cascade,
  site_id uuid not null references sites(id) on delete cascade,
  work_date date not null default current_date,
  time_in timestamptz, time_out timestamptz,
  in_lat double precision, in_lng double precision, out_lat double precision, out_lng double precision,
  marked_by uuid references profiles(id),
  unique (worker_id, work_date)
);
alter table workers enable row level security;
alter table attendance enable row level security;
create policy "staff rw" on workers for all to authenticated using (true) with check (true);
create policy "staff rw" on attendance for all to authenticated using (true) with check (true);

-- ===================== 04_client_rls.sql =====================
-- Run AFTER 00-03. Clients see only their own site's data; staff keep full access.
-- Assign a client to a site:  update sites set client_id = '<client user id from Auth > Users>' where id = '<site id>';
create or replace function app_role() returns text language sql stable security definer set search_path=public as $$ select role from profiles where id = auth.uid() $$;
create or replace function my_client_sites() returns setof uuid language sql stable security definer set search_path=public as $$ select id from sites where client_id = auth.uid() $$;

do $$ declare t text; begin
 foreach t in array array['daily_reports','daily_material_usage','daily_labour','material_receipts','workers','attendance','daily_report_photos'] loop
  execute format('drop policy if exists "staff rw" on %I', t);
  execute format('create policy "staff rw" on %I for all to authenticated using (app_role() <> ''client'') with check (app_role() <> ''client'')', t);
 end loop;
end $$;

create policy "client read" on daily_reports for select to authenticated using (site_id in (select my_client_sites()));
create policy "client read" on daily_material_usage for select to authenticated using (site_id in (select my_client_sites()));
create policy "client read" on daily_labour for select to authenticated using (site_id in (select my_client_sites()));
create policy "client read" on material_receipts for select to authenticated using (site_id in (select my_client_sites()));
create policy "client read" on daily_report_photos for select to authenticated using (report_id in (select id from daily_reports));

alter table sites enable row level security;
drop policy if exists "sites staff" on sites; drop policy if exists "sites client" on sites;
create policy "sites staff" on sites for all to authenticated using (app_role() <> 'client') with check (app_role() <> 'client');
create policy "sites client" on sites for select to authenticated using (client_id = auth.uid());

alter view v_receipt_costs set (security_invoker = true);
alter view v_site_stock set (security_invoker = true);

-- ===================== 05_chat.sql =====================
-- Run after 04. Messaging: site general chat + private chats, with image/PDF attachments.
create table if not exists conversations (
  id uuid primary key default gen_random_uuid(),
  type text not null check (type in ('general','direct')),
  site_id uuid references sites(id) on delete cascade,
  title text, created_by uuid references profiles(id), created_at timestamptz default now()
);
create table if not exists conversation_members (
  conversation_id uuid references conversations(id) on delete cascade,
  user_id uuid references profiles(id) on delete cascade,
  primary key (conversation_id, user_id)
);
create table if not exists messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references conversations(id) on delete cascade,
  sender_id uuid not null references profiles(id),
  body text, tag text check (tag in ('report','summary','payment','progress')),
  attachment_path text, attachment_name text, attachment_type text,
  created_at timestamptz default now(),
  check (body is not null or attachment_path is not null)
);
create index if not exists msg_conv_idx on messages(conversation_id, created_at);

-- which conversations the current user may see
create or replace function my_convs() returns setof uuid language sql stable security definer set search_path=public as $$
  select id from conversations
  where (type='general' and (app_role() <> 'client' or site_id in (select id from sites where client_id = auth.uid())))
     or id in (select conversation_id from conversation_members where user_id = auth.uid())
$$;

alter table conversations enable row level security;
alter table conversation_members enable row level security;
alter table messages enable row level security;
create policy "see my convs" on conversations for select to authenticated using (id in (select my_convs()));
create policy "see members" on conversation_members for select to authenticated using (conversation_id in (select my_convs()));
create policy "read msgs" on messages for select to authenticated using (conversation_id in (select my_convs()));
create policy "send msgs" on messages for insert to authenticated with check (sender_id = auth.uid() and conversation_id in (select my_convs()));
-- names and roles only, so people can see who they are chatting with
create policy "read directory" on profiles for select to authenticated using (true);

-- start (or reuse) a private chat; clients can only reach management roles
create or replace function start_dm(other uuid, p_site uuid default null) returns uuid
language plpgsql security definer set search_path=public as $$
declare me uuid := auth.uid(); cid uuid; mr text; orr text;
        mgmt text[] := array['contractor','general_head','project_manager','accountant','qs'];
begin
  select role into mr from profiles where id = me; select role into orr from profiles where id = other;
  if other is null or other = me or orr is null then raise exception 'Invalid person'; end if;
  if (mr = 'client' and not orr = any(mgmt)) or (orr = 'client' and not mr = any(mgmt)) then
    raise exception 'Clients can only message the contractor, project manager, QS or accountant'; end if;
  select c.id into cid from conversations c where c.type='direct'
    and (select count(*) from conversation_members m where m.conversation_id=c.id) = 2
    and exists (select 1 from conversation_members m where m.conversation_id=c.id and m.user_id=me)
    and exists (select 1 from conversation_members m where m.conversation_id=c.id and m.user_id=other) limit 1;
  if cid is null then
    insert into conversations(type, site_id, created_by) values ('direct', p_site, me) returning id into cid;
    insert into conversation_members values (cid, me), (cid, other);
  end if;
  return cid;
end $$;

-- every site gets a general channel
insert into conversations(type, site_id, title)
  select 'general', s.id, s.name || ' - General' from sites s
  where not exists (select 1 from conversations c where c.type='general' and c.site_id = s.id);
create or replace function site_general_chat() returns trigger language plpgsql security definer set search_path=public as $$
begin insert into conversations(type, site_id, title) values ('general', new.id, new.name || ' - General'); return new; end $$;
drop trigger if exists trg_site_chat on sites;
create trigger trg_site_chat after insert on sites for each row execute function site_general_chat();

-- realtime
alter publication supabase_realtime add table messages;

-- private file storage (images + PDFs, 10 MB), only visible to people in that conversation
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('chat-files','chat-files',false,10485760,array['image/jpeg','image/png','image/webp','image/gif','application/pdf'])
on conflict (id) do nothing;
create policy "chat upload" on storage.objects for insert to authenticated
  with check (bucket_id='chat-files' and (storage.foldername(name))[1]::uuid in (select my_convs()));
create policy "chat read" on storage.objects for select to authenticated
  using (bucket_id='chat-files' and (storage.foldername(name))[1]::uuid in (select my_convs()));

-- ===================== 06_modules.sql =====================
-- Run after 05. Adds: site dates, BOQ, invoices, payments, documents, equipment, safety, subcontractors, issues, role admin.
alter table sites add column if not exists start_date date, add column if not exists planned_end date, add column if not exists contract_value numeric(14,2) default 0;

create table if not exists boq_items (
  id uuid primary key default gen_random_uuid(), site_id uuid not null references sites(id) on delete cascade,
  kind text not null default 'main' check (kind in ('main','labour')),
  section text, item_no text, description text not null, unit text,
  qty numeric(12,2) default 0, rate numeric(12,2) default 0,
  amount numeric(14,2) generated always as (coalesce(qty,0)*coalesce(rate,0)) stored, created_at timestamptz default now());
create table if not exists invoices (
  id uuid primary key default gen_random_uuid(), site_id uuid not null references sites(id) on delete cascade,
  invoice_no text, issue_date date default current_date, due_date date, description text,
  amount numeric(14,2) not null default 0, status text default 'draft' check (status in ('draft','sent','paid','overdue')), created_at timestamptz default now());
create table if not exists client_payments (
  id uuid primary key default gen_random_uuid(), site_id uuid not null references sites(id) on delete cascade,
  received_on date default current_date, amount numeric(14,2) not null, method text, ref text,
  invoice_id uuid references invoices(id) on delete set null, note text, created_at timestamptz default now());
create table if not exists labour_payments (
  id uuid primary key default gen_random_uuid(), site_id uuid not null references sites(id) on delete cascade,
  paid_on date default current_date, payee text, description text, amount numeric(14,2) not null, method text, ref text, created_at timestamptz default now());
create table if not exists subcontractors (
  id uuid primary key default gen_random_uuid(), site_id uuid not null references sites(id) on delete cascade,
  name text not null, trade text, phone text, agreed_amount numeric(14,2) default 0, created_at timestamptz default now());
create table if not exists subcontract_payments (
  id uuid primary key default gen_random_uuid(), site_id uuid not null references sites(id) on delete cascade,
  subcontractor_id uuid not null references subcontractors(id) on delete cascade,
  paid_on date default current_date, amount numeric(14,2) not null, note text, created_at timestamptz default now());
create table if not exists documents (
  id uuid primary key default gen_random_uuid(), site_id uuid not null references sites(id) on delete cascade,
  title text not null, category text, storage_path text, file_name text, shared_with_client boolean default false, created_at timestamptz default now());
create table if not exists equipment (
  id uuid primary key default gen_random_uuid(), site_id uuid not null references sites(id) on delete cascade,
  name text not null, kind text default 'owned', supplier text, daily_cost numeric(12,2) default 0,
  date_in date default current_date, date_out date, status text default 'on_site', created_at timestamptz default now());
create table if not exists safety_records (
  id uuid primary key default gen_random_uuid(), site_id uuid not null references sites(id) on delete cascade,
  record_date date default current_date, type text not null, description text not null, people_involved text, action_taken text, created_at timestamptz default now());
create table if not exists issues (
  id uuid primary key default gen_random_uuid(), site_id uuid not null references sites(id) on delete cascade,
  title text not null, description text, photo_path text, owner text, status text default 'open', created_at timestamptz default now());

-- money tables: management roles only
do $$ declare t text; begin
 foreach t in array array['boq_items','invoices','client_payments','labour_payments','subcontractors','subcontract_payments'] loop
  execute format('alter table %I enable row level security', t);
  execute format('drop policy if exists "mgmt rw" on %I', t);
  execute format('create policy "mgmt rw" on %I for all to authenticated using (app_role() in (''general_head'',''contractor'',''project_manager'',''qs'',''accountant'')) with check (app_role() in (''general_head'',''contractor'',''project_manager'',''qs'',''accountant''))', t);
 end loop;
 foreach t in array array['documents','equipment','safety_records','issues'] loop
  execute format('alter table %I enable row level security', t);
  execute format('drop policy if exists "staff rw" on %I', t);
  execute format('create policy "staff rw" on %I for all to authenticated using (app_role() <> ''client'') with check (app_role() <> ''client'')', t);
 end loop;
end $$;
drop policy if exists "client read" on invoices;        create policy "client read" on invoices for select to authenticated using (site_id in (select my_client_sites()));
drop policy if exists "client read" on client_payments; create policy "client read" on client_payments for select to authenticated using (site_id in (select my_client_sites()));
drop policy if exists "client read" on documents;       create policy "client read" on documents for select to authenticated using (shared_with_client and site_id in (select my_client_sites()));

-- storage for documents (private, 20 MB)
insert into storage.buckets (id, name, public, file_size_limit) values ('site-docs','site-docs',false,20971520) on conflict do nothing;
drop policy if exists "docs staff" on storage.objects; drop policy if exists "docs client read" on storage.objects;
create policy "docs staff" on storage.objects for all to authenticated using (bucket_id='site-docs' and app_role()<>'client') with check (bucket_id='site-docs' and app_role()<>'client');
create policy "docs client read" on storage.objects for select to authenticated using (bucket_id='site-docs' and exists (select 1 from documents d where d.storage_path = name and d.shared_with_client and d.site_id in (select my_client_sites())));

-- role admin: only general head / contractor can change roles and site assignment
drop policy if exists "admin update profiles" on profiles;
create policy "admin update profiles" on profiles for update to authenticated
  using (app_role() in ('general_head','contractor')) with check (app_role() in ('general_head','contractor'));

-- signup is no longer self-assigned: first account ever = general_head, everyone after = client until promoted in More > Users
create or replace function handle_new_user() returns trigger language plpgsql security definer set search_path=public as $$
begin
  insert into profiles (id, full_name, role) values (new.id, new.raw_user_meta_data->>'full_name',
    case when not exists (select 1 from profiles) then 'general_head' else 'client' end);
  return new;
end $$;

-- ===================== 07_site_bills.sql =====================
-- Run after 06. Site bills: water, electricity, security, hired equipment (and other running costs).
-- Who does what:
--   foreman / stock_controller : record a bill (always saved as 'pending'; cannot mark payment)
--   general_head, contractor, project_manager, qs, accountant : record, edit, record payments, confirm, delete
--   client : sees only bills where paid_by = 'client' on their own site, and submits payment proof
--            through submit_bill_payment(); management then confirms it.

create table if not exists site_bills (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references sites(id) on delete cascade,
  bill_type text not null check (bill_type in ('water','electricity','security','hired_equipment','other')),
  provider text, period_label text,
  amount numeric(14,2) not null default 0 check (amount >= 0),
  due_date date,
  paid_by text not null default 'contractor' check (paid_by in ('client','contractor')),
  equipment_id uuid references equipment(id) on delete set null,   -- for hired equipment bills
  amount_paid numeric(14,2) not null default 0 check (amount_paid >= 0),
  paid_on date, method text, ref text, proof_path text,
  status text not null default 'pending' check (status in ('pending','partly_paid','awaiting_confirmation','paid')),
  notes text,
  created_by uuid references profiles(id) default auth.uid(),
  updated_by uuid references profiles(id),
  created_at timestamptz default now(), updated_at timestamptz default now()
);
create index if not exists site_bills_site_idx on site_bills(site_id, due_date);

-- keeps status honest and records who last changed the bill
create or replace function site_bills_guard() returns trigger language plpgsql security definer set search_path=public as $$
declare r text := app_role();
begin
  new.updated_by := auth.uid(); new.updated_at := now();
  if r in ('foreman','stock_controller') then
    if tg_op = 'INSERT' then
      new.amount_paid := 0; new.paid_on := null; new.method := null; new.ref := null; new.proof_path := null; new.status := 'pending';
    else
      new.amount_paid := old.amount_paid; new.paid_on := old.paid_on; new.method := old.method; new.ref := old.ref;
      new.proof_path := old.proof_path; new.status := old.status; new.paid_by := old.paid_by;
    end if;
  elsif r in ('general_head','contractor','project_manager','qs','accountant') then
    if not (tg_op = 'UPDATE' and new.status = 'awaiting_confirmation' and new.amount_paid = old.amount_paid) then
      new.status := case when new.amount > 0 and new.amount_paid >= new.amount then 'paid'
                         when new.amount_paid > 0 then 'partly_paid' else 'pending' end;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists site_bills_guard_t on site_bills;
create trigger site_bills_guard_t before insert or update on site_bills for each row execute function site_bills_guard();

alter table site_bills enable row level security;
drop policy if exists "bills mgmt" on site_bills;
drop policy if exists "bills recorder read" on site_bills;
drop policy if exists "bills recorder insert" on site_bills;
drop policy if exists "bills recorder update" on site_bills;
drop policy if exists "bills client read" on site_bills;
create policy "bills mgmt" on site_bills for all to authenticated
  using (app_role() in ('general_head','contractor','project_manager','qs','accountant'))
  with check (app_role() in ('general_head','contractor','project_manager','qs','accountant'));
create policy "bills recorder read" on site_bills for select to authenticated using (app_role() in ('foreman','stock_controller'));
create policy "bills recorder insert" on site_bills for insert to authenticated with check (app_role() in ('foreman','stock_controller'));
create policy "bills recorder update" on site_bills for update to authenticated
  using (app_role() in ('foreman','stock_controller') and status = 'pending')
  with check (app_role() in ('foreman','stock_controller') and status = 'pending');
create policy "bills client read" on site_bills for select to authenticated
  using (paid_by = 'client' and site_id in (select my_client_sites()));

-- client submits proof that they paid a bill; management confirms it (sets Paid so far)
create or replace function submit_bill_payment(p_bill uuid, p_method text, p_ref text, p_proof text)
returns void language plpgsql security definer set search_path=public as $$
begin
  if app_role() <> 'client' then raise exception 'Only the client can submit a payment this way'; end if;
  update site_bills set method = p_method, ref = p_ref, proof_path = coalesce(p_proof, proof_path),
         paid_on = current_date, status = 'awaiting_confirmation'
   where id = p_bill and paid_by = 'client' and status in ('pending','partly_paid')
     and site_id in (select my_client_sites());
  if not found then raise exception 'Bill not found, not yours to pay, or already submitted'; end if;
end $$;
grant execute on function submit_bill_payment(uuid, text, text, text) to authenticated;

-- proof files live in the existing private bucket 'site-docs', under <site id>/bills/...
drop policy if exists "bills client upload" on storage.objects;
drop policy if exists "bills client read proof" on storage.objects;
create policy "bills client upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'site-docs' and app_role() = 'client'
              and (storage.foldername(name))[1] in (select id::text from my_client_sites()));
create policy "bills client read proof" on storage.objects for select to authenticated
  using (bucket_id = 'site-docs' and exists (select 1 from site_bills b
         where b.proof_path = name and b.paid_by = 'client' and b.site_id in (select my_client_sites())));

-- ===================== 08_features.sql =====================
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

-- ===================== 09_roles_sites.sql =====================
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

-- ===================== 10_boq_ledger_projects_team.sql =====================
-- Run after 09. Adds:
--   1. Projects of any kind (building, road / tarmac, civil, ...) with a contract amount and contract details
--   2. BOQ payment ledger: every payment is charged to a BOQ item (or kept as a plain payment line) and the BOQ balance is tallied
--   3. record_mpesa_entry(): one safe call that saves the M-Pesa record and the ledger line together
--   4. Contractor's team chart: foremen, engineers, architects, QS and anyone else, assigned to projects
-- Safe to run more than once.

-- ============ 1. PROJECTS OF ANY KIND ============
alter table sites
  add column if not exists project_type text default 'building',
  add column if not exists contract_ref text,
  add column if not exists contract_signed_on date,
  add column if not exists scope text;
-- contract_value (the contract amount) already exists from 06_modules.sql

-- Daily report stages were fixed to building stages. Roads, drainage etc. have their own stages, so make it free text.
do $$ declare c text; begin
  for c in select conname from pg_constraint
           where conrelid = 'public.daily_reports'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%stage%' loop
    execute format('alter table daily_reports drop constraint %I', c);
  end loop;
end $$;

-- ============ 2. M-PESA RECORDS: more detail ============
alter table mpesa_transactions
  add column if not exists payee text,
  add column if not exists txn_date date,
  add column if not exists raw_message text;

-- ============ 3. BOQ PAYMENT LEDGER ============
create table if not exists boq_payments (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references sites(id) on delete cascade,
  boq_item_id uuid references boq_items(id) on delete set null,   -- null = plain payment line (not tied to a BOQ item)
  category text,                                                    -- label for a plain payment line, e.g. "Fuel"
  paid_on date not null default current_date,
  amount numeric(14,2) not null check (amount > 0),
  payee text, method text default 'mpesa', ref text, note text,
  mpesa_id uuid references mpesa_transactions(id) on delete set null,
  source text default 'manual',                                     -- manual | mpesa_paste
  created_by uuid references profiles(id) default auth.uid(),
  created_at timestamptz default now()
);
create index if not exists boq_pay_site_idx on boq_payments(site_id, paid_on desc);
create index if not exists boq_pay_item_idx on boq_payments(boq_item_id);

alter table boq_payments enable row level security;
drop policy if exists "boq pay manage" on boq_payments;
create policy "boq pay manage" on boq_payments for all to authenticated
  using (app_role() in ('contractor','site_manager','qs') and site_id in (select my_sites()))
  with check (app_role() in ('contractor','site_manager','qs') and site_id in (select my_sites()));

-- Budget, paid and balance for every BOQ line
create or replace view v_boq_status as
select b.id, b.site_id, b.kind, b.section, b.item_no, b.description, b.unit, b.qty, b.rate,
       b.amount as budget,
       coalesce(p.paid, 0)               as paid,
       b.amount - coalesce(p.paid, 0)    as balance,
       coalesce(p.n, 0)                  as payments,
       p.last_paid, b.created_at
from boq_items b
left join (select boq_item_id, sum(amount) as paid, count(*) as n, max(paid_on) as last_paid
           from boq_payments where boq_item_id is not null group by boq_item_id) p on p.boq_item_id = b.id;
alter view v_boq_status set (security_invoker = true);

-- Record one payment: M-Pesa record + ledger line (+ client payment) in a single step. Runs with the caller's own permissions.
--   p_dest: 'boq'    money paid out, charged to a BOQ item (p_boq) or kept as a plain line (p_category)
--           'client' money received from the client (goes to client payments)
--           'log'    only keep the M-Pesa record
--   p_code may be null for cash / bank lines that have no M-Pesa code.
create or replace function record_mpesa_entry(
  p_site uuid, p_code text, p_amount numeric, p_date date, p_phone text, p_payee text,
  p_direction text, p_dest text, p_boq uuid, p_category text, p_note text, p_raw text,
  p_method text default 'mpesa', p_source text default 'manual'
) returns uuid language plpgsql as $$
declare mid uuid; pid uuid; d date := coalesce(p_date, current_date);
begin
  if p_amount is null or p_amount <= 0 then raise exception 'Amount must be more than 0'; end if;
  if p_dest not in ('boq','client','log') then raise exception 'Unknown destination'; end if;
  if p_dest <> 'boq' and nullif(trim(coalesce(p_code,'')),'') is null then raise exception 'An M-Pesa code is needed for this entry'; end if;
  if p_boq is not null and not exists (select 1 from boq_items where id = p_boq and site_id = p_site) then
    raise exception 'That BOQ item is not on this project';
  end if;

  p_code := nullif(upper(trim(coalesce(p_code,''))), '');
  if p_code is not null then
    if p_code !~ '^[A-Z0-9]{10}$' then raise exception 'An M-Pesa code has 10 letters and numbers (got %)', p_code; end if;
    begin
      insert into mpesa_transactions (site_id, direction, code, amount, phone, purpose, source, note, payee, txn_date, raw_message)
      values (p_site, case when p_dest = 'client' then 'in' else coalesce(nullif(p_direction,''),'out') end, p_code, p_amount, p_phone,
              case p_dest when 'boq' then 'boq_payment' when 'client' then 'client_payment' else 'other' end,
              p_source, p_note, p_payee, d, p_raw)
      returning id into mid;
    exception when unique_violation then
      raise exception 'M-Pesa code % is already recorded. It cannot be entered twice.', p_code;
    end;
  end if;

  if p_dest = 'boq' then
    insert into boq_payments (site_id, boq_item_id, category, paid_on, amount, payee, method, ref, note, mpesa_id, source)
    values (p_site, p_boq, case when p_boq is null then coalesce(nullif(trim(p_category),''), 'General payment') end,
            d, p_amount, p_payee, case when p_code is null then coalesce(nullif(p_method,'mpesa'),'cash') else 'mpesa' end,
            p_code, p_note, mid, p_source)
    returning id into pid;
    return pid;
  elsif p_dest = 'client' then
    insert into client_payments (site_id, received_on, amount, method, ref, note)
    values (p_site, d, p_amount, 'mpesa', p_code, coalesce(p_note, p_payee)) returning id into pid;
    return pid;
  end if;
  return mid;
end $$;
grant execute on function record_mpesa_entry(uuid,text,numeric,date,text,text,text,text,uuid,text,text,text,text,text) to authenticated;

-- ============ 4. CONTRACTOR'S TEAM CHART ============
-- A directory of everyone who works for the contractor. People do not need a login to be listed.
create table if not exists team_members (
  id uuid primary key default gen_random_uuid(),
  full_name text not null,
  member_type text not null default 'other',   -- project_manager | site_manager | engineer | architect | quantity_surveyor | foreman | surveyor | safety_officer | accountant | operator | other
  job_title text, phone text, email text,
  reports_to uuid references team_members(id) on delete set null,
  profile_id uuid references profiles(id) on delete set null,   -- link to their login, if they have one
  active boolean not null default true,
  notes text, created_at timestamptz default now()
);
create table if not exists project_assignments (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references sites(id) on delete cascade,
  member_id uuid not null references team_members(id) on delete cascade,
  assigned_on date default current_date,
  unique (site_id, member_id)
);
alter table team_members enable row level security;
alter table project_assignments enable row level security;
drop policy if exists "team contractor" on team_members;
drop policy if exists "team staff read" on team_members;
drop policy if exists "assign contractor" on project_assignments;
drop policy if exists "assign staff read" on project_assignments;
create policy "team contractor" on team_members for all to authenticated
  using (app_role() = 'contractor') with check (app_role() = 'contractor');
create policy "team staff read" on team_members for select to authenticated
  using (app_role() in ('site_manager','qs','foreman')
         and id in (select member_id from project_assignments where site_id in (select my_sites())));
create policy "assign contractor" on project_assignments for all to authenticated
  using (app_role() = 'contractor') with check (app_role() = 'contractor');
create policy "assign staff read" on project_assignments for select to authenticated
  using (app_role() in ('site_manager','qs','foreman') and site_id in (select my_sites()));

-- audit trail for the new money and team tables
do $$ declare t text; begin
  foreach t in array array['boq_payments','team_members','project_assignments'] loop
    if to_regclass('public.' || t) is not null and to_regproc('public.audit_trg') is not null then
      execute format('drop trigger if exists audit_t on %I', t);
      execute format('create trigger audit_t after insert or update or delete on %I for each row execute function audit_trg()', t);
    end if;
  end loop;
end $$;

-- ===================== 11_upgrade.sql =====================
-- Run after 10. Adds:
--   1. Materials: who delivered, which work it was used for, big-list batches (100+ rows in one save), saved drafts, automatic tally views
--   2. BOQ measurements: dimension sheets (nos x length x width x height) that tally the quantity done on every BOQ line
--   3. Approvals centre: one queue for purchases, payments, variations and other requests
--   4. Messaging: unread counts that stay, replies, delete/edit, group chats, more tags
-- Safe to run more than once.

-- ============ 1. MATERIALS ============
alter table material_receipts
  add column if not exists delivered_by text,        -- driver / person / lorry that brought it
  add column if not exists vehicle_no text,
  add column if not exists batch_id uuid;
alter table daily_material_usage
  add column if not exists work_item text,           -- free text: "Column casting, Block B"
  add column if not exists boq_item_id uuid references boq_items(id) on delete set null,
  add column if not exists used_by text,
  add column if not exists batch_id uuid;
create index if not exists rcpt_batch_idx on material_receipts(batch_id);
create index if not exists use_batch_idx on daily_material_usage(batch_id);
create index if not exists use_boq_idx on daily_material_usage(boq_item_id);

-- every big-list save is recorded so it can be reviewed or undone as one piece
create table if not exists ledger_batches (
  id uuid primary key,
  site_id uuid not null references sites(id) on delete cascade,
  mode text not null check (mode in ('in','out')),
  rows_count int not null default 0,
  total_value numeric(16,2) default 0,
  note text,
  created_by uuid references profiles(id) default auth.uid(),
  created_at timestamptz default now()
);
-- unfinished lists, saved as you type so a 100-item list can be filled over several days or on another phone
create table if not exists ledger_drafts (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references sites(id) on delete cascade,
  user_id uuid not null default auth.uid() references profiles(id) on delete cascade,
  name text not null default 'My list',
  mode text not null default 'in',
  meta jsonb default '{}'::jsonb,
  rows jsonb not null default '[]'::jsonb,
  updated_at timestamptz default now(),
  unique (site_id, user_id, name)
);
alter table ledger_batches enable row level security;
alter table ledger_drafts enable row level security;
drop policy if exists "batch read" on ledger_batches; drop policy if exists "batch write" on ledger_batches;
create policy "batch read" on ledger_batches for select to authenticated
  using (app_role() in ('contractor','site_manager','qs','foreman') and site_id in (select my_sites()));
create policy "batch write" on ledger_batches for all to authenticated
  using (app_role() in ('contractor','site_manager','foreman') and site_id in (select my_sites()))
  with check (app_role() in ('contractor','site_manager','foreman') and site_id in (select my_sites()));
drop policy if exists "draft own" on ledger_drafts;
create policy "draft own" on ledger_drafts for all to authenticated
  using (user_id = auth.uid() and site_id in (select my_sites()))
  with check (user_id = auth.uid() and site_id in (select my_sites()));

-- Deliveries with who brought them (the older v_receipt_costs view is left alone)
create or replace view v_receipts_full as
select r.id, r.site_id, r.material_id, r.supplier_id, r.received_date, r.qty, r.unit_price, r.delivery_note_no, r.delivered_by, r.vehicle_no,
       r.batch_id, r.received_by, r.notes, r.created_at,
       m.name as material_name, m.category, m.unit, coalesce(s.name, 'Not stated') as supplier_name,
       case when r.trip_prices is not null then (select sum(p) from unnest(r.trip_prices) p) else r.qty * coalesce(r.unit_price, m.default_price) end as total_cost
from material_receipts r join materials m on m.id = r.material_id left join suppliers s on s.id = r.supplier_id;
alter view v_receipts_full set (security_invoker = true);

-- Usage with the work it was used for, valued at the average price paid on that site
create or replace view v_usage_full as
select u.id, u.site_id, u.material_id, u.used_on, u.qty_used, u.work_item, u.boq_item_id, u.used_by, u.batch_id, u.report_id,
       m.name as material_name, m.unit, m.category,
       coalesce(nullif(trim(u.work_item), ''), b.description, 'Work not stated') as work_label,
       u.qty_used * coalesce((select sum(x.total_cost) / nullif(sum(x.qty), 0) from v_receipts_full x where x.site_id = u.site_id and x.material_id = u.material_id), m.default_price) as value_used
from daily_material_usage u join materials m on m.id = u.material_id left join boq_items b on b.id = u.boq_item_id;
alter view v_usage_full set (security_invoker = true);

-- The tally: per material, how much came in, how much was used, what is left, and what it is worth
create or replace view v_material_tally as
select r.site_id, r.material_id, r.material_name, r.category, r.unit,
       r.received, r.received_value, r.deliveries, r.suppliers,
       coalesce(u.used, 0) as used, coalesce(u.used_value, 0) as used_value,
       r.received - coalesce(u.used, 0) as in_stock,
       (r.received - coalesce(u.used, 0)) * (r.received_value / nullif(r.received, 0)) as stock_value
from (select site_id, material_id, material_name, category, unit, sum(qty) as received, sum(total_cost) as received_value,
             count(*) as deliveries, count(distinct supplier_name) as suppliers
      from v_receipts_full group by 1,2,3,4,5) r
left join (select site_id, material_id, sum(qty_used) as used, sum(value_used) as used_value from v_usage_full group by 1,2) u
  on u.site_id = r.site_id and u.material_id = r.material_id;
alter view v_material_tally set (security_invoker = true);

-- One safe call that saves a whole list (100, 300, 1000 rows) or nothing. Runs with the caller's own permissions.
-- p_rows: [{date, item, qty, price, total, supplier, delivered_by, vehicle, dn, work, boq_id, used_by, note}]
create or replace function save_ledger_batch(p_site uuid, p_mode text, p_rows jsonb, p_batch uuid default gen_random_uuid(), p_note text default null)
returns jsonb language plpgsql as $$
declare r jsonb; mid uuid; sid uuid; n int := 0; made int := 0; tot numeric := 0; d date; q numeric; pr numeric; nm text; sn text; dp numeric;
begin
  if p_mode not in ('in','out') then raise exception 'Mode must be in or out'; end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then raise exception 'The list is empty'; end if;
  if exists (select 1 from ledger_batches where id = p_batch) then raise exception 'This list was already saved'; end if;
  for r in select * from jsonb_array_elements(p_rows) loop
    nm := nullif(trim(r->>'item'), ''); q := nullif(r->>'qty', '')::numeric; pr := nullif(r->>'price', '')::numeric;
    if nm is null or q is null or q <= 0 then raise exception 'Row % needs an item and a quantity', n + 1; end if;
    d := coalesce(nullif(r->>'date', '')::date, current_date);
    select id, default_price into mid, dp from materials where lower(name) = lower(nm) limit 1;
    if mid is null then
      insert into materials(name, category, unit, default_price)
      values (nm, 'other', coalesce(nullif(r->>'unit', ''), 'piece'), coalesce(pr, 0)) returning id, default_price into mid, dp;
      made := made + 1;
    end if;
    if p_mode = 'in' then
      sn := nullif(trim(r->>'supplier'), ''); sid := null;
      if sn is not null then
        select id into sid from suppliers where lower(name) = lower(sn) limit 1;
        if sid is null then insert into suppliers(name) values (sn) returning id into sid; end if;
      end if;
      insert into material_receipts(site_id, material_id, supplier_id, received_date, qty, unit_price, delivery_note_no, delivered_by, vehicle_no, notes, received_by, batch_id)
      values (p_site, mid, sid, d, q, pr, nullif(r->>'dn', ''), nullif(r->>'delivered_by', ''), nullif(r->>'vehicle', ''), nullif(r->>'note', ''), auth.uid(), p_batch);
      tot := tot + q * coalesce(pr, dp, 0);
    else
      insert into daily_material_usage(site_id, material_id, used_on, qty_used, work_item, boq_item_id, used_by, batch_id)
      values (p_site, mid, d, q, nullif(r->>'work', ''), nullif(r->>'boq_id', '')::uuid, nullif(r->>'used_by', ''), p_batch);
      tot := tot + q * coalesce(pr, dp, 0);
    end if;
    n := n + 1;
  end loop;
  insert into ledger_batches(id, site_id, mode, rows_count, total_value, note) values (p_batch, p_site, p_mode, n, tot, p_note);
  return jsonb_build_object('batch', p_batch, 'rows', n, 'new_items', made, 'total', tot);
end $$;
grant execute on function save_ledger_batch(uuid, text, jsonb, uuid, text) to authenticated;

-- Undo a whole list
create or replace function undo_ledger_batch(p_batch uuid) returns int language plpgsql as $$
declare a int; b int;
begin
  delete from material_receipts where batch_id = p_batch; get diagnostics a = row_count;
  delete from daily_material_usage where batch_id = p_batch; get diagnostics b = row_count;
  delete from ledger_batches where id = p_batch;
  return a + b;
end $$;
grant execute on function undo_ledger_batch(uuid) to authenticated;

-- ============ 2. BOQ MEASUREMENTS ============
create table if not exists boq_measurements (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references sites(id) on delete cascade,
  boq_item_id uuid not null references boq_items(id) on delete cascade,
  measured_on date not null default current_date,
  location text,                                   -- where: "Column C1, Block A"
  nos numeric(14,3) not null default 1,            -- number of identical items (or the quantity itself when there are no dimensions)
  length numeric(14,3), width numeric(14,3), height numeric(14,3),
  sign smallint not null default 1 check (sign in (1, -1)),   -- -1 = deduction (openings, voids)
  qty numeric(16,3) generated always as (round(sign * nos * coalesce(length, 1) * coalesce(width, 1) * coalesce(height, 1), 3)) stored,
  note text,
  source text default 'manual',                    -- manual | text
  batch_id uuid,
  measured_by uuid references profiles(id) default auth.uid(),
  created_at timestamptz default now()
);
create index if not exists meas_item_idx on boq_measurements(boq_item_id);
create index if not exists meas_site_idx on boq_measurements(site_id, measured_on desc);
alter table boq_measurements enable row level security;
drop policy if exists "meas manage" on boq_measurements;
create policy "meas manage" on boq_measurements for all to authenticated
  using (app_role() in ('contractor','site_manager','qs') and site_id in (select my_sites()))
  with check (app_role() in ('contractor','site_manager','qs') and site_id in (select my_sites()));

-- For every BOQ line: planned quantity, quantity measured so far, % done, value of work done, money paid
create or replace view v_boq_progress as
select b.id, b.site_id, b.kind, b.section, b.item_no, b.description, b.unit, b.qty, b.rate, b.amount as budget,
       coalesce(m.done, 0) as done_qty, coalesce(m.n, 0) as lines, m.last_on,
       case when b.qty > 0 then round(coalesce(m.done, 0) / b.qty * 100, 1) else null end as pct_done,
       coalesce(m.done, 0) * coalesce(b.rate, 0) as value_done,
       coalesce(p.paid, 0) as paid, b.created_at
from boq_items b
left join (select boq_item_id, sum(qty) as done, count(*) as n, max(measured_on) as last_on from boq_measurements group by 1) m on m.boq_item_id = b.id
left join (select boq_item_id, sum(amount) as paid from boq_payments where boq_item_id is not null group by 1) p on p.boq_item_id = b.id;
alter view v_boq_progress set (security_invoker = true);

-- ============ 3. APPROVALS CENTRE ============
create table if not exists approval_requests (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references sites(id) on delete cascade,
  kind text not null default 'other' check (kind in ('purchase','payment','variation','material','labour','other')),
  title text not null,
  details text,
  amount numeric(14,2) not null default 0 check (amount >= 0),
  needed_by date,
  priority text not null default 'normal' check (priority in ('low','normal','urgent')),
  status text not null default 'pending' check (status in ('pending','approved','rejected','more_info','cancelled')),
  boq_item_id uuid references boq_items(id) on delete set null,
  attachment_path text,
  requested_by uuid references profiles(id) default auth.uid(),
  decided_by uuid references profiles(id), decided_at timestamptz, decision_note text,
  created_at timestamptz default now()
);
create index if not exists appr_site_idx on approval_requests(site_id, status, created_at desc);
alter table approval_requests enable row level security;
drop policy if exists "appr approvers" on approval_requests; drop policy if exists "appr own read" on approval_requests;
drop policy if exists "appr own add" on approval_requests; drop policy if exists "appr own edit" on approval_requests;
create policy "appr approvers" on approval_requests for all to authenticated
  using (app_role() in ('contractor','site_manager') and site_id in (select my_sites()))
  with check (app_role() in ('contractor','site_manager') and site_id in (select my_sites()));
create policy "appr own read" on approval_requests for select to authenticated
  using (app_role() in ('qs','foreman') and site_id in (select my_sites()) and requested_by = auth.uid());
create policy "appr own add" on approval_requests for insert to authenticated
  with check (app_role() in ('qs','foreman') and site_id in (select my_sites()) and requested_by = auth.uid());
create policy "appr own edit" on approval_requests for update to authenticated
  using (app_role() in ('qs','foreman') and requested_by = auth.uid() and status in ('pending','more_info'))
  with check (app_role() in ('qs','foreman') and requested_by = auth.uid());

create or replace function approval_guard() returns trigger language plpgsql security definer set search_path=public as $$
declare r text := app_role();
begin
  if tg_op = 'INSERT' then
    new.requested_by := auth.uid(); new.created_at := now();
    if r in ('qs','foreman') then new.status := 'pending'; new.decided_by := null; new.decided_at := null; new.decision_note := null; end if;
  elsif new.status is distinct from old.status then
    if r in ('qs','foreman') then
      -- requesters can only withdraw, or answer a "more info" question by putting it back to pending
      if not (new.status = 'cancelled' or (old.status = 'more_info' and new.status = 'pending')) then raise exception 'Only the contractor or site manager can decide a request'; end if;
    else
      if old.requested_by = auth.uid() and r <> 'contractor' and new.status in ('approved','rejected') then raise exception 'You cannot approve your own request'; end if;
      new.decided_by := auth.uid(); new.decided_at := now();
    end if;
  elsif r in ('qs','foreman') then
    new.status := old.status; new.decided_by := old.decided_by; new.decided_at := old.decided_at; new.decision_note := old.decision_note; new.requested_by := old.requested_by;
  end if;
  return new;
end $$;
drop trigger if exists approval_guard_t on approval_requests;
create trigger approval_guard_t before insert or update on approval_requests for each row execute function approval_guard();

create or replace function approval_notify() returns trigger language plpgsql security definer set search_path=public as $$
begin
  if tg_op = 'INSERT' then
    perform notify_users(site_users(new.site_id, array['contractor','site_manager']), new.site_id, 'approval',
      case when new.priority = 'urgent' then 'URGENT approval: ' else 'Approval needed: ' end || new.title,
      case when new.amount > 0 then 'KES ' || new.amount else coalesce(new.details, '') end, 'appr:' || new.id);
  elsif new.status is distinct from old.status and new.status <> 'cancelled' then
    perform notify_users(array[new.requested_by], new.site_id, 'approval', 'Your request was ' || replace(new.status, '_', ' '),
      new.title || coalesce(' - ' || new.decision_note, ''), 'apprd:' || new.id || ':' || new.status);
  end if;
  return new;
end $$;
drop trigger if exists approval_notify_t on approval_requests;
create trigger approval_notify_t after insert or update on approval_requests for each row execute function approval_notify();

-- Decide many at once (runs with the caller's own permissions, so the guard above still applies)
create or replace function decide_approvals(p_ids uuid[], p_status text, p_note text default null) returns int language plpgsql as $$
declare n int;
begin
  if p_status not in ('approved','rejected','more_info') then raise exception 'Unknown decision'; end if;
  update approval_requests set status = p_status, decision_note = p_note where id = any(p_ids) and status in ('pending','more_info');
  get diagnostics n = row_count; return n;
end $$;
grant execute on function decide_approvals(uuid[], text, text) to authenticated;

do $$ declare t text; begin
  foreach t in array array['approval_requests','boq_measurements','ledger_batches'] loop
    if to_regclass('public.' || t) is not null and to_regproc('public.audit_trg') is not null then
      execute format('drop trigger if exists audit_t on %I', t);
      execute format('create trigger audit_t after insert or update or delete on %I for each row execute function audit_trg()', t);
    end if;
  end loop;
end $$;

-- ============ 4. MESSAGING ============
do $$ declare c text; begin
  for c in select conname from pg_constraint where conrelid = 'public.conversations'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%type%' loop
    execute format('alter table conversations drop constraint %I', c);
  end loop;
  for c in select conname from pg_constraint where conrelid = 'public.messages'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%tag%' loop
    execute format('alter table messages drop constraint %I', c);
  end loop;
end $$;
alter table conversations add constraint conversations_type_check check (type in ('general','direct','group'));
alter table messages add constraint messages_tag_check check (tag is null or tag in ('report','summary','payment','progress','approval','delivery','issue','urgent'));
alter table messages
  add column if not exists reply_to uuid references messages(id) on delete set null,
  add column if not exists deleted_at timestamptz,
  add column if not exists edited_at timestamptz;

create table if not exists conversation_reads (
  conversation_id uuid references conversations(id) on delete cascade,
  user_id uuid references profiles(id) on delete cascade default auth.uid(),
  last_read_at timestamptz not null default now(),
  primary key (conversation_id, user_id)
);
alter table conversation_reads enable row level security;
drop policy if exists "reads own" on conversation_reads;
create policy "reads own" on conversation_reads for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

-- people may edit or delete (hide) their own messages
drop policy if exists "edit own msgs" on messages;
create policy "edit own msgs" on messages for update to authenticated
  using (sender_id = auth.uid() and conversation_id in (select my_convs())) with check (sender_id = auth.uid());
-- see who else has read (members can read each other's read marks, for tick marks)
drop policy if exists "reads members" on conversation_reads;
create policy "reads members" on conversation_reads for select to authenticated using (conversation_id in (select my_convs()));

create or replace function mark_read(p_conv uuid) returns void language sql as $$
  insert into conversation_reads(conversation_id, user_id, last_read_at) values (p_conv, auth.uid(), now())
  on conflict (conversation_id, user_id) do update set last_read_at = now()
$$;
grant execute on function mark_read(uuid) to authenticated;

-- Group chat: management roles can start one and add anyone they share a site with
create or replace function start_group(p_title text, p_members uuid[], p_site uuid default null) returns uuid
language plpgsql security definer set search_path=public as $$
declare me uuid := auth.uid(); cid uuid; u uuid;
begin
  if app_role() not in ('contractor','site_manager','qs') then raise exception 'Only the contractor, site manager or QS can start a group'; end if;
  if nullif(trim(p_title), '') is null then raise exception 'Give the group a name'; end if;
  if p_members is null or array_length(p_members, 1) is null then raise exception 'Pick at least one person'; end if;
  insert into conversations(type, site_id, title, created_by) values ('group', p_site, trim(p_title), me) returning id into cid;
  insert into conversation_members values (cid, me) on conflict do nothing;
  foreach u in array p_members loop
    if u <> me and exists (select 1 from profiles where id = u) then insert into conversation_members values (cid, u) on conflict do nothing; end if;
  end loop;
  insert into conversation_reads(conversation_id, user_id) values (cid, me) on conflict do nothing;
  return cid;
end $$;
grant execute on function start_group(text, uuid[], uuid) to authenticated;

-- One call for the chat list: last message and unread count for every chat I am in
create or replace function chat_overview()
returns table(conversation_id uuid, last_body text, last_at timestamptz, last_sender uuid, unread bigint) language plpgsql as $$
begin
  -- first time ever: start from "everything read" so old history does not show as unread
  if not exists (select 1 from conversation_reads where user_id = auth.uid()) then
    insert into conversation_reads(conversation_id, user_id, last_read_at)
      select id, auth.uid(), now() from conversations where id in (select my_convs()) on conflict do nothing;
  end if;
  return query
  select c.id, coalesce(lm.body, case when lm.attachment_name is not null then '📎 ' || lm.attachment_name end), lm.created_at, lm.sender_id,
         (select count(*) from messages m where m.conversation_id = c.id and m.sender_id <> auth.uid() and m.deleted_at is null
            and m.created_at > coalesce((select r.last_read_at from conversation_reads r where r.conversation_id = c.id and r.user_id = auth.uid()), 'epoch'::timestamptz))
  from conversations c
  left join lateral (select m.body, m.attachment_name, m.created_at, m.sender_id from messages m where m.conversation_id = c.id and m.deleted_at is null order by m.created_at desc limit 1) lm on true
  where c.id in (select my_convs());
end $$;
grant execute on function chat_overview() to authenticated;

do $$ begin
  begin alter publication supabase_realtime add table conversation_reads; exception when others then null; end;
end $$;

-- ===================== 14_accounts.sql =====================
-- Run after 11 (and after 13 if you used it). Accounts are created by the contractor, not by the public.
-- Adds three contractor-only functions: list users, create a user, set a user's password.
-- Also afterwards in Supabase: Authentication > Sign In / Providers > turn OFF "Allow new users to sign up".
-- Safe to run more than once.
create extension if not exists pgcrypto;

create or replace function admin_list_users() returns table (id uuid, email text, full_name text, role text, last_sign_in_at timestamptz)
language plpgsql security definer set search_path = public, auth as $$
begin
  if app_role() is distinct from 'contractor' then raise exception 'Only the contractor can do this'; end if;
  return query select u.id, u.email::text, p.full_name, p.role, u.last_sign_in_at
               from auth.users u left join profiles p on p.id = u.id order by p.full_name nulls last, u.email;
end $$;

create or replace function admin_create_user(p_email text, p_password text, p_name text, p_role text) returns uuid
language plpgsql security definer set search_path = public, auth as $$
declare uid uuid := gen_random_uuid(); e text := lower(trim(coalesce(p_email, '')));
begin
  if app_role() is distinct from 'contractor' then raise exception 'Only the contractor can do this'; end if;
  if e !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Enter a valid email'; end if;
  if length(coalesce(p_password, '')) < 8 then raise exception 'Password must be at least 8 characters'; end if;
  if p_role not in ('contractor', 'site_manager', 'qs', 'foreman', 'client') then raise exception 'Unknown role'; end if;
  if exists (select 1 from auth.users where lower(email) = e) then raise exception 'That email already has an account'; end if;
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at, confirmation_token, recovery_token, email_change_token_new, email_change)
  values ('00000000-0000-0000-0000-000000000000', uid, 'authenticated', 'authenticated', e, crypt(p_password, gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', jsonb_build_object('full_name', p_name), now(), now(), '', '', '', '');
  insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
  values (gen_random_uuid(), uid, uid::text, jsonb_build_object('sub', uid::text, 'email', e, 'email_verified', true), 'email', now(), now(), now());
  insert into profiles (id, full_name, role) values (uid, nullif(trim(p_name), ''), p_role)
    on conflict (id) do update set full_name = excluded.full_name, role = excluded.role;
  return uid;
end $$;

create or replace function admin_set_password(p_user uuid, p_password text) returns void
language plpgsql security definer set search_path = public, auth as $$
begin
  if app_role() is distinct from 'contractor' then raise exception 'Only the contractor can do this'; end if;
  if length(coalesce(p_password, '')) < 8 then raise exception 'Password must be at least 8 characters'; end if;
  update auth.users set encrypted_password = crypt(p_password, gen_salt('bf')), updated_at = now() where id = p_user;
  if not found then raise exception 'User not found'; end if;
end $$;

revoke all on function admin_list_users(), admin_create_user(text, text, text, text), admin_set_password(uuid, text) from public, anon;
grant execute on function admin_list_users(), admin_create_user(text, text, text, text), admin_set_password(uuid, text) to authenticated;

-- ===================== 12_test_building.sql =====================
-- OPTIONAL test data. Run after 11_upgrade.sql, in the Supabase SQL editor.
-- Creates one project "TEST - 3-Bedroom Maisonette" with a BOQ, measurement lines, payments and daily reports,
-- so you can try Money > Measurements, BOQ tracker, Payment ledger, Live board and Reports with real-looking numbers.
-- Safe to run more than once (it does nothing if the test project already exists).
--
-- What to look for:
--   * First floor slab is measured at 14.4 m3 against 14 planned  -> shows the "over planned qty" warning.
--   * Walling has two deductions (windows, door)                  -> shows a negative line and a running total.
--   * Roof trusses and floor tiles have no measurements yet       -> shows "Measure" instead of a sheet.
--
-- To remove it all later:  delete from sites where name = 'TEST - 3-Bedroom Maisonette';

do $$
declare sid uuid; b record;
begin
  if exists (select 1 from sites where name = 'TEST - 3-Bedroom Maisonette') then
    raise notice 'Test project already exists. Nothing added.'; return;
  end if;

  insert into sites (name, location, status, project_type, contract_value, contract_ref, contract_signed_on, start_date, planned_end, scope)
  values ('TEST - 3-Bedroom Maisonette', 'Ruaka, Kiambu', 'active', 'building', 3850000, 'TEST/2026/001', date '2026-09-14',
          date '2026-09-21', date '2027-03-31', 'Two-storey 3-bedroom maisonette, 12 m x 8 m. Test data only.')
  returning id into sid;

  -- BOQ lines: (key, section, item_no, description, unit, qty, rate, kind)
  create temp table _boq (k text, section text, item_no text, descr text, unit text, qty numeric, rate numeric, kind text) on commit drop;
  insert into _boq values
    ('exc',  'Substructure',   'A1', 'Excavate foundation trenches and pads',        'm3',  60,    850,   'main'),
    ('blind','Substructure',   'A2', 'Concrete grade 15 blinding',                    'm3',  6,     14500, 'main'),
    ('found','Substructure',   'A3', 'Reinforced concrete C25 foundations',           'm3',  22,    18500, 'main'),
    ('wall', 'Superstructure', 'B1', 'Walling, 200 mm machine-cut stone',             'm2',  260,   2100,  'main'),
    ('col',  'Superstructure', 'B2', 'Reinforced concrete C25 columns',               'm3',  9,     21000, 'main'),
    ('slab', 'Superstructure', 'B3', 'Reinforced concrete C25 first floor slab',      'm3',  14,    22000, 'main'),
    ('roof', 'Roofing',        'C1', 'Roof trusses and timber',                       'm2',  110,   2800,  'main'),
    ('plast','Finishes',       'D1', 'Internal wall plaster',                         'm2',  380,   450,   'main'),
    ('tile', 'Finishes',       'D2', 'Floor tiles, supplied and laid',                'm2',  140,   1800,  'main'),
    ('lwall','Labour',         'L1', 'Masonry labour for walling',                    'm2',  260,   450,   'labour');
  insert into boq_items (site_id, kind, section, item_no, description, unit, qty, rate)
  select sid, kind, section, item_no, descr, unit, qty, rate from _boq order by item_no;

  -- Measurement lines: (item key, date, location, nos, length, width, height, sign)
  create temp table _m (k text, d date, loc text, nos numeric, l numeric, w numeric, h numeric, s smallint) on commit drop;
  insert into _m values
    ('exc',  date '2026-09-28', 'Trench, long sides',        2, 12,  0.6, 1.2, 1),
    ('exc',  date '2026-09-28', 'Trench, short sides',       2, 8,   0.6, 1.2, 1),
    ('exc',  date '2026-09-30', 'Column pads',               8, 1.2, 1.2, 1.5, 1),
    ('blind',date '2026-10-03', 'Under pads',                8, 1.4, 1.4, 0.05, 1),
    ('blind',date '2026-10-03', 'Under strip footing',       2, 12,  0.8, 0.05, 1),
    ('found',date '2026-10-08', 'Column pads',               8, 1.2, 1.2, 0.4, 1),
    ('found',date '2026-10-10', 'Strip footing, long sides', 2, 12,  0.6, 0.3, 1),
    ('found',date '2026-10-10', 'Strip footing, short sides',2, 8,   0.6, 0.3, 1),
    ('wall', date '2026-10-22', 'Ground floor, north and south', 2, 12, 3,   null, 1),
    ('wall', date '2026-10-22', 'Ground floor, east and west',   2, 8,  3,   null, 1),
    ('wall', date '2026-10-24', 'Less windows W1',               4, 1.2, 1.2, null, -1),
    ('wall', date '2026-10-24', 'Less door D1',                  2, 0.9, 2.1, null, -1),
    ('col',  date '2026-10-30', 'Columns C1, ground floor',      8, 0.23, 0.23, 3, 1),
    ('col',  date '2026-10-30', 'Columns C2, ground floor',      4, 0.23, 0.3,  3, 1),
    ('slab', date '2026-11-14', 'First floor slab',              1, 12,  8,   0.15, 1),
    ('plast',date '2026-11-20', 'Bedroom 1 walls',               1, 14,  3,   null, 1),
    ('plast',date '2026-11-20', 'Bedroom 2 walls',               1, 13,  3,   null, 1);
  insert into boq_measurements (site_id, boq_item_id, measured_on, location, nos, length, width, height, sign, source)
  select sid, i.id, m.d, m.loc, m.nos, m.l, m.w, m.h, m.s, 'manual'
  from _m m join _boq b on b.k = m.k join boq_items i on i.site_id = sid and i.item_no = b.item_no
  order by m.d;

  -- Payments charged to BOQ lines: (item key, date, amount, payee, method)
  create temp table _p (k text, d date, amt numeric, payee text, method text) on commit drop;
  insert into _p values
    ('exc',  date '2026-09-30', 40000,  'Kamau Excavators',     'mpesa'),
    ('found',date '2026-10-09', 120000, 'Nyota Ready-Mix',      'bank'),
    ('found',date '2026-10-12', 90000,  'Nyota Ready-Mix',      'bank'),
    ('wall', date '2026-10-23', 200000, 'Machine Stone Supplies','mpesa'),
    ('lwall',date '2026-10-31', 55000,  'Mwangi (mason)',        'cash'),
    ('slab', date '2026-11-14', 150000, 'Nyota Ready-Mix',      'bank');
  insert into boq_payments (site_id, boq_item_id, paid_on, amount, payee, method, source, note)
  select sid, i.id, p.d, p.amt, p.payee, p.method, 'manual', 'Test data'
  from _p p join _boq b on b.k = p.k join boq_items i on i.site_id = sid and i.item_no = b.item_no;

  -- Client money: one invoice and one payment
  insert into invoices (site_id, invoice_no, issue_date, due_date, description, amount, status)
  values (sid, 'INV-001', date '2026-10-15', date '2026-10-29', 'Valuation 1: substructure', 950000, 'paid'),
         (sid, 'INV-002', date '2026-11-16', date '2026-11-30', 'Valuation 2: walling, columns and slab', 1100000, 'sent');
  insert into client_payments (site_id, received_on, amount, method, ref, note)
  values (sid, date '2026-10-27', 950000, 'bank', 'TEST-0001', 'Valuation 1');

  -- Daily reports so the Live board and Reports have a progress trend
  insert into daily_reports (site_id, report_date, stage, work_done, progress_pct, status) values
    (sid, date '2026-10-10', 'casting',    'Foundations cast and curing started.',        15, 'reviewed'),
    (sid, date '2026-10-30', 'other',      'Ground floor walling up to lintel level.',    32, 'reviewed'),
    (sid, date '2026-11-14', 'casting',    'First floor slab cast.',                      46, 'reviewed'),
    (sid, date '2026-11-20', 'other',      'Internal plastering started on first floor.', 52, 'submitted');

  raise notice 'Test project created: TEST - 3-Bedroom Maisonette';
end $$;

-- ===================== 13_test_users.sql =====================
-- OPTIONAL test logins. Run after 12_test_building.sql. Every password is: Test@12345
--   contractor@test.com   contractor  (sees everything)
--   manager@test.com      site manager
--   qs@test.com           QS
--   foreman@test.com      foreman
--   client@test.com       client
-- Safe to run more than once. Delete these accounts before using the system for real.

create extension if not exists pgcrypto;

do $$
declare
  r record; uid uuid; sid uuid;
begin
  select id into sid from sites where name = 'TEST - 3-Bedroom Maisonette';

  for r in select * from (values
    ('contractor@test.com', 'Test Contractor',   'contractor'),
    ('manager@test.com',    'Test Site Manager', 'site_manager'),
    ('qs@test.com',         'Test QS',           'qs'),
    ('foreman@test.com',    'Test Foreman',      'foreman'),
    ('client@test.com',     'Test Client',       'client')
  ) as t(email, full_name, role)
  loop
    select id into uid from auth.users where email = r.email;
    if uid is null then
      uid := gen_random_uuid();
      insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
        raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
        confirmation_token, recovery_token, email_change_token_new, email_change)
      values ('00000000-0000-0000-0000-000000000000', uid, 'authenticated', 'authenticated', r.email,
        crypt('Test@12345', gen_salt('bf')), now(),
        '{"provider":"email","providers":["email"]}', jsonb_build_object('full_name', r.full_name), now(), now(),
        '', '', '', '');
      insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
      values (gen_random_uuid(), uid, uid::text, jsonb_build_object('sub', uid::text, 'email', r.email, 'email_verified', true),
        'email', now(), now(), now());
    end if;

    -- the signup trigger makes the profile; set the role and name explicitly
    insert into profiles (id, full_name, role) values (uid, r.full_name, r.role)
      on conflict (id) do update set full_name = excluded.full_name, role = excluded.role;

    if sid is not null then
      if r.role in ('site_manager', 'qs', 'foreman') then
        insert into site_members (site_id, user_id) values (sid, uid) on conflict do nothing;
      elsif r.role = 'client' then
        update sites set client_id = uid where id = sid;
      end if;
    end if;
  end loop;

  raise notice 'Test users ready. Password for all: Test@12345';
end $$;
