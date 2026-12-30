alter table sites add column if not exists lat double precision, add column if not exists lng double precision, add column if not exists radius_m int default 150;

create table if not exists workers (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references sites(id) on delete cascade,
  full_name text not null, id_number text, phone text,
  role text not null default 'worker', daily_rate numeric(10,2) not null default 0,
  qr_code text unique not null default replace(gen_random_uuid()::text,'-',''),
  active boolean default true, created_at timestamptz default now()
);
create table if not exists attendance (
  id uuid primary key default gen_random_uuid(),
  worker_id uuid not null references workers(id) on delete cascade,
  site_id uuid not null references sites(id) on delete cascade,
  work_date date not null default current_date,
  time_in timestamptz, time_out timestamptz,
  in_lat double precision, in_lng double precision, out_lat double precision, out_lng double precision,
  marked_by uuid references profiles(id),
  unique (worker_id, work_date)
);
alter table workers enable row level security;
alter table attendance enable row level security;
create policy "staff rw" on workers for all to authenticated using (true) with check (true);
create policy "staff rw" on attendance for all to authenticated using (true) with check (true);
