-- Community stages (requirement.md v2.1 §10.1, §10.3, §10.4): flag → alley → independent village →
-- growing village → town, counted by active residents (Talk in the last 30 Calgary days).
-- Stages only go up: a village never moves back into the settlement when activity drops.
-- Union villages: neighbouring alley-stage communities that reach independence together.

create table communities.stages (
  code text primary key references communities.communities (code),
  stage text not null default 'flag' check (stage in ('flag', 'alley', 'village', 'growing', 'town')),
  union_id uuid,
  residents integer not null default 0,
  active integer not null default 0,
  verified_active integer not null default 0,
  alley_day date,
  village_day date,
  growing_day date,
  town_day date
);
alter table communities.stages enable row level security;

create table communities.unions (
  id uuid primary key default gen_random_uuid(),
  formed_day date not null,
  created_at timestamptz not null default clock_timestamp()
);
alter table communities.unions enable row level security;

alter table communities.stages
  add constraint stages_union_fk foreign key (union_id) references communities.unions (id);

-- When the counts were last refreshed (one row): reads within a minute reuse the snapshot.
create table communities.refreshed (
  id boolean primary key default true check (id),
  at timestamptz not null
);
alter table communities.refreshed enable row level security;

-- Thresholds (active residents).
create or replace function communities.thresholds()
returns table (stage text, rank integer, active integer)
language sql
immutable
set search_path = ''
as $$
  values ('flag', 0, 1), ('alley', 1, 5), ('village', 2, 25), ('growing', 3, 60), ('town', 4, 150)
$$;

create or replace function communities.rank_of(p_stage text)
returns integer
language sql
immutable
set search_path = ''
as $$ select rank from communities.thresholds() where stage = p_stage $$;

-- The stage these counts reach on their own. Independence also needs 5 verified residents, but
-- only once verification is open (§10.1).
create or replace function communities.stage_for(p_active integer, p_verified integer)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select t.stage from communities.thresholds() t
  where p_active >= t.active
    and (t.rank < 2 or not accounts.verification_open() or p_verified >= 5)
  order by t.rank desc
  limit 1
$$;

-- Recomputes counts and stages (at most once a minute unless forced), then forms union villages.
create or replace function communities.refresh(p_force boolean default false)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  today date := common.calgary_day(now());
  c record;
  members text[];
  v_total integer;
  v_verified integer;
  u uuid;
begin
  if not p_force and exists (select 1 from communities.refreshed where at > now() - interval '60 seconds') then
    return;
  end if;
  -- Serialise refreshes (two readers at once would both form unions).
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
      town_day = coalesce(s.town_day, case when communities.rank_of(n.stage) >= 4 then today end),
      -- Reaching its own independence takes a community out of its union village.
      union_id = case when communities.rank_of(n.stage) >= 2 then null else s.union_id end
  from (select code, communities.stage_for(active, verified_active) as stage from communities.stages) n
  where n.code = s.code and communities.rank_of(n.stage) > communities.rank_of(s.stage);

  -- Union villages: an alley community and its alley-stage neighbours (not yet in a village or a
  -- union) whose combined active residents reach independence move out together. Larger
  -- communities lead; codes break ties so the same data always forms the same unions.
  for c in
    select s.code from communities.stages s
    where s.stage = 'alley' and s.union_id is null
    order by s.active desc, s.code
  loop
    continue when (select union_id from communities.stages where code = c.code) is not null;
    select array_agg(s.code order by s.code), sum(s.active), sum(s.verified_active)
      into members, v_total, v_verified
    from communities.stages s
    where s.stage = 'alley' and s.union_id is null
      and (s.code = c.code or s.code in (select communities.neighbours_of(c.code)));
    if array_length(members, 1) >= 2 and v_total >= 25 and (not accounts.verification_open() or v_verified >= 5) then
      insert into communities.unions (formed_day) values (today) returning id into u;
      update communities.stages set union_id = u where code = any (members);
    end if;
  end loop;
end
$$;

create or replace function communities.stage_of(p_code text)
returns text
language sql
stable
security definer
set search_path = ''
as $$ select coalesce((select stage from communities.stages where code = p_code), 'flag') $$;

revoke all on all functions in schema communities from public;
grant execute on function communities.refresh(boolean) to service_role;
grant execute on function communities.stage_of(text) to service_role;
grant execute on function communities.neighbours_of(text) to service_role;

-- RPC: every community with residents (or a stage reached), with counts, stage and union village.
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
      'union_id', s.union_id,
      'union_members', case when s.union_id is null then null else (
        select jsonb_agg(o.code order by o.code) from communities.stages o where o.union_id = s.union_id) end,
      -- "<community> independence: N to go" (null once independent or in a union village).
      'to_independence', case when communities.rank_of(s.stage) >= 2 or s.union_id is not null then null
                              else greatest(0, 25 - s.active) end,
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
