-- Run after 11 (and after 13 if you used it). Accounts are created by the contractor, not by the public.
-- Adds three contractor-only functions: list users, create a user, set a user's password.
-- Also afterwards in Supabase: Authentication > Sign In / Providers > turn OFF "Allow new users to sign up".
-- Safe to run more than once.
create extension if not exists pgcrypto;

create or replace function admin_list_users() returns table (id uuid, email text, full_name text, role text, last_sign_in_at timestamptz)
language plpgsql security definer set search_path = public, auth as $$
begin
  if app_role() is distinct from 'contractor' then raise exception 'Only the contractor can do this'; end if;
  return query select u.id, u.email::text, p.full_name, p.role, u.last_sign_in_at
               from auth.users u left join profiles p on p.id = u.id order by p.full_name nulls last, u.email;
end $$;

create or replace function admin_create_user(p_email text, p_password text, p_name text, p_role text) returns uuid
language plpgsql security definer set search_path = public, auth as $$
declare uid uuid := gen_random_uuid(); e text := lower(trim(coalesce(p_email, '')));
begin
  if app_role() is distinct from 'contractor' then raise exception 'Only the contractor can do this'; end if;
  if e !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Enter a valid email'; end if;
  if length(coalesce(p_password, '')) < 8 then raise exception 'Password must be at least 8 characters'; end if;
  if p_role not in ('contractor', 'site_manager', 'qs', 'foreman', 'client') then raise exception 'Unknown role'; end if;
  if exists (select 1 from auth.users where lower(email) = e) then raise exception 'That email already has an account'; end if;
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at, confirmation_token, recovery_token, email_change_token_new, email_change)
  values ('00000000-0000-0000-0000-000000000000', uid, 'authenticated', 'authenticated', e, crypt(p_password, gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', jsonb_build_object('full_name', p_name), now(), now(), '', '', '', '');
  insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
  values (gen_random_uuid(), uid, uid::text, jsonb_build_object('sub', uid::text, 'email', e, 'email_verified', true), 'email', now(), now(), now());
  insert into profiles (id, full_name, role) values (uid, nullif(trim(p_name), ''), p_role)
    on conflict (id) do update set full_name = excluded.full_name, role = excluded.role;
  return uid;
end $$;

create or replace function admin_set_password(p_user uuid, p_password text) returns void
language plpgsql security definer set search_path = public, auth as $$
begin
  if app_role() is distinct from 'contractor' then raise exception 'Only the contractor can do this'; end if;
  if length(coalesce(p_password, '')) < 8 then raise exception 'Password must be at least 8 characters'; end if;
  update auth.users set encrypted_password = crypt(p_password, gen_salt('bf')), updated_at = now() where id = p_user;
  if not found then raise exception 'User not found'; end if;
end $$;

revoke all on function admin_list_users(), admin_create_user(text, text, text, text), admin_set_password(uuid, text) from public, anon;
grant execute on function admin_list_users(), admin_create_user(text, text, text, text), admin_set_password(uuid, text) to authenticated;
