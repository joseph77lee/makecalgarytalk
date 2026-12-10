-- Module: houses — every resident's house (requirement.md v2.1 §9).
--
-- The level is never stored: it is computed on read from cumulative Materials and the extra
-- conditions (first Talk, verified, top contributor). The style follows the city's era.
-- A house is addressed publicly by its own id (never the user id).

create schema if not exists houses;
revoke all on schema houses from public;

create table houses.houses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users (id) on delete cascade,
  colour text check (colour in ('red', 'ochre', 'green', 'teal', 'blue', 'plum', 'white', 'charcoal')),
  house_name text check (house_name is null or char_length(house_name) between 2 and 24),
  status_line text check (status_line is null or char_length(status_line) between 1 and 50),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table houses.houses enable row level security;

-- Level table (§9; starting values).
create or replace function houses.levels()
returns table (level integer, name text, materials integer, needs text)
language sql
immutable
set search_path = ''
as $$
  values
    (1, 'Tent', 0, null),
    (2, 'Cabin', 0, 'first_talk'),
    (3, 'Small house', 30, null),
    (4, 'House with yard', 150, null),
    (5, 'Two-storey house', 400, null),
    (6, 'Large house', 1000, null),
    (7, 'Manor', 2500, 'verified'),
    (8, 'Community landmark house', 5000, 'top_contributor')
$$;

-- The city's era decides the house style. The era engine arrives in M10; until then: the Fort Era.
create or replace function houses.current_era()
returns text
language sql
stable
set search_path = ''
as $$ select 'fort'::text $$;

-- Lv8 needs the top contribution to a completed community building (construction arrives in M7).
create or replace function houses.is_top_contributor(p_user uuid)
returns boolean
language sql
stable
set search_path = ''
as $$ select false and p_user is not null $$;

-- A resident's level: the highest level whose conditions all hold, with every lower level held too.
create or replace function houses.level_of(p_user uuid)
returns integer
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  total integer := materials.total_of(p_user);
  talked boolean := talk.last_talk_day(p_user) is not null;
  verified boolean := accounts.is_verified(p_user);
  top boolean := houses.is_top_contributor(p_user);
  l record;
  reached integer := 1;
begin
  for l in select * from houses.levels() order by level loop
    exit when total < l.materials
      or (l.needs = 'first_talk' and not talked)
      or (l.needs = 'verified' and not verified)
      or (l.needs = 'top_contributor' and not top);
    reached := l.level;
  end loop;
  return reached;
end
$$;

-- Dormant: no Talk for more than 30 Calgary days (accounts younger than 30 days are never dormant).
create or replace function houses.is_dormant(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when talk.last_talk_day(p_user) is not null
      then common.calgary_day(now()) - talk.last_talk_day(p_user) > 30
    else accounts.created_at_of(p_user) < now() - interval '30 days'
  end
$$;

-- What a level unlocks (§9).
create or replace function houses.unlocks(p_level integer)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_build_object(
    'name_plate', p_level >= 2,
    'colour', p_level >= 3,
    'yard_slots', case when p_level >= 6 then 3 when p_level >= 4 then 1 else 0 end,
    'visit_page', p_level >= 5,
    'house_name', p_level >= 6,
    'crest', p_level >= 7,
    'landmark', p_level >= 8
  )
$$;

-- Creates my house row on first use.
create or replace function houses.ensure(p_user uuid)
returns houses.houses
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  h houses.houses;
begin
  insert into houses.houses (user_id) values (p_user) on conflict (user_id) do nothing;
  select * into h from houses.houses where user_id = p_user;
  return h;
end
$$;

-- Placement seed: a stable number from the house id; the map lays houses out by it (M4, M6).
create or replace function houses.slot_seed(p_house uuid)
returns integer
language sql
immutable
set search_path = ''
as $$ select ('x' || substr(md5(p_house::text), 1, 7))::bit(28)::integer $$;

-- Public view of a house (no user id, no times).
create or replace function houses.house_json(h houses.houses)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with l as (select houses.level_of(h.user_id) as level)
  select jsonb_build_object(
    'id', h.id,
    'owner_name', accounts.display_name_of(h.user_id),
    'community_code', accounts.community_of(h.user_id),
    'community_name', communities.name_of(accounts.community_of(h.user_id)),
    'level', l.level,
    'level_name', (select name from houses.levels() where level = l.level),
    'era', houses.current_era(),
    'asset_key', 'house.' || houses.current_era() || '.lv' || l.level,
    'colour', case when l.level >= 3 then h.colour end,
    'house_name', case when l.level >= 6 then h.house_name end,
    'status_line', h.status_line,
    'dormant', houses.is_dormant(h.user_id),
    'slot_seed', houses.slot_seed(h.id)
  )
  from l
$$;

-- RPC: my house, with what the owner needs to see (Materials, next level, unlocks, my posts).
create or replace function public.houses_mine()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  h houses.houses;
  lvl integer;
  nxt record;
begin
  if uid is null then
    raise exception 'sign in first' using errcode = '42501';
  end if;
  h := houses.ensure(uid);
  lvl := houses.level_of(uid);
  select * into nxt from houses.levels() where level = lvl + 1;
  return houses.house_json(h) || jsonb_build_object(
    'materials', materials.total_of(uid),
    'next_level', case when nxt.level is null then null else jsonb_build_object(
      'level', nxt.level, 'name', nxt.name, 'materials', nxt.materials, 'needs', nxt.needs) end,
    'unlocks', houses.unlocks(lvl),
    'posts', talk.posts_by(uid, uid, 10)
  );
end
$$;

comment on function public.houses_mine() is 'My house: level, style, unlocks, Materials, next level and my latest posts; created on first call.';

-- RPC: anyone's house by its public id (recent posts included).
create or replace function public.houses_get(house_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  h houses.houses;
begin
  select * into h from houses.houses where id = house_id;
  if not found then
    raise exception 'house not found' using errcode = 'P0002';
  end if;
  return houses.house_json(h) || jsonb_build_object(
    'mine', coalesce(h.user_id = auth.uid(), false),
    'posts', talk.posts_by(h.user_id, auth.uid(), 5)
  );
end
$$;

-- RPC: my status line (1–50 characters; empty clears it).
create or replace function public.houses_set_status(status text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  cleaned text := nullif(regexp_replace(btrim(coalesce(status, '')), '\s+', ' ', 'g'), '');
  h houses.houses;
begin
  if uid is null then
    raise exception 'sign in first' using errcode = '42501';
  end if;
  if char_length(cleaned) > 50 then
    raise exception 'a status line is at most 50 characters' using errcode = '22023';
  end if;
  perform houses.ensure(uid);
  update houses.houses set status_line = cleaned, updated_at = now() where user_id = uid returning * into h;
  return houses.house_json(h);
end
$$;

-- RPC: my house colour (house level 3+).
create or replace function public.houses_set_colour(colour text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  h houses.houses;
begin
  if uid is null then
    raise exception 'sign in first' using errcode = '42501';
  end if;
  if houses.level_of(uid) < 3 then
    raise exception 'house colours open at level 3' using errcode = '42501';
  end if;
  if colour is not null and colour not in ('red', 'ochre', 'green', 'teal', 'blue', 'plum', 'white', 'charcoal') then
    raise exception 'unknown colour' using errcode = '22023';
  end if;
  perform houses.ensure(uid);
  update houses.houses set colour = houses_set_colour.colour, updated_at = now() where user_id = uid returning * into h;
  return houses.house_json(h);
end
$$;

-- RPC: name my house (house level 6+); same characters as display names, 2–24.
create or replace function public.houses_set_name(name text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  h houses.houses;
begin
  if uid is null then
    raise exception 'sign in first' using errcode = '42501';
  end if;
  if houses.level_of(uid) < 6 then
    raise exception 'naming your house opens at level 6' using errcode = '42501';
  end if;
  perform houses.ensure(uid);
  update houses.houses
  set house_name = case when name is null or btrim(name) = '' then null else accounts.clean_display_name(name) end,
      updated_at = now()
  where user_id = uid
  returning * into h;
  return houses.house_json(h);
end
$$;

revoke all on all functions in schema houses from public;
grant execute on function houses.level_of(uuid) to service_role;
grant execute on function houses.is_dormant(uuid) to service_role;
grant execute on function houses.ensure(uuid) to service_role;

revoke all on function public.houses_mine() from public;
revoke all on function public.houses_get(uuid) from public;
revoke all on function public.houses_set_status(text) from public;
revoke all on function public.houses_set_colour(text) from public;
revoke all on function public.houses_set_name(text) from public;
grant execute on function public.houses_mine() to authenticated;
grant execute on function public.houses_get(uuid) to anon, authenticated;
grant execute on function public.houses_set_status(text) to authenticated;
grant execute on function public.houses_set_colour(text) to authenticated;
grant execute on function public.houses_set_name(text) to authenticated;
