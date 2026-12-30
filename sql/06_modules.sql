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
