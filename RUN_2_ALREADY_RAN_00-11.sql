-- RUN 2: for a Supabase project where 00 to 11 are already done (accounts, test building, test logins).
-- Safe to run again if you are unsure.
-- Paste this WHOLE file into Supabase > SQL Editor > New query, then click Run. Once.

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
