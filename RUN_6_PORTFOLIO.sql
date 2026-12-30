-- RUN_6_PORTFOLIO.sql: portfolio, photos, quote requests. Safe to run again: adds only missing projects.
-- Public portfolio managed from the app, photos, and quote requests. Run once.
create table if not exists portfolio_projects (
 id uuid primary key default gen_random_uuid(),
 name text not null, type text, detail text, note text,
 floors int not null default 1, done_floors int not null default 0, pct int,
 status text not null default 'done' check (status in ('done','ongoing','reno')),
 published boolean not null default true, sort int not null default 0,
 created_at timestamptz not null default now());
create table if not exists portfolio_photos (
 id uuid primary key default gen_random_uuid(),
 project_id uuid not null references portfolio_projects(id) on delete cascade,
 storage_path text not null, caption text, sort int not null default 0);
create table if not exists quote_requests (
 id uuid primary key default gen_random_uuid(),
 name text not null check (length(name) <= 100), phone text check (length(phone) <= 30),
 message text check (length(message) <= 1000),
 status text not null default 'new' check (status in ('new','contacted','won','lost')),
 created_at timestamptz not null default now());
alter table portfolio_projects enable row level security;
alter table portfolio_photos enable row level security;
alter table quote_requests enable row level security;
drop policy if exists "pp read" on portfolio_projects; drop policy if exists "pp write" on portfolio_projects;
drop policy if exists "pf read" on portfolio_photos; drop policy if exists "pf write" on portfolio_photos;
drop policy if exists "q insert" on quote_requests; drop policy if exists "q admin" on quote_requests;
create policy "pp read" on portfolio_projects for select to anon, authenticated using (published or app_role()='contractor');
create policy "pp write" on portfolio_projects for all to authenticated using (app_role()='contractor') with check (app_role()='contractor');
create policy "pf read" on portfolio_photos for select to anon, authenticated using (true);
create policy "pf write" on portfolio_photos for all to authenticated using (app_role()='contractor') with check (app_role()='contractor');
create policy "q insert" on quote_requests for insert to anon, authenticated with check (status='new');
create policy "q admin" on quote_requests for all to authenticated using (app_role()='contractor') with check (app_role()='contractor');
insert into storage.buckets (id, name, public) values ('portfolio','portfolio',true) on conflict do nothing;
drop policy if exists "portfolio read" on storage.objects; drop policy if exists "portfolio write" on storage.objects; drop policy if exists "portfolio delete" on storage.objects;
create policy "portfolio read" on storage.objects for select using (bucket_id='portfolio');
create policy "portfolio write" on storage.objects for insert to authenticated with check (bucket_id='portfolio' and app_role()='contractor');
create policy "portfolio delete" on storage.objects for delete to authenticated using (bucket_id='portfolio' and app_role()='contractor');
insert into portfolio_projects (name,type,detail,note,floors,done_floors,pct,status,sort)
select * from (values
 ('Ruthiruini','6-floor residential flats','4 two-bedroom units on each floor','Now on the 4th floor.',6,4,null::int,'ongoing',1),
 ('Kirigiti Stadium','6-floor mixed flats','One-bedroom and two-bedroom units, near Kirigiti Stadium','Now on the 3rd floor.',6,3,null,'ongoing',2),
 ('Riabai','5-floor residential flats','Two-bedroom units','All floors complete. Windows, painting and tiling in progress.',5,5,85,'ongoing',3),
 ('Spring Valley','8-floor building renovation','Renovation of an existing 8-floor building','Renovation works.',8,8,null,'ongoing',4),
 ('Dumberi','6-floor residential flats','Two-bedroom units','Completed in 2026.',6,6,null,'done',5),
 ('Dumberi','Private residential house','Three-bedroom house','Private residence.',1,1,null,'done',6),
 ('Kirigiti Town','4-floor flats with shops','Shops, one-bedroom and two-bedroom units','Mixed commercial and residential.',4,4,null,'done',7),
 ('Gatundu','Private residential bungalow','Single-storey family home','Private residence.',1,1,null,'done',8),
 ('Rongai','School classrooms','Classroom block','Institutional project.',1,1,null,'done',9),
 ('Gatundu','County market','Construction of a county market','Public market construction.',1,1,null,'done',10),
 ('Kiambu Town','6-floor residential flats','Residential flats','One of several projects in Kiambu town.',6,6,null,'done',11),
 ('Mombasa','Residential flats','Residential apartment building','Residential flats in Mombasa.',0,0,null,'done',12),
 ('Naivasha','Private residential house','Family home','Private residence.',1,1,null,'done',13)
) v(name,type,detail,note,floors,done_floors,pct,status,sort)
where not exists (select 1 from portfolio_projects p where p.name=v.name and p.type=v.type);
