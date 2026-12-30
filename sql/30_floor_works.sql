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
