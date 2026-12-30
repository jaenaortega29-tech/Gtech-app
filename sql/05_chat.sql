-- Run after 04. Messaging: site general chat + private chats, with image/PDF attachments.
create table if not exists conversations (
  id uuid primary key default gen_random_uuid(),
  type text not null check (type in ('general','direct')),
  site_id uuid references sites(id) on delete cascade,
  title text, created_by uuid references profiles(id), created_at timestamptz default now()
);
create table if not exists conversation_members (
  conversation_id uuid references conversations(id) on delete cascade,
  user_id uuid references profiles(id) on delete cascade,
  primary key (conversation_id, user_id)
);
create table if not exists messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references conversations(id) on delete cascade,
  sender_id uuid not null references profiles(id),
  body text, tag text check (tag in ('report','summary','payment','progress')),
  attachment_path text, attachment_name text, attachment_type text,
  created_at timestamptz default now(),
  check (body is not null or attachment_path is not null)
);
create index if not exists msg_conv_idx on messages(conversation_id, created_at);

-- which conversations the current user may see
create or replace function my_convs() returns setof uuid language sql stable security definer set search_path=public as $$
  select id from conversations
  where (type='general' and (app_role() <> 'client' or site_id in (select id from sites where client_id = auth.uid())))
     or id in (select conversation_id from conversation_members where user_id = auth.uid())
$$;

alter table conversations enable row level security;
alter table conversation_members enable row level security;
alter table messages enable row level security;
create policy "see my convs" on conversations for select to authenticated using (id in (select my_convs()));
create policy "see members" on conversation_members for select to authenticated using (conversation_id in (select my_convs()));
create policy "read msgs" on messages for select to authenticated using (conversation_id in (select my_convs()));
create policy "send msgs" on messages for insert to authenticated with check (sender_id = auth.uid() and conversation_id in (select my_convs()));
-- names and roles only, so people can see who they are chatting with
create policy "read directory" on profiles for select to authenticated using (true);

-- start (or reuse) a private chat; clients can only reach management roles
create or replace function start_dm(other uuid, p_site uuid default null) returns uuid
language plpgsql security definer set search_path=public as $$
declare me uuid := auth.uid(); cid uuid; mr text; orr text;
        mgmt text[] := array['contractor','general_head','project_manager','accountant','qs'];
begin
  select role into mr from profiles where id = me; select role into orr from profiles where id = other;
  if other is null or other = me or orr is null then raise exception 'Invalid person'; end if;
  if (mr = 'client' and not orr = any(mgmt)) or (orr = 'client' and not mr = any(mgmt)) then
    raise exception 'Clients can only message the contractor, project manager, QS or accountant'; end if;
  select c.id into cid from conversations c where c.type='direct'
    and (select count(*) from conversation_members m where m.conversation_id=c.id) = 2
    and exists (select 1 from conversation_members m where m.conversation_id=c.id and m.user_id=me)
    and exists (select 1 from conversation_members m where m.conversation_id=c.id and m.user_id=other) limit 1;
  if cid is null then
    insert into conversations(type, site_id, created_by) values ('direct', p_site, me) returning id into cid;
    insert into conversation_members values (cid, me), (cid, other);
  end if;
  return cid;
end $$;

-- every site gets a general channel
insert into conversations(type, site_id, title)
  select 'general', s.id, s.name || ' - General' from sites s
  where not exists (select 1 from conversations c where c.type='general' and c.site_id = s.id);
create or replace function site_general_chat() returns trigger language plpgsql security definer set search_path=public as $$
begin insert into conversations(type, site_id, title) values ('general', new.id, new.name || ' - General'); return new; end $$;
drop trigger if exists trg_site_chat on sites;
create trigger trg_site_chat after insert on sites for each row execute function site_general_chat();

-- realtime
alter publication supabase_realtime add table messages;

-- private file storage (images + PDFs, 10 MB), only visible to people in that conversation
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('chat-files','chat-files',false,10485760,array['image/jpeg','image/png','image/webp','image/gif','application/pdf'])
on conflict (id) do nothing;
create policy "chat upload" on storage.objects for insert to authenticated
  with check (bucket_id='chat-files' and (storage.foldername(name))[1]::uuid in (select my_convs()));
create policy "chat read" on storage.objects for select to authenticated
  using (bucket_id='chat-files' and (storage.foldername(name))[1]::uuid in (select my_convs()));
