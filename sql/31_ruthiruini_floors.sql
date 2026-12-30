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
