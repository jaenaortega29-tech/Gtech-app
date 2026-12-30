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
