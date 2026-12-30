-- STRUCTRA: foreman planned activities, contractor reminders, completion evidence and reassignment.
-- Run once in Supabase SQL Editor after sql/09_roles_sites.sql and sql/08_features.sql.
create table if not exists site_activities (
 id uuid primary key default gen_random_uuid(),
 site_id uuid not null references sites(id) on delete cascade,
 title text not null,
 description text,
 planned_date date not null,
 status text not null default 'upcoming' check (status in ('upcoming','in_progress','completed','reassigned','cancelled')),
 created_by uuid not null references profiles(id),
 assigned_to uuid references profiles(id),
 assigned_by uuid references profiles(id),
 assignment_note text,
 completed_by uuid references profiles(id),
 completed_at timestamptz,
 completion_note text,
 completion_photo_path text,
 source_report_id uuid references daily_reports(id) on delete set null,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create index if not exists site_activities_site_date_idx on site_activities(site_id,planned_date,status);
create index if not exists site_activities_assignee_idx on site_activities(assigned_to,status,planned_date);
alter table site_activities enable row level security;
drop policy if exists "activity site read" on site_activities;
drop policy if exists "activity foreman create" on site_activities;
drop policy if exists "activity contractor update" on site_activities;
drop policy if exists "activity foreman update assigned" on site_activities;
create policy "activity site read" on site_activities for select to authenticated
 using (site_id in (select my_sites()));
create policy "activity foreman create" on site_activities for insert to authenticated
 with check (app_role() in ('foreman','site_manager') and site_id in (select my_sites()) and created_by=auth.uid());
create policy "activity contractor update" on site_activities for update to authenticated
 using (app_role() in ('contractor','site_manager') and site_id in (select my_sites()))
 with check (app_role() in ('contractor','site_manager') and site_id in (select my_sites()));
create policy "activity foreman update assigned" on site_activities for update to authenticated
 using (app_role()='foreman' and site_id in (select my_sites()) and (created_by=auth.uid() or assigned_to=auth.uid()))
 with check (app_role()='foreman' and site_id in (select my_sites()) and (created_by=auth.uid() or assigned_to=auth.uid()));

create or replace function site_activity_notify() returns trigger language plpgsql security definer set search_path=public as $$
declare who uuid[];
begin
 if tg_op='INSERT' then
   who := site_users(new.site_id,array['contractor','site_manager']);
   perform notify_users(who,new.site_id,'activity','New planned activity: '||new.title,
     'Planned for '||new.planned_date::text||coalesce('. '||new.description,''),'activity:new:'||new.id);
 elsif new.assigned_to is distinct from old.assigned_to and new.assigned_to is not null then
   perform notify_users(array[new.assigned_to],new.site_id,'activity','Activity assigned to you: '||new.title,
     coalesce(new.assignment_note,'Please complete this activity.')||' Due: '||new.planned_date::text,'activity:assign:'||new.id||':'||now()::date);
 elsif new.status='completed' and old.status is distinct from new.status then
   perform notify_users(site_users(new.site_id,array['contractor','site_manager']),new.site_id,'activity','Activity completed: '||new.title,
     coalesce(new.completion_note,'The foreman marked this activity complete.'),'activity:done:'||new.id);
 end if;
 new.updated_at:=now(); return new;
end $$;
drop trigger if exists site_activity_notify_t on site_activities;
create trigger site_activity_notify_t before insert or update on site_activities for each row execute function site_activity_notify();
-- Completion photos use the existing public site-photos bucket and are stored under the site/activity folder.
