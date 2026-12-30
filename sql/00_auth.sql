-- Run FIRST in Supabase SQL editor (skip parts that already exist)
create table if not exists sites (
  id uuid primary key default gen_random_uuid(),
  name text not null, location text, client_id uuid,
  status text default 'active', created_at timestamptz default now()
);
create table if not exists profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text, role text not null default 'client'
    check (role in ('general_head','contractor','project_manager','foreman','stock_controller','client','engineer','qs','accountant')),
  site_id uuid references sites(id),
  created_at timestamptz default now()
);
alter table profiles enable row level security;
create policy "read own profile" on profiles for select to authenticated using (id = auth.uid());

-- auto-create a profile on signup (role comes from user metadata, default client)
create or replace function handle_new_user() returns trigger as $$
begin
  insert into profiles (id, full_name, role)
  values (new.id, new.raw_user_meta_data->>'full_name',
          coalesce(new.raw_user_meta_data->>'role','client'));
  return new;
end $$ language plpgsql security definer;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function handle_new_user();
