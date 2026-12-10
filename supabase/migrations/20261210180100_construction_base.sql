-- Shared pieces for M7 Construction & Votes (requirement.md v2.1 §10.3, §12.2), kept in their
-- owning modules.

-- communities: who builds together. Before independence every community builds the fort
-- settlement together ('settlement'); an independent village builds its own ('c:<code>'); a union
-- village builds with its members ('u:<union id>').
create or replace function communities.polity_of(p_code text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select case
      when s.union_id is not null then 'u:' || s.union_id::text
      when communities.rank_of(s.stage) >= 2 then 'c:' || s.code
      else 'settlement'
    end
    from communities.stages s where s.code = p_code
  ), 'settlement')
$$;

-- Every polity that has residents: its id, name, member communities and personas.
create or replace function communities.polities()
returns table (polity text, name text, codes text[], personas text[], landmark text)
language sql
stable
security definer
set search_path = ''
as $$
  with members as (
    select distinct m.community_code as code, communities.polity_of(m.community_code) as polity
    from accounts.community_members() m
  )
  select m.polity,
         case when m.polity = 'settlement' then 'Fort Calgary settlement'
              else string_agg(c.name, ' & ' order by c.code) end,
         array_agg(m.code order by m.code),
         array_agg(distinct p.persona) filter (where p.persona is not null),
         -- A village's landmark option: its own, or the largest member's in a union.
         (select p2.landmark from communities.personas p2
          join communities.stages s2 on s2.code = p2.code
          where p2.code = any (array_agg(m.code)) and p2.landmark is not null
          order by s2.active desc, p2.code limit 1)
  from members m
  join communities.communities c on c.code = m.code
  left join communities.personas p on p.code = m.code
  group by m.polity
$$;

revoke all on function communities.polity_of(text) from public;
revoke all on function communities.polities() from public;
grant execute on function communities.polity_of(text) to service_role;
grant execute on function communities.polities() to service_role;

-- materials: Materials earned by some residents since an instant (grants minus revokes).
create or replace function materials.earned_since(p_users uuid[], p_since timestamptz)
returns table (user_id uuid, total bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select e.user_id, sum(e.amount)::bigint
  from materials.entries e
  where e.user_id = any (p_users) and e.created_at >= p_since
  group by e.user_id
$$;
revoke all on function materials.earned_since(uuid[], timestamptz) from public;
grant execute on function materials.earned_since(uuid[], timestamptz) to service_role;
