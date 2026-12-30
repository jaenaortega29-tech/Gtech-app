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
