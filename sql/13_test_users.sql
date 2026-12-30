-- OPTIONAL test logins. Run after 12_test_building.sql. Every password is: Test@12345
--   contractor@test.com   contractor  (sees everything)
--   manager@test.com      site manager
--   qs@test.com           QS
--   foreman@test.com      foreman
--   client@test.com       client
-- Safe to run more than once. Delete these accounts before using the system for real.

create extension if not exists pgcrypto;

do $$
declare
  r record; uid uuid; sid uuid;
begin
  select id into sid from sites where name = 'TEST - 3-Bedroom Maisonette';

  for r in select * from (values
    ('contractor@test.com', 'Test Contractor',   'contractor'),
    ('manager@test.com',    'Test Site Manager', 'site_manager'),
    ('qs@test.com',         'Test QS',           'qs'),
    ('foreman@test.com',    'Test Foreman',      'foreman'),
    ('client@test.com',     'Test Client',       'client')
  ) as t(email, full_name, role)
  loop
    select id into uid from auth.users where email = r.email;
    if uid is null then
      uid := gen_random_uuid();
      insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
        raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
        confirmation_token, recovery_token, email_change_token_new, email_change)
      values ('00000000-0000-0000-0000-000000000000', uid, 'authenticated', 'authenticated', r.email,
        crypt('Test@12345', gen_salt('bf')), now(),
        '{"provider":"email","providers":["email"]}', jsonb_build_object('full_name', r.full_name), now(), now(),
        '', '', '', '');
      insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
      values (gen_random_uuid(), uid, uid::text, jsonb_build_object('sub', uid::text, 'email', r.email, 'email_verified', true),
        'email', now(), now(), now());
    end if;

    -- the signup trigger makes the profile; set the role and name explicitly
    insert into profiles (id, full_name, role) values (uid, r.full_name, r.role)
      on conflict (id) do update set full_name = excluded.full_name, role = excluded.role;

    if sid is not null then
      if r.role in ('site_manager', 'qs', 'foreman') then
        insert into site_members (site_id, user_id) values (sid, uid) on conflict do nothing;
      elsif r.role = 'client' then
        update sites set client_id = uid where id = sid;
      end if;
    end if;
  end loop;

  raise notice 'Test users ready. Password for all: Test@12345';
end $$;
