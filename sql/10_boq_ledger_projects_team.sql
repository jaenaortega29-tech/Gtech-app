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
