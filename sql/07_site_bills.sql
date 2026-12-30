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
