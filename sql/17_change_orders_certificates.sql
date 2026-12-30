-- Run after 16. Safe to run more than once.
-- Change orders (variations) and interim payment certificates with retention.
create table if not exists change_orders (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references sites(id) on delete cascade,
  co_no text, title text not null, description text,
  amount numeric(14,2) not null default 0,            -- positive = extra work, negative = omission
  status text not null default 'draft' check (status in ('draft','submitted','approved','rejected')),
  requested_on date default current_date, decided_on date,
  decided_by uuid references profiles(id),
  created_by uuid references profiles(id) default auth.uid(),
  created_at timestamptz default now()
);
create table if not exists payment_certificates (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references sites(id) on delete cascade,
  cert_no int not null, cert_date date default current_date, period_to date,
  gross_to_date numeric(14,2) not null default 0,     -- value of work done to date (before retention)
  retention_pct numeric(5,2) not null default 10,
  retention_amount numeric(14,2) not null default 0,
  net_to_date numeric(14,2) not null default 0,
  previous_net numeric(14,2) not null default 0,      -- net certified by earlier certificates
  amount_due numeric(14,2) not null default 0,        -- this certificate
  note text,
  status text not null default 'draft' check (status in ('draft','issued','paid')),
  created_by uuid references profiles(id) default auth.uid(),
  created_at timestamptz default now(),
  unique (site_id, cert_no)
);
create index if not exists co_site_idx on change_orders(site_id, requested_on desc);
create index if not exists cert_site_idx on payment_certificates(site_id, cert_no);

alter table change_orders enable row level security;
alter table payment_certificates enable row level security;
drop policy if exists "co manage" on change_orders;
drop policy if exists "co client read" on change_orders;
create policy "co manage" on change_orders for all to authenticated
  using (app_role() in ('contractor','site_manager','qs') and site_id in (select my_sites()))
  with check (app_role() in ('contractor','site_manager','qs') and site_id in (select my_sites()));
create policy "co client read" on change_orders for select to authenticated
  using (status in ('submitted','approved','rejected') and site_id in (select my_client_sites()));
drop policy if exists "cert manage" on payment_certificates;
drop policy if exists "cert client read" on payment_certificates;
create policy "cert manage" on payment_certificates for all to authenticated
  using (app_role() in ('contractor','qs') and site_id in (select my_sites()))
  with check (app_role() in ('contractor','qs') and site_id in (select my_sites()));
create policy "cert client read" on payment_certificates for select to authenticated
  using (status in ('issued','paid') and site_id in (select my_client_sites()));
