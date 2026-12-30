-- Run AFTER 00-03. Clients see only their own site's data; staff keep full access.
-- Assign a client to a site:  update sites set client_id = '<client user id from Auth > Users>' where id = '<site id>';
create or replace function app_role() returns text language sql stable security definer set search_path=public as $$ select role from profiles where id = auth.uid() $$;
create or replace function my_client_sites() returns setof uuid language sql stable security definer set search_path=public as $$ select id from sites where client_id = auth.uid() $$;

do $$ declare t text; begin
 foreach t in array array['daily_reports','daily_material_usage','daily_labour','material_receipts','workers','attendance','daily_report_photos'] loop
  execute format('drop policy if exists "staff rw" on %I', t);
  execute format('create policy "staff rw" on %I for all to authenticated using (app_role() <> ''client'') with check (app_role() <> ''client'')', t);
 end loop;
end $$;

create policy "client read" on daily_reports for select to authenticated using (site_id in (select my_client_sites()));
create policy "client read" on daily_material_usage for select to authenticated using (site_id in (select my_client_sites()));
create policy "client read" on daily_labour for select to authenticated using (site_id in (select my_client_sites()));
create policy "client read" on material_receipts for select to authenticated using (site_id in (select my_client_sites()));
create policy "client read" on daily_report_photos for select to authenticated using (report_id in (select id from daily_reports));

alter table sites enable row level security;
drop policy if exists "sites staff" on sites; drop policy if exists "sites client" on sites;
create policy "sites staff" on sites for all to authenticated using (app_role() <> 'client') with check (app_role() <> 'client');
create policy "sites client" on sites for select to authenticated using (client_id = auth.uid());

alter view v_receipt_costs set (security_invoker = true);
alter view v_site_stock set (security_invoker = true);
