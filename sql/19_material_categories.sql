-- Run after 18. Safe to run more than once.
-- Gives the material catalogue proper categories and subcategories, and lets a pasted list create new items in the right category.
do $$ declare c record; begin
  for c in select conname from pg_constraint where conrelid = 'materials'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%category%' loop
    execute format('alter table materials drop constraint %I', c.conname);
  end loop;
end $$;
alter table materials add constraint materials_category_check check (category in
  ('cement','aggregate','steel','binding_wire','masonry','timber','roofing','plumbing_pipe','plumbing_fittings','electrical_pipe','electrical_fittings','finishes','doors_windows','other'));
alter table materials add column if not exists subcategory text;

-- Same function as before, but a new item now gets the category, subcategory and unit sent from the list instead of always 'other' / 'piece'.
create or replace function save_ledger_batch(p_site uuid, p_mode text, p_rows jsonb, p_batch uuid default gen_random_uuid(), p_note text default null)
returns jsonb language plpgsql as $$
declare r jsonb; mid uuid; sid uuid; n int := 0; made int := 0; tot numeric := 0; d date; q numeric; pr numeric; nm text; sn text; dp numeric; cat text;
begin
  if p_mode not in ('in','out') then raise exception 'Mode must be in or out'; end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then raise exception 'The list is empty'; end if;
  if exists (select 1 from ledger_batches where id = p_batch) then raise exception 'This list was already saved'; end if;
  for r in select * from jsonb_array_elements(p_rows) loop
    nm := nullif(trim(r->>'item'), ''); q := nullif(r->>'qty', '')::numeric; pr := nullif(r->>'price', '')::numeric;
    if nm is null or q is null or q <= 0 then raise exception 'Row % needs an item and a quantity', n + 1; end if;
    d := coalesce(nullif(r->>'date', '')::date, current_date);
    select id, default_price into mid, dp from materials where lower(name) = lower(nm) limit 1;
    if mid is null then
      cat := coalesce(nullif(r->>'category', ''), 'other');
      if cat not in ('cement','aggregate','steel','binding_wire','masonry','timber','roofing','plumbing_pipe','plumbing_fittings','electrical_pipe','electrical_fittings','finishes','doors_windows','other') then cat := 'other'; end if;
      insert into materials(name, category, subcategory, unit, default_price)
      values (nm, cat, nullif(r->>'subcategory', ''), coalesce(nullif(r->>'unit', ''), 'piece'), coalesce(pr, 0)) returning id, default_price into mid, dp;
      made := made + 1;
    end if;
    if p_mode = 'in' then
      sn := nullif(trim(r->>'supplier'), ''); sid := null;
      if sn is not null then
        select id into sid from suppliers where lower(name) = lower(sn) limit 1;
        if sid is null then insert into suppliers(name) values (sn) returning id into sid; end if;
      end if;
      insert into material_receipts(site_id, material_id, supplier_id, received_date, qty, unit_price, delivery_note_no, delivered_by, vehicle_no, notes, received_by, batch_id)
      values (p_site, mid, sid, d, q, pr, nullif(r->>'dn', ''), nullif(r->>'delivered_by', ''), nullif(r->>'vehicle', ''), nullif(r->>'note', ''), auth.uid(), p_batch);
      tot := tot + q * coalesce(pr, dp, 0);
    else
      insert into daily_material_usage(site_id, material_id, used_on, qty_used, work_item, boq_item_id, used_by, batch_id)
      values (p_site, mid, d, q, nullif(r->>'work', ''), nullif(r->>'boq_id', '')::uuid, nullif(r->>'used_by', ''), p_batch);
      tot := tot + q * coalesce(pr, dp, 0);
    end if;
    n := n + 1;
  end loop;
  insert into ledger_batches(id, site_id, mode, rows_count, total_value, note) values (p_batch, p_site, p_mode, n, tot, p_note);
  return jsonb_build_object('batch', p_batch, 'rows', n, 'new_items', made, 'total', tot);
end $$;
grant execute on function save_ledger_batch(uuid, text, jsonb, uuid, text) to authenticated;
