-- Module: accounts — my community (requirement.md v2.0 §6.2: chosen at sign-up, changed at most
-- once per 90 days; the house level carries over).

alter table accounts.profiles
  add column if not exists community_code text,
  add column if not exists community_changed_at timestamptz;

-- Profile JSON shared by the account RPCs.
create or replace function accounts.profile_json(p accounts.profiles)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'user_id', p.user_id,
    'display_name', p.display_name,
    'community_code', p.community_code,
    'community_name', communities.name_of(p.community_code),
    -- When the community can next be changed (null = it can be changed now).
    'community_change_from', case
      when p.community_changed_at is null then null
      when p.community_changed_at + interval '90 days' <= now() then null
      else p.community_changed_at + interval '90 days'
    end
  )
$$;

create or replace function public.accounts_me()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  p accounts.profiles;
begin
  if uid is null then
    raise exception 'sign in first' using errcode = '42501';
  end if;
  insert into accounts.profiles (user_id) values (uid) on conflict (user_id) do nothing;
  select * into p from accounts.profiles where user_id = uid;
  return accounts.profile_json(p);
end
$$;

create or replace function public.accounts_set_display_name(name text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  p accounts.profiles;
begin
  if uid is null then
    raise exception 'sign in first' using errcode = '42501';
  end if;
  insert into accounts.profiles (user_id, display_name) values (uid, accounts.clean_display_name(name))
  on conflict (user_id) do update set display_name = excluded.display_name, updated_at = now()
  returning * into p;
  return accounts.profile_json(p);
end
$$;

-- RPC: choose or change my community. The first choice is free; a change needs 90 days since
-- the last one. Choosing the same community again changes nothing.
create or replace function public.accounts_set_community(code text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  p accounts.profiles;
begin
  if uid is null then
    raise exception 'sign in first' using errcode = '42501';
  end if;
  if not communities.exists(code) then
    raise exception 'unknown community' using errcode = '22023';
  end if;
  insert into accounts.profiles (user_id) values (uid) on conflict (user_id) do nothing;
  select * into p from accounts.profiles where user_id = uid for update;
  if p.community_code = code then
    return accounts.profile_json(p);
  end if;
  if p.community_code is not null and p.community_changed_at + interval '90 days' > now() then
    raise exception 'you can change your community once every 90 days' using errcode = '22023';
  end if;
  update accounts.profiles
  set community_code = code,
      -- The first choice does not start the 90-day wait.
      community_changed_at = case when p.community_code is null then null else now() end,
      updated_at = now()
  where user_id = uid
  returning * into p;
  return accounts.profile_json(p);
end
$$;

comment on function public.accounts_set_community(text) is 'Chooses my community (first time) or changes it (once per 90 days).';

-- Internal: a user's community (null until chosen).
create or replace function accounts.community_of(p_user uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$ select community_code from accounts.profiles where user_id = p_user $$;

-- Internal: a user's display name.
create or replace function accounts.display_name_of(p_user uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$ select display_name from accounts.profiles where user_id = p_user $$;

-- Internal: when the account was created (auth.users).
create or replace function accounts.created_at_of(p_user uuid)
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$ select created_at from auth.users where id = p_user $$;

-- Internal: verified resident? Location verification arrives in M11; until then nobody is.
create or replace function accounts.is_verified(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$ select false and p_user is not null $$;

revoke all on function accounts.profile_json(accounts.profiles) from public;
revoke all on function accounts.community_of(uuid) from public;
revoke all on function accounts.display_name_of(uuid) from public;
revoke all on function accounts.created_at_of(uuid) from public;
revoke all on function accounts.is_verified(uuid) from public;
grant execute on function accounts.community_of(uuid) to service_role;
grant execute on function accounts.display_name_of(uuid) to service_role;
grant execute on function accounts.created_at_of(uuid) to service_role;
grant execute on function accounts.is_verified(uuid) to service_role;
revoke all on function public.accounts_set_community(text) from public;
grant execute on function public.accounts_set_community(text) to authenticated;
