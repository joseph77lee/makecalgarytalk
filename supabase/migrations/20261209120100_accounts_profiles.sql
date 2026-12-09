-- Module: accounts — a profile row per signed-in user (requirement.md v2.0 §6.1).
--
-- M0 keeps only the display name. The community is chosen in M2 (houses); settings, deletion and
-- age checks come in later modules. The schema is not exposed by the API; the client calls the
-- `public.accounts_*` functions only.

create schema if not exists accounts;
revoke all on schema accounts from public;

create table accounts.profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  display_name text check (display_name is null or char_length(display_name) between 2 and 24),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table accounts.profiles is 'One profile per signed-in user; created on first call to accounts_me().';

-- No direct access: RLS on with no policies; only the security-definer functions below read/write.
alter table accounts.profiles enable row level security;

-- Display name rules: trimmed, inner whitespace collapsed, 2–24 characters,
-- letters/digits/space and . _ ' - only.
create or replace function accounts.clean_display_name(raw text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  cleaned text := regexp_replace(btrim(coalesce(raw, '')), '\s+', ' ', 'g');
begin
  if char_length(cleaned) < 2 or char_length(cleaned) > 24 then
    raise exception 'display name must be 2 to 24 characters' using errcode = '22023';
  end if;
  if cleaned !~ '^[[:alnum:] ._''-]+$' then
    raise exception 'display name may use letters, numbers, spaces and . _ '' - only' using errcode = '22023';
  end if;
  return cleaned;
end
$$;

revoke all on function accounts.clean_display_name(text) from public;

-- RPC: my profile (created on first call). Signed-in users only.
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
  return jsonb_build_object('user_id', p.user_id, 'display_name', p.display_name);
end
$$;

comment on function public.accounts_me() is 'The signed-in user''s profile; creates it on first call.';

-- RPC: set my display name.
create or replace function public.accounts_set_display_name(name text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  cleaned text;
begin
  if uid is null then
    raise exception 'sign in first' using errcode = '42501';
  end if;
  cleaned := accounts.clean_display_name(name);
  insert into accounts.profiles (user_id, display_name) values (uid, cleaned)
  on conflict (user_id) do update set display_name = excluded.display_name, updated_at = now();
  return jsonb_build_object('user_id', uid, 'display_name', cleaned);
end
$$;

comment on function public.accounts_set_display_name(text) is 'Sets the signed-in user''s display name (2–24 characters).';

revoke all on function public.accounts_me() from public;
revoke all on function public.accounts_set_display_name(text) from public;
grant execute on function public.accounts_me() to authenticated;
grant execute on function public.accounts_set_display_name(text) to authenticated;
