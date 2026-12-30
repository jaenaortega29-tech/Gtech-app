-- Run after 10. Adds:
--   1. Materials: who delivered, which work it was used for, big-list batches (100+ rows in one save), saved drafts, automatic tally views
--   2. BOQ measurements: dimension sheets (nos x length x width x height) that tally the quantity done on every BOQ line
--   3. Approvals centre: one queue for purchases, payments, variations and other requests
--   4. Messaging: unread counts that stay, replies, delete/edit, group chats, more tags
-- Safe to run more than once.

-- ============ 1. MATERIALS ============
alter table material_receipts
  add column if not exists delivered_by text,        -- driver / person / lorry that brought it
  add column if not exists vehicle_no text,
  add column if not exists batch_id uuid;
alter table daily_material_usage
  add column if not exists work_item text,           -- free text: "Column casting, Block B"
  add column if not exists boq_item_id uuid references boq_items(id) on delete set null,
  add column if not exists used_by text,
  add column if not exists batch_id uuid;
create index if not exists rcpt_batch_idx on material_receipts(batch_id);
create index if not exists use_batch_idx on daily_material_usage(batch_id);
create index if not exists use_boq_idx on daily_material_usage(boq_item_id);

-- every big-list save is recorded so it can be reviewed or undone as one piece
create table if not exists ledger_batches (
  id uuid primary key,
  site_id uuid not null references sites(id) on delete cascade,
  mode text not null check (mode in ('in','out')),
  rows_count int not null default 0,
  total_value numeric(16,2) default 0,
  note text,
  created_by uuid references profiles(id) default auth.uid(),
  created_at timestamptz default now()
);
-- unfinished lists, saved as you type so a 100-item list can be filled over several days or on another phone
create table if not exists ledger_drafts (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references sites(id) on delete cascade,
  user_id uuid not null default auth.uid() references profiles(id) on delete cascade,
  name text not null default 'My list',
  mode text not null default 'in',
  meta jsonb default '{}'::jsonb,
  rows jsonb not null default '[]'::jsonb,
  updated_at timestamptz default now(),
  unique (site_id, user_id, name)
);
alter table ledger_batches enable row level security;
alter table ledger_drafts enable row level security;
drop policy if exists "batch read" on ledger_batches; drop policy if exists "batch write" on ledger_batches;
create policy "batch read" on ledger_batches for select to authenticated
  using (app_role() in ('contractor','site_manager','qs','foreman') and site_id in (select my_sites()));
create policy "batch write" on ledger_batches for all to authenticated
  using (app_role() in ('contractor','site_manager','foreman') and site_id in (select my_sites()))
  with check (app_role() in ('contractor','site_manager','foreman') and site_id in (select my_sites()));
drop policy if exists "draft own" on ledger_drafts;
create policy "draft own" on ledger_drafts for all to authenticated
  using (user_id = auth.uid() and site_id in (select my_sites()))
  with check (user_id = auth.uid() and site_id in (select my_sites()));

-- Deliveries with who brought them (the older v_receipt_costs view is left alone)
create or replace view v_receipts_full as
select r.id, r.site_id, r.material_id, r.supplier_id, r.received_date, r.qty, r.unit_price, r.delivery_note_no, r.delivered_by, r.vehicle_no,
       r.batch_id, r.received_by, r.notes, r.created_at,
       m.name as material_name, m.category, m.unit, coalesce(s.name, 'Not stated') as supplier_name,
       case when r.trip_prices is not null then (select sum(p) from unnest(r.trip_prices) p) else r.qty * coalesce(r.unit_price, m.default_price) end as total_cost
from material_receipts r join materials m on m.id = r.material_id left join suppliers s on s.id = r.supplier_id;
alter view v_receipts_full set (security_invoker = true);

-- Usage with the work it was used for, valued at the average price paid on that site
create or replace view v_usage_full as
select u.id, u.site_id, u.material_id, u.used_on, u.qty_used, u.work_item, u.boq_item_id, u.used_by, u.batch_id, u.report_id,
       m.name as material_name, m.unit, m.category,
       coalesce(nullif(trim(u.work_item), ''), b.description, 'Work not stated') as work_label,
       u.qty_used * coalesce((select sum(x.total_cost) / nullif(sum(x.qty), 0) from v_receipts_full x where x.site_id = u.site_id and x.material_id = u.material_id), m.default_price) as value_used
from daily_material_usage u join materials m on m.id = u.material_id left join boq_items b on b.id = u.boq_item_id;
alter view v_usage_full set (security_invoker = true);

-- The tally: per material, how much came in, how much was used, what is left, and what it is worth
create or replace view v_material_tally as
select r.site_id, r.material_id, r.material_name, r.category, r.unit,
       r.received, r.received_value, r.deliveries, r.suppliers,
       coalesce(u.used, 0) as used, coalesce(u.used_value, 0) as used_value,
       r.received - coalesce(u.used, 0) as in_stock,
       (r.received - coalesce(u.used, 0)) * (r.received_value / nullif(r.received, 0)) as stock_value
from (select site_id, material_id, material_name, category, unit, sum(qty) as received, sum(total_cost) as received_value,
             count(*) as deliveries, count(distinct supplier_name) as suppliers
      from v_receipts_full group by 1,2,3,4,5) r
left join (select site_id, material_id, sum(qty_used) as used, sum(value_used) as used_value from v_usage_full group by 1,2) u
  on u.site_id = r.site_id and u.material_id = r.material_id;
alter view v_material_tally set (security_invoker = true);

-- One safe call that saves a whole list (100, 300, 1000 rows) or nothing. Runs with the caller's own permissions.
-- p_rows: [{date, item, qty, price, total, supplier, delivered_by, vehicle, dn, work, boq_id, used_by, note}]
create or replace function save_ledger_batch(p_site uuid, p_mode text, p_rows jsonb, p_batch uuid default gen_random_uuid(), p_note text default null)
returns jsonb language plpgsql as $$
declare r jsonb; mid uuid; sid uuid; n int := 0; made int := 0; tot numeric := 0; d date; q numeric; pr numeric; nm text; sn text; dp numeric;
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
      insert into materials(name, category, unit, default_price)
      values (nm, 'other', coalesce(nullif(r->>'unit', ''), 'piece'), coalesce(pr, 0)) returning id, default_price into mid, dp;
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

-- Undo a whole list
create or replace function undo_ledger_batch(p_batch uuid) returns int language plpgsql as $$
declare a int; b int;
begin
  delete from material_receipts where batch_id = p_batch; get diagnostics a = row_count;
  delete from daily_material_usage where batch_id = p_batch; get diagnostics b = row_count;
  delete from ledger_batches where id = p_batch;
  return a + b;
end $$;
grant execute on function undo_ledger_batch(uuid) to authenticated;

-- ============ 2. BOQ MEASUREMENTS ============
create table if not exists boq_measurements (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references sites(id) on delete cascade,
  boq_item_id uuid not null references boq_items(id) on delete cascade,
  measured_on date not null default current_date,
  location text,                                   -- where: "Column C1, Block A"
  nos numeric(14,3) not null default 1,            -- number of identical items (or the quantity itself when there are no dimensions)
  length numeric(14,3), width numeric(14,3), height numeric(14,3),
  sign smallint not null default 1 check (sign in (1, -1)),   -- -1 = deduction (openings, voids)
  qty numeric(16,3) generated always as (round(sign * nos * coalesce(length, 1) * coalesce(width, 1) * coalesce(height, 1), 3)) stored,
  note text,
  source text default 'manual',                    -- manual | text
  batch_id uuid,
  measured_by uuid references profiles(id) default auth.uid(),
  created_at timestamptz default now()
);
create index if not exists meas_item_idx on boq_measurements(boq_item_id);
create index if not exists meas_site_idx on boq_measurements(site_id, measured_on desc);
alter table boq_measurements enable row level security;
drop policy if exists "meas manage" on boq_measurements;
create policy "meas manage" on boq_measurements for all to authenticated
  using (app_role() in ('contractor','site_manager','qs') and site_id in (select my_sites()))
  with check (app_role() in ('contractor','site_manager','qs') and site_id in (select my_sites()));

-- For every BOQ line: planned quantity, quantity measured so far, % done, value of work done, money paid
create or replace view v_boq_progress as
select b.id, b.site_id, b.kind, b.section, b.item_no, b.description, b.unit, b.qty, b.rate, b.amount as budget,
       coalesce(m.done, 0) as done_qty, coalesce(m.n, 0) as lines, m.last_on,
       case when b.qty > 0 then round(coalesce(m.done, 0) / b.qty * 100, 1) else null end as pct_done,
       coalesce(m.done, 0) * coalesce(b.rate, 0) as value_done,
       coalesce(p.paid, 0) as paid, b.created_at
from boq_items b
left join (select boq_item_id, sum(qty) as done, count(*) as n, max(measured_on) as last_on from boq_measurements group by 1) m on m.boq_item_id = b.id
left join (select boq_item_id, sum(amount) as paid from boq_payments where boq_item_id is not null group by 1) p on p.boq_item_id = b.id;
alter view v_boq_progress set (security_invoker = true);

-- ============ 3. APPROVALS CENTRE ============
create table if not exists approval_requests (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references sites(id) on delete cascade,
  kind text not null default 'other' check (kind in ('purchase','payment','variation','material','labour','other')),
  title text not null,
  details text,
  amount numeric(14,2) not null default 0 check (amount >= 0),
  needed_by date,
  priority text not null default 'normal' check (priority in ('low','normal','urgent')),
  status text not null default 'pending' check (status in ('pending','approved','rejected','more_info','cancelled')),
  boq_item_id uuid references boq_items(id) on delete set null,
  attachment_path text,
  requested_by uuid references profiles(id) default auth.uid(),
  decided_by uuid references profiles(id), decided_at timestamptz, decision_note text,
  created_at timestamptz default now()
);
create index if not exists appr_site_idx on approval_requests(site_id, status, created_at desc);
alter table approval_requests enable row level security;
drop policy if exists "appr approvers" on approval_requests; drop policy if exists "appr own read" on approval_requests;
drop policy if exists "appr own add" on approval_requests; drop policy if exists "appr own edit" on approval_requests;
create policy "appr approvers" on approval_requests for all to authenticated
  using (app_role() in ('contractor','site_manager') and site_id in (select my_sites()))
  with check (app_role() in ('contractor','site_manager') and site_id in (select my_sites()));
create policy "appr own read" on approval_requests for select to authenticated
  using (app_role() in ('qs','foreman') and site_id in (select my_sites()) and requested_by = auth.uid());
create policy "appr own add" on approval_requests for insert to authenticated
  with check (app_role() in ('qs','foreman') and site_id in (select my_sites()) and requested_by = auth.uid());
create policy "appr own edit" on approval_requests for update to authenticated
  using (app_role() in ('qs','foreman') and requested_by = auth.uid() and status in ('pending','more_info'))
  with check (app_role() in ('qs','foreman') and requested_by = auth.uid());

create or replace function approval_guard() returns trigger language plpgsql security definer set search_path=public as $$
declare r text := app_role();
begin
  if tg_op = 'INSERT' then
    new.requested_by := auth.uid(); new.created_at := now();
    if r in ('qs','foreman') then new.status := 'pending'; new.decided_by := null; new.decided_at := null; new.decision_note := null; end if;
  elsif new.status is distinct from old.status then
    if r in ('qs','foreman') then
      -- requesters can only withdraw, or answer a "more info" question by putting it back to pending
      if not (new.status = 'cancelled' or (old.status = 'more_info' and new.status = 'pending')) then raise exception 'Only the contractor or site manager can decide a request'; end if;
    else
      if old.requested_by = auth.uid() and r <> 'contractor' and new.status in ('approved','rejected') then raise exception 'You cannot approve your own request'; end if;
      new.decided_by := auth.uid(); new.decided_at := now();
    end if;
  elsif r in ('qs','foreman') then
    new.status := old.status; new.decided_by := old.decided_by; new.decided_at := old.decided_at; new.decision_note := old.decision_note; new.requested_by := old.requested_by;
  end if;
  return new;
end $$;
drop trigger if exists approval_guard_t on approval_requests;
create trigger approval_guard_t before insert or update on approval_requests for each row execute function approval_guard();

create or replace function approval_notify() returns trigger language plpgsql security definer set search_path=public as $$
begin
  if tg_op = 'INSERT' then
    perform notify_users(site_users(new.site_id, array['contractor','site_manager']), new.site_id, 'approval',
      case when new.priority = 'urgent' then 'URGENT approval: ' else 'Approval needed: ' end || new.title,
      case when new.amount > 0 then 'KES ' || new.amount else coalesce(new.details, '') end, 'appr:' || new.id);
  elsif new.status is distinct from old.status and new.status <> 'cancelled' then
    perform notify_users(array[new.requested_by], new.site_id, 'approval', 'Your request was ' || replace(new.status, '_', ' '),
      new.title || coalesce(' - ' || new.decision_note, ''), 'apprd:' || new.id || ':' || new.status);
  end if;
  return new;
end $$;
drop trigger if exists approval_notify_t on approval_requests;
create trigger approval_notify_t after insert or update on approval_requests for each row execute function approval_notify();

-- Decide many at once (runs with the caller's own permissions, so the guard above still applies)
create or replace function decide_approvals(p_ids uuid[], p_status text, p_note text default null) returns int language plpgsql as $$
declare n int;
begin
  if p_status not in ('approved','rejected','more_info') then raise exception 'Unknown decision'; end if;
  update approval_requests set status = p_status, decision_note = p_note where id = any(p_ids) and status in ('pending','more_info');
  get diagnostics n = row_count; return n;
end $$;
grant execute on function decide_approvals(uuid[], text, text) to authenticated;

do $$ declare t text; begin
  foreach t in array array['approval_requests','boq_measurements','ledger_batches'] loop
    if to_regclass('public.' || t) is not null and to_regproc('public.audit_trg') is not null then
      execute format('drop trigger if exists audit_t on %I', t);
      execute format('create trigger audit_t after insert or update or delete on %I for each row execute function audit_trg()', t);
    end if;
  end loop;
end $$;

-- ============ 4. MESSAGING ============
do $$ declare c text; begin
  for c in select conname from pg_constraint where conrelid = 'public.conversations'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%type%' loop
    execute format('alter table conversations drop constraint %I', c);
  end loop;
  for c in select conname from pg_constraint where conrelid = 'public.messages'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%tag%' loop
    execute format('alter table messages drop constraint %I', c);
  end loop;
end $$;
alter table conversations add constraint conversations_type_check check (type in ('general','direct','group'));
alter table messages add constraint messages_tag_check check (tag is null or tag in ('report','summary','payment','progress','approval','delivery','issue','urgent'));
alter table messages
  add column if not exists reply_to uuid references messages(id) on delete set null,
  add column if not exists deleted_at timestamptz,
  add column if not exists edited_at timestamptz;

create table if not exists conversation_reads (
  conversation_id uuid references conversations(id) on delete cascade,
  user_id uuid references profiles(id) on delete cascade default auth.uid(),
  last_read_at timestamptz not null default now(),
  primary key (conversation_id, user_id)
);
alter table conversation_reads enable row level security;
drop policy if exists "reads own" on conversation_reads;
create policy "reads own" on conversation_reads for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

-- people may edit or delete (hide) their own messages
drop policy if exists "edit own msgs" on messages;
create policy "edit own msgs" on messages for update to authenticated
  using (sender_id = auth.uid() and conversation_id in (select my_convs())) with check (sender_id = auth.uid());
-- see who else has read (members can read each other's read marks, for tick marks)
drop policy if exists "reads members" on conversation_reads;
create policy "reads members" on conversation_reads for select to authenticated using (conversation_id in (select my_convs()));

create or replace function mark_read(p_conv uuid) returns void language sql as $$
  insert into conversation_reads(conversation_id, user_id, last_read_at) values (p_conv, auth.uid(), now())
  on conflict (conversation_id, user_id) do update set last_read_at = now()
$$;
grant execute on function mark_read(uuid) to authenticated;

-- Group chat: management roles can start one and add anyone they share a site with
create or replace function start_group(p_title text, p_members uuid[], p_site uuid default null) returns uuid
language plpgsql security definer set search_path=public as $$
declare me uuid := auth.uid(); cid uuid; u uuid;
begin
  if app_role() not in ('contractor','site_manager','qs') then raise exception 'Only the contractor, site manager or QS can start a group'; end if;
  if nullif(trim(p_title), '') is null then raise exception 'Give the group a name'; end if;
  if p_members is null or array_length(p_members, 1) is null then raise exception 'Pick at least one person'; end if;
  insert into conversations(type, site_id, title, created_by) values ('group', p_site, trim(p_title), me) returning id into cid;
  insert into conversation_members values (cid, me) on conflict do nothing;
  foreach u in array p_members loop
    if u <> me and exists (select 1 from profiles where id = u) then insert into conversation_members values (cid, u) on conflict do nothing; end if;
  end loop;
  insert into conversation_reads(conversation_id, user_id) values (cid, me) on conflict do nothing;
  return cid;
end $$;
grant execute on function start_group(text, uuid[], uuid) to authenticated;

-- One call for the chat list: last message and unread count for every chat I am in
create or replace function chat_overview()
returns table(conversation_id uuid, last_body text, last_at timestamptz, last_sender uuid, unread bigint) language plpgsql as $$
begin
  -- first time ever: start from "everything read" so old history does not show as unread
  if not exists (select 1 from conversation_reads where user_id = auth.uid()) then
    insert into conversation_reads(conversation_id, user_id, last_read_at)
      select id, auth.uid(), now() from conversations where id in (select my_convs()) on conflict do nothing;
  end if;
  return query
  select c.id, coalesce(lm.body, case when lm.attachment_name is not null then '📎 ' || lm.attachment_name end), lm.created_at, lm.sender_id,
         (select count(*) from messages m where m.conversation_id = c.id and m.sender_id <> auth.uid() and m.deleted_at is null
            and m.created_at > coalesce((select r.last_read_at from conversation_reads r where r.conversation_id = c.id and r.user_id = auth.uid()), 'epoch'::timestamptz))
  from conversations c
  left join lateral (select m.body, m.attachment_name, m.created_at, m.sender_id from messages m where m.conversation_id = c.id and m.deleted_at is null order by m.created_at desc limit 1) lm on true
  where c.id in (select my_convs());
end $$;
grant execute on function chat_overview() to authenticated;

do $$ begin
  begin alter publication supabase_realtime add table conversation_reads; exception when others then null; end;
end $$;
