-- RUN_7_FLOORS_INVOICES.sql: cost ledger, floor works, Ruthiruini floors and Getech invoices. Run after RUN_6. Safe to run again.

-- ===================== 30_cost_ledger.sql =====================
alter table sites add column if not exists status_reason text, add column if not exists deleted_at timestamptz;
create table if not exists cost_entries (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references sites(id) on delete cascade,
  entry_date date, date_note text,
  supplier text not null, section text not null default 'General',
  description text not null, amount numeric not null,
  created_by uuid default auth.uid(), created_at timestamptz default now());
alter table cost_entries enable row level security;
drop policy if exists "cost staff" on cost_entries;
create policy "cost staff" on cost_entries for all to authenticated
  using (app_role() in ('contractor','qs','site_manager') and site_id in (select my_sites()))
  with check (app_role() in ('contractor','qs','site_manager') and site_id in (select my_sites()));


-- ===================== 30_floor_works.sql =====================
-- Floor works: tick delivered materials into a floor stage. Safe to run more than once.
alter table daily_material_usage
  add column if not exists receipt_id uuid references material_receipts(id) on delete cascade,
  add column if not exists floor_stage text;
create or replace function check_receipt_use() returns trigger language plpgsql as $$
declare have numeric; used numeric;
begin
  if new.receipt_id is null then return new; end if;
  select qty into have from material_receipts where id = new.receipt_id for update;
  select coalesce(sum(qty_used),0) into used from daily_material_usage where receipt_id = new.receipt_id and id <> new.id;
  if used + new.qty_used > have then raise exception 'Only % left from this delivery', have - used; end if;
  return new;
end $$;
drop trigger if exists trg_receipt_use on daily_material_usage;
create trigger trg_receipt_use before insert or update on daily_material_usage for each row execute function check_receipt_use();
notify pgrst, 'reload schema';


-- ===================== 31_ruthiruini_floors.sql =====================
-- Ruthiruini: labour BOQ per floor and Getech invoices. Run after 30_floor_works.sql. Safe to run again.
create table if not exists contractor_invoices (
  id uuid primary key default gen_random_uuid(), site_id uuid not null references sites(id) on delete cascade,
  inv_date date not null, description text, labour numeric(14,2) not null default 0, material numeric(14,2) not null default 0,
  brought_forward numeric(14,2) not null default 0, note text, unique (site_id, inv_date));
alter table contractor_invoices enable row level security;
drop policy if exists ci_fin on contractor_invoices;
create policy ci_fin on contractor_invoices for all to authenticated
  using (app_role() in ('contractor','qs') and site_id in (select my_sites()))
  with check (app_role() in ('contractor','qs') and site_id in (select my_sites()));
grant select, insert, update, delete on contractor_invoices to authenticated;

do $$ declare s uuid; begin
  select id into s from sites where name ilike 'ruth%' or name ilike 'roth%' order by name limit 1;
  if s is null then raise exception 'Ruthiruini site not found'; end if;

  insert into boq_items (site_id, kind, section, description, unit, qty, rate)
  select s, 'labour', v.sec, v.d, 'sum', 1, v.a from (
    values ('Floor 1 - Slab formwork', 'Formwork labour (11 Dec 2025)', 157800.00),
           ('Floor 1 - Slab steel fixing', 'Steel reinforcement labour (11 Dec 2025)', 118770.06),
           ('Floor 1 - Slab casting', 'Concrete casting labour (11 Dec 2025)', 102000.00),
           ('Floor 1 - Formwork removal (slab and columns)', 'Formwork striking labour (11 Dec 2025)', 18500.00)
    union all select 'Floor ' || f || ' - Walling and partitioning', w.d, w.a from generate_series(1,3) f,
           (values ('Masonry walling labour', 115237.20), ('Material hoisting', 40000.00)) w(d,a)
  ) v(sec,d,a)
  where not exists (select 1 from boq_items b where b.site_id = s and b.kind = 'labour' and b.section = v.sec and b.description = v.d);

  insert into contractor_invoices (site_id, inv_date, description, labour, material, brought_forward, note) values
   (s,'2025-11-01','Grading, blinding, excavation, footing, foundation walling, striking, 17 column extensions',48840.68,0,0,null),
   (s,'2025-11-05','Grading, blinding, formwork, RC wall steel',37788,0,0,null),
   (s,'2025-11-08','Steel fixing, casting; ballast and rock sand',57554,40500,0,null),
   (s,'2025-11-13','Striking, kickers, formwork, walling, handling; ballast and stones',28700,62350,0,null),
   (s,'2025-11-17','Casting ground beams and RC wall',40000,0,33050,'Carries 93,050 forward, but the 13 Nov total is 91,050.'),
   (s,'2025-11-19','Foundation walling, striking; foundation stones',12000,35750,13050,'Stones 35,750 also on 13 Nov: confirm two deliveries.'),
   (s,'2025-11-27','Backfilling',30200,0,0,null),
   (s,'2025-11-29','Column steel, hardcore, material handling, compactor',78138.07,0,0,null)
  on conflict do nothing;
end $$;
notify pgrst, 'reload schema';


-- ===================== 32_getech_invoices.sql =====================
-- Getech invoices GSL/001-015 (Dec 2025 - Feb 2026). Run after 31. Safe to run again.
do $$ declare s uuid; begin
  select id into s from sites where name ilike 'ruth%' or name ilike 'roth%' order by name limit 1;
  if s is null then raise exception 'Ruthiruini site not found'; end if;
  insert into contractor_invoices (site_id, inv_date, description, labour, material, brought_forward, note) values
(s,'2025-12-01','GSL/001 Column extension steel fixing, ballast transport',26166.99,13000,18138,null),
(s,'2025-12-03','GSL/002 Ground floor column formwork, murram blinding, compactor',55800,0,17304.99,null),
(s,'2025-12-06','GSL/003 RC wall formwork and steel, plus murram difference',22400.88,0,73104.99,'Repeats the 1-3 Dec work on GSL/002, so only the extra is counted as new. Murram is 7,500 here, 4,800 on GSL/002.'),
(s,'2025-12-08','GSL/004 Casting column extensions and RC wall, rocksand',45000,13000,10000,null),
(s,'2025-12-13','GSL/005 Walling, handling, striking, RC wall, mark-up, rocksand',56000,29900,-37000,'Lines add to 48,900 but invoice shows 49,900. Check the original.'),
(s,'2025-12-15','GSL/006 Casting perimeter wall columns and RC extension',9500,0,49900,null),
(s,'2025-12-20','GSL/007 First floor slab and beams',52000,0,14400,'Identical duplicate copy excluded.'),
(s,'2025-12-24','GSL/008 First floor slab, beams and staircase',52000,0,6400,'Same 52,000 as GSL/007: confirm it is a second instalment.'),
(s,'2026-01-08','GSL/009 First floor steel fixing, engineer inspection',120000,0,0,null),
(s,'2026-01-10','GSL/010 Formwork balance, ballast',26000,67300,23400,null),
(s,'2026-01-12','GSL/011 First floor slab casting, ballast and rocksand',102000,39000,46700,null),
(s,'2026-01-21','GSL/012 First floor column steel fixing',55202,0,0,null),
(s,'2026-02-06','GSL/013 Machine-cut stones, rocksand',0,122400,-39950,null),
(s,'2026-02-07','GSL/014 First floor striking, walling and hoisting (72%)',130280,0,0,null),
(s,'2026-02-25','GSL/015 Store walling, 9x9 stones',25500,68900,-7350,'1,300 stones at 53 also on GSL/013: confirm two deliveries.')
  on conflict (site_id, inv_date) do update set description=excluded.description, labour=excluded.labour,
    material=excluded.material, brought_forward=excluded.brought_forward, note=excluded.note;
end $$;

