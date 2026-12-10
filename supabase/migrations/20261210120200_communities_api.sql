-- Module: communities — public reads and internal lookups (requirement.md v2.0 §10).

-- RPC: all communities for pickers and labels (code, name, sector), by name.
create or replace function public.communities_list()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('code', c.code, 'name', c.name, 'sector', c.sector) order by c.name), '[]')
  from communities.communities c
$$;

comment on function public.communities_list() is 'All residential Calgary communities (code, name, sector), sorted by name.';

-- Internal: does this community exist?
create or replace function communities.exists(p_code text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$ select exists (select 1 from communities.communities where code = p_code) $$;

-- Internal: is the community still in the settlement around the fort (not independent)?
create or replace function communities.in_settlement(p_code text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$ select exists (select 1 from communities.communities where code = p_code and independent_since is null) $$;

-- Internal: neighbouring community codes.
create or replace function communities.neighbours_of(p_code text)
returns setof text
language sql
stable
security definer
set search_path = ''
as $$ select neighbour from communities.neighbours where code = p_code $$;

-- Internal: display name of a community.
create or replace function communities.name_of(p_code text)
returns text
language sql
stable
security definer
set search_path = ''
as $$ select name from communities.communities where code = p_code $$;

revoke all on all functions in schema communities from public;
grant execute on function communities.exists(text) to service_role;
grant execute on function communities.in_settlement(text) to service_role;
grant execute on function communities.neighbours_of(text) to service_role;
grant execute on function communities.name_of(text) to service_role;
revoke all on function public.communities_list() from public;
grant execute on function public.communities_list() to anon, authenticated, service_role;
