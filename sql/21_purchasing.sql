-- Run after 20. Safe to run more than once.
-- Purchasing: requisition -> client approval -> quotation requests (WhatsApp) -> quote comparison -> purchase order -> verified delivery -> supplier rating.

-- Supplier contact and account details (the suppliers table is shared by all sites)
alter table suppliers add column if not exists whatsapp text, add column if not exists contact_person text,
  add column if not exists payment_methods text, add column if not exists payment_terms text, add column if not exists active boolean default true;

create sequence if not exists pr_seq; create sequence if not exists po_seq;

create table if not exists purchase_requisitions (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references sites(id) on delete cascade,
  req_no text not null default ('PR-' || lpad(nextval('pr_seq')::text, 4, '0')),
  work_title text not null,                 -- e.g. Formwork for first floor slab
  needed_by date, deliver_to text, notes text,
  status text not null default 'draft' check (status in ('draft','pending_client','approved','rejected','rfq_sent','po_issued','closed')),
  decided_by uuid references profiles(id), decided_at timestamptz, decision_note text,
  recommended_quote uuid,                   -- set by the site manager
  recommendation_note text,
  created_by uuid references profiles(id) default auth.uid(), created_at timestamptz default now());

create table if not exists requisition_items (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references sites(id) on delete cascade,
  requisition_id uuid not null references purchase_requisitions(id) on delete cascade,
  description text not null, unit text, qty numeric(14,2) not null default 1, spec text,
  created_at timestamptz default now());

-- One quote per supplier per requisition. The supplier replies on WhatsApp; the site manager or contractor types the reply in.
create table if not exists supplier_quotes (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references sites(id) on delete cascade,
  requisition_id uuid not null references purchase_requisitions(id) on delete cascade,
  supplier_id uuid not null references suppliers(id),
  rfq_sent_at timestamptz, reply_by date,
  status text not null default 'requested' check (status in ('requested','quoted','declined','chosen')),
  delivery_days int, payment_methods text, valid_until date,
  account_balance numeric(14,2),            -- what is on our account with them (we owe them)
  balance_due_date date, note text,
  entered_by uuid references profiles(id), created_at timestamptz default now(),
  unique (requisition_id, supplier_id));

create table if not exists supplier_quote_lines (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references sites(id) on delete cascade,
  quote_id uuid not null references supplier_quotes(id) on delete cascade,
  item_id uuid not null references requisition_items(id) on delete cascade,
  unit_price numeric(14,2), available boolean default true, note text,
  unique (quote_id, item_id));

create table if not exists purchase_orders (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references sites(id) on delete cascade,
  po_no text not null default ('PO-' || lpad(nextval('po_seq')::text, 4, '0')),
  requisition_id uuid references purchase_requisitions(id) on delete set null,
  quote_id uuid references supplier_quotes(id) on delete set null,
  supplier_id uuid not null references suppliers(id),
  status text not null default 'issued' check (status in ('issued','part_delivered','delivered','cancelled')),
  payment_terms text, deliver_by date, total numeric(14,2) default 0,
  received_at timestamptz, received_by uuid references profiles(id), receive_note text,
  issued_by uuid references profiles(id) default auth.uid(), created_at timestamptz default now());

-- The delivery code lives in its own table so the foreman cannot read it. Only the contractor / site manager see it and send it to the supplier.
create table if not exists po_codes (
  po_id uuid primary key references purchase_orders(id) on delete cascade,
  site_id uuid not null references sites(id) on delete cascade,
  code text not null default upper(substr(md5(random()::text || clock_timestamp()::text), 1, 6)));
create or replace function po_make_code() returns trigger language plpgsql security definer set search_path=public as $$
begin insert into po_codes (po_id, site_id) values (new.id, new.site_id) on conflict do nothing; return new; end $$;
drop trigger if exists trg_po_code on purchase_orders;
create trigger trg_po_code after insert on purchase_orders for each row execute function po_make_code();
insert into po_codes (po_id, site_id) select id, site_id from purchase_orders on conflict do nothing;

create table if not exists purchase_order_items (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references sites(id) on delete cascade,
  po_id uuid not null references purchase_orders(id) on delete cascade,
  description text not null, unit text, qty numeric(14,2) not null, unit_price numeric(14,2) not null default 0,
  qty_received numeric(14,2) not null default 0);

create table if not exists supplier_ratings (
  id uuid primary key default gen_random_uuid(),
  site_id uuid references sites(id) on delete cascade,
  supplier_id uuid not null references suppliers(id) on delete cascade,
  po_id uuid references purchase_orders(id) on delete set null,
  price int check (price between 1 and 5), delivery int check (delivery between 1 and 5),
  quality int check (quality between 1 and 5), accuracy int check (accuracy between 1 and 5),
  note text, rated_by uuid references profiles(id) default auth.uid(), created_at timestamptz default now(),
  unique (po_id, rated_by));

do $$ declare t text; begin
  foreach t in array array['purchase_requisitions','requisition_items','supplier_quotes','supplier_quote_lines','purchase_orders','purchase_order_items','supplier_ratings','po_codes'] loop
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists "pur manage" on %I', t);
    execute format('drop policy if exists "pur read" on %I', t);
  end loop;
end $$;

-- Contractor and site manager run purchasing
do $$ declare t text; begin
  foreach t in array array['purchase_requisitions','requisition_items','supplier_quotes','supplier_quote_lines','purchase_orders','purchase_order_items','po_codes'] loop
    execute format($f$create policy "pur manage" on %I for all to authenticated
      using (app_role() in ('contractor','site_manager') and site_id in (select my_sites()))
      with check (app_role() in ('contractor','site_manager') and site_id in (select my_sites()))$f$, t);
  end loop;
end $$;

-- Foreman and QS can read requisitions and orders (to prepare and to receive). The foreman does not see quotes or prices of other suppliers.
do $$ declare t text; begin
  foreach t in array array['purchase_requisitions','requisition_items','purchase_orders','purchase_order_items'] loop
    execute format($f$create policy "pur read" on %I for select to authenticated
      using (app_role() in ('foreman','qs') and site_id in (select my_sites()))$f$, t);
  end loop;
end $$;
drop policy if exists "pur qs quotes" on supplier_quotes; drop policy if exists "pur qs lines" on supplier_quote_lines;
create policy "pur qs quotes" on supplier_quotes for select to authenticated using (app_role() = 'qs' and site_id in (select my_sites()));
create policy "pur qs lines" on supplier_quote_lines for select to authenticated using (app_role() = 'qs' and site_id in (select my_sites()));

-- The client sees requisitions (what is to be bought) once they are sent for approval, but not supplier prices.
drop policy if exists "pur client req" on purchase_requisitions; drop policy if exists "pur client items" on requisition_items;
create policy "pur client req" on purchase_requisitions for select to authenticated using (app_role() = 'client' and status <> 'draft' and site_id in (select my_client_sites()));
create policy "pur client items" on requisition_items for select to authenticated using (app_role() = 'client' and site_id in (select my_client_sites())
  and exists (select 1 from purchase_requisitions r where r.id = requisition_id and r.status <> 'draft'));

-- Ratings: staff on the site can rate and read
drop policy if exists "rate staff" on supplier_ratings;
create policy "rate staff" on supplier_ratings for all to authenticated
  using (app_role() in ('contractor','site_manager','foreman','qs') and (site_id is null or site_id in (select my_sites())))
  with check (app_role() in ('contractor','site_manager','foreman') and (site_id is null or site_id in (select my_sites())) and rated_by = auth.uid());

-- Client decision on a requisition (client only gets this one action, not general update rights).
-- If the site has no client, the contractor can approve it.
create or replace function decide_requisition(p_id uuid, p_status text, p_note text) returns void
language plpgsql security definer set search_path=public as $$
declare r purchase_requisitions; s sites;
begin
  if p_status not in ('approved','rejected') then raise exception 'Bad decision'; end if;
  select * into r from purchase_requisitions where id = p_id; if not found then raise exception 'Requisition not found'; end if;
  if r.status <> 'pending_client' then raise exception 'This requisition is not waiting for approval'; end if;
  select * into s from sites where id = r.site_id;
  if not ((app_role() = 'client' and s.client_id = auth.uid()) or (app_role() = 'contractor' and s.client_id is null)) then raise exception 'Only the client of this project can decide this'; end if;
  if p_status = 'rejected' and coalesce(trim(p_note), '') = '' then raise exception 'Give a reason when you reject'; end if;
  update purchase_requisitions set status = p_status, decided_by = auth.uid(), decided_at = now(), decision_note = nullif(trim(p_note), '') where id = p_id;
end $$;
grant execute on function decide_requisition(uuid, text, text) to authenticated;

-- Verified delivery: the foreman (or manager) must enter the order's delivery code, which only the supplier was sent.
-- p_lines = [{"id": "<po item id>", "qty": 10}, ...]  quantity received in this delivery
create or replace function receive_po(p_po uuid, p_code text, p_lines jsonb, p_note text) returns text
language plpgsql security definer set search_path=public as $$
declare o purchase_orders; l jsonb; full_ boolean; any_ boolean;
begin
  if app_role() not in ('contractor','site_manager','foreman') then raise exception 'Not allowed'; end if;
  select * into o from purchase_orders where id = p_po; if not found then raise exception 'Order not found'; end if;
  if o.site_id not in (select my_sites()) then raise exception 'Not your site'; end if;
  if o.status in ('cancelled','delivered') then raise exception 'This order is already %', o.status; end if;
  if upper(trim(coalesce(p_code, ''))) <> (select code from po_codes where po_id = p_po) then raise exception 'Wrong delivery code. Ask the driver for the code on the order.'; end if;
  for l in select * from jsonb_array_elements(p_lines) loop
    update purchase_order_items set qty_received = least(qty, qty_received + greatest(0, coalesce((l->>'qty')::numeric, 0)))
      where id = (l->>'id')::uuid and po_id = p_po;
  end loop;
  select bool_and(qty_received >= qty), bool_or(qty_received > 0) into full_, any_ from purchase_order_items where po_id = p_po;
  update purchase_orders set status = case when full_ then 'delivered' when any_ then 'part_delivered' else status end,
    received_at = now(), received_by = auth.uid(), receive_note = nullif(trim(coalesce(p_note, '')), '') where id = p_po;
  if full_ then update purchase_requisitions set status = 'closed'
    where id = o.requisition_id and not exists (select 1 from purchase_orders x where x.requisition_id = o.requisition_id and x.status in ('issued','part_delivered') and x.id <> p_po); end if;
  return case when full_ then 'delivered' else 'part_delivered' end;
end $$;
grant execute on function receive_po(uuid, text, jsonb, text) to authenticated;

-- Supplier scorecard
create or replace view v_supplier_scores with (security_invoker = true) as
select supplier_id, count(*) as ratings, round(avg(price), 1) as price, round(avg(delivery), 1) as delivery,
  round(avg(quality), 1) as quality, round(avg(accuracy), 1) as accuracy,
  round(avg((coalesce(price,0) + coalesce(delivery,0) + coalesce(quality,0) + coalesce(accuracy,0)) / 4.0), 1) as overall
from supplier_ratings group by supplier_id;
grant select on v_supplier_scores to authenticated;
