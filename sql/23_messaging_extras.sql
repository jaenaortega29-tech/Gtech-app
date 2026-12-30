-- 23_messaging_extras.sql  (run after 22). Safe to run more than once.
-- Adds emoji reactions and pinned messages to the chat. The chat still works without this file; reactions and pins just stay hidden.
create table if not exists message_reactions (
  message_id uuid references messages(id) on delete cascade,
  user_id uuid references profiles(id) on delete cascade default auth.uid(),
  emoji text not null check (char_length(emoji) <= 8),
  created_at timestamptz default now(),
  primary key (message_id, user_id, emoji)
);
alter table message_reactions enable row level security;
drop policy if exists "react read" on message_reactions;
create policy "react read" on message_reactions for select to authenticated
  using (message_id in (select id from messages where conversation_id in (select my_convs())));
drop policy if exists "react add" on message_reactions;
create policy "react add" on message_reactions for insert to authenticated
  with check (user_id = auth.uid() and message_id in (select id from messages where conversation_id in (select my_convs())));
drop policy if exists "react remove" on message_reactions;
create policy "react remove" on message_reactions for delete to authenticated using (user_id = auth.uid());

alter table messages add column if not exists pinned_at timestamptz;
-- any member may pin or unpin (update is limited to the pin column by this trigger)
drop policy if exists "pin msgs" on messages;
create policy "pin msgs" on messages for update to authenticated
  using (conversation_id in (select my_convs())) with check (conversation_id in (select my_convs()));
create or replace function messages_pin_guard() returns trigger language plpgsql as $$
begin
  if new.sender_id is distinct from auth.uid() then
    if new.body is distinct from old.body or new.deleted_at is distinct from old.deleted_at or new.attachment_path is distinct from old.attachment_path
       or new.sender_id is distinct from old.sender_id or new.tag is distinct from old.tag then
      raise exception 'You can only pin or unpin other people''s messages';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists trg_messages_pin_guard on messages;
create trigger trg_messages_pin_guard before update on messages for each row execute function messages_pin_guard();

do $$ begin
  begin alter publication supabase_realtime add table message_reactions; exception when others then null; end;
  begin alter publication supabase_realtime add table messages; exception when others then null; end;
end $$;
