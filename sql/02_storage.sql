insert into storage.buckets (id, name, public) values ('site-photos','site-photos',true) on conflict do nothing;
create policy "auth upload photos" on storage.objects for insert to authenticated with check (bucket_id='site-photos');
create policy "read photos" on storage.objects for select using (bucket_id='site-photos');
