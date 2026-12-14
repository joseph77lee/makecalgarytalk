-- Module: construction — the operator manages the building vote catalogue (requirement.md v2.6
-- §20.1, §12.2): rename, change the Materials goal, or take a building out of future votes. Votes
-- already open and buildings already built are not touched. New buildings need a 3D model first
-- (asset key `building.<key>`), so adding keys stays a code change.

alter table construction.catalogue add column if not exists active boolean not null default true;

-- Options for the next vote: only active catalogue entries (was: every entry).
create or replace function construction.options_for(p_polity text, p_personas text[], p_landmark text, p_week integer)
returns table (kind text, options jsonb)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  persona_built boolean := exists (
    select 1 from construction.projects p join construction.catalogue c on c.key = p.key
    where p.polity = p_polity and c.kind in ('persona', 'landmark'));
  pool jsonb;
  n integer;
begin
  if p_polity <> 'settlement' and not persona_built then
    select jsonb_agg(jsonb_build_object('key', c.key, 'name', c.name) order by c.sort)
      into pool
    from construction.catalogue c
    where c.kind = 'persona' and c.active and c.persona = any (coalesce(p_personas, '{}'));
    if p_landmark is not null then
      pool := coalesce(pool, '[]'::jsonb) || jsonb_build_array(jsonb_build_object('key', 'landmark', 'name', p_landmark));
    end if;
    if jsonb_array_length(coalesce(pool, '[]'::jsonb)) < 2 then
      pool := coalesce(pool, '[]'::jsonb) || coalesce((
        select jsonb_agg(jsonb_build_object('key', c.key, 'name', c.name) order by c.sort)
        from (select * from construction.catalogue c where c.kind = 'village' and c.active order by c.sort limit 2) c), '[]'::jsonb);
    end if;
    return query select 'persona'::text, (select jsonb_agg(x) from (select x from jsonb_array_elements(pool) x limit 3) y);
    return;
  end if;

  select jsonb_agg(jsonb_build_object('key', c.key, 'name', c.name) order by c.sort), count(*)
    into pool, n
  from construction.catalogue c
  where c.kind = case when p_polity = 'settlement' then 'fort' else 'village' end
    and c.active
    and not exists (select 1 from construction.projects p where p.polity = p_polity and p.key = c.key);
  if n = 0 then
    return;
  end if;
  return query
    select 'building'::text, jsonb_agg(pool -> ((p_week + i) % n)::integer order by i)
    from generate_series(0, least(n, 3) - 1) i;
end
$$;

-- Internal (operator): the catalogue with how often each was built.
create or replace function construction.catalogue_list()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'key', c.key, 'name', c.name, 'kind', c.kind, 'persona', c.persona, 'goal', c.goal, 'active', c.active,
           'built', (select count(*) from construction.projects p where p.key = c.key)) order by c.kind, c.sort), '[]'::jsonb)
  from construction.catalogue c
$$;

create or replace function construction.catalogue_update(p_key text, p_name text, p_goal integer, p_active boolean)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  n text := btrim(coalesce(p_name, ''));
begin
  if char_length(n) not between 2 and 60 then raise exception 'a name is 2 to 60 characters' using errcode = '22023'; end if;
  if p_goal is null or p_goal not between 50 and 10000 then raise exception 'a goal is 50 to 10000 Materials' using errcode = '22023'; end if;
  update construction.catalogue set name = n, goal = p_goal, active = coalesce(p_active, true) where key = p_key;
  if not found then raise exception 'unknown building' using errcode = 'P0002'; end if;
end
$$;

revoke all on function construction.catalogue_list() from public;
revoke all on function construction.catalogue_update(text, text, integer, boolean) from public;
