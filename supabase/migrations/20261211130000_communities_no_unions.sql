-- Module: communities — union villages removed (requirement.md v2.5): each community becomes
-- independent on its own; small communities keep their quarter and small hall in the settlement.
-- Functions that used the union column are redefined first, then the column and table go.

create or replace function communities.refresh(p_force boolean default false)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  today date := common.calgary_day(now());
begin
  if not p_force and exists (select 1 from communities.refreshed where at > now() - interval '60 seconds') then
    return;
  end if;
  -- Serialise refreshes.
  perform pg_advisory_xact_lock(hashtext('communities.refresh'));
  insert into communities.refreshed (id, at) values (true, now()) on conflict (id) do update set at = excluded.at;

  with m as (select * from accounts.community_members()),
  act as (select distinct a.user_id from talk.active_users(today - 29) a),
  counts as (
    select m.community_code as code,
           count(*)::integer as residents,
           count(act.user_id)::integer as active,
           count(act.user_id) filter (where accounts.is_verified(m.user_id))::integer as verified
    from m left join act on act.user_id = m.user_id
    group by m.community_code
  )
  insert into communities.stages (code, residents, active, verified_active)
  select code, residents, active, verified from counts
  on conflict (code) do update
    set residents = excluded.residents, active = excluded.active, verified_active = excluded.verified_active;
  -- Communities whose residents all left keep their row (stages never go down) with zero counts.
  update communities.stages s set residents = 0, active = 0, verified_active = 0
  where not exists (select 1 from accounts.community_members() m where m.community_code = s.code)
    and (s.residents > 0 or s.active > 0);

  -- Stages go up only; record the day each stage was first reached.
  update communities.stages s
  set stage = n.stage,
      alley_day = coalesce(s.alley_day, case when communities.rank_of(n.stage) >= 1 then today end),
      village_day = coalesce(s.village_day, case when communities.rank_of(n.stage) >= 2 then today end),
      growing_day = coalesce(s.growing_day, case when communities.rank_of(n.stage) >= 3 then today end),
      town_day = coalesce(s.town_day, case when communities.rank_of(n.stage) >= 4 then today end)
  from (select code, communities.stage_for(active, verified_active) as stage from communities.stages) n
  where n.code = s.code and communities.rank_of(n.stage) > communities.rank_of(s.stage);

end
$$;


create or replace function communities.polity_of(p_code text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select case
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
         case when m.polity = 'settlement' then 'Fort Calgary settlement' else min(c.name) end,
         array_agg(m.code order by m.code),
         array_agg(distinct p.persona) filter (where p.persona is not null),
         -- A village's landmark option (its own signature landmark).
         (select p2.landmark from communities.personas p2
          join communities.stages s2 on s2.code = p2.code
          where p2.code = any (array_agg(m.code)) and p2.landmark is not null
          order by s2.active desc, p2.code limit 1)
  from members m
  join communities.communities c on c.code = m.code
  left join communities.personas p on p.code = m.code
  group by m.polity
$$;


create or replace function public.communities_stages()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  perform communities.refresh(false);
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'code', s.code,
      'name', c.name,
      'stage', s.stage,
      'residents', s.residents,
      'active', s.active,
      -- "<community> independence: N to go" (null once independent).
      'to_independence', case when communities.rank_of(s.stage) >= 2 then null else greatest(0, 25 - s.active) end,
      'next_stage', (select t.stage from communities.thresholds() t where t.rank = communities.rank_of(s.stage) + 1),
      'to_next', (select greatest(0, t.active - s.active) from communities.thresholds() t where t.rank = communities.rank_of(s.stage) + 1)
    ) order by s.code)
    from communities.stages s
    join communities.communities c on c.code = s.code
    where s.residents > 0 or s.stage <> 'flag'
  ), '[]'::jsonb);
end
$$;
revoke all on function public.communities_stages() from public;
grant execute on function public.communities_stages() to anon, authenticated;

alter table communities.stages drop constraint if exists stages_union_fk;
alter table communities.stages drop column if exists union_id;
drop table if exists communities.unions;
