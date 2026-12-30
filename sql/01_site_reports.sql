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
