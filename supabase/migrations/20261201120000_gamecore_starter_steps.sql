-- Module: gamecore — the community track's starter steps (requirement.md v1.55 §7.6, §7.6c, §7.8).
--
-- The community track becomes: 5 starter steps from each community's real places and small touches
-- (seeded per community by the next migration, key `<model key>@<community code>`), open 3 at a
-- time (the next one opens when one is built) with fixed required actions → the Community Hall
-- (step 6, once all 5 starter steps are built) → the Neighbourhood park (step 7). Constructions:
-- up to 3 starter steps at once and one step at a time on every other track (an island has at most
-- 5 constructions). The Welcome sign stands as soon as its helps are in (the first visit ends with
-- something built); every other construction still shows the next day.

-- Pre-launch: development data under the old community track is discarded (local databases only;
-- never repeat after launch).
delete from gamecore.actions;
delete from gamecore.projects;
delete from gamecore.building_openings;
delete from gamecore.community_snapshots;

alter table gamecore.building_types add column fixed_actions smallint check (fixed_actions >= 1);
comment on column gamecore.building_types.fixed_actions is
  'Required actions of a starter step (v1.55 §7.6: a small touch 3, real places 5, 8, 10); null = the usual formula.';

-- Starter steps of the community track (steps 1–5); the Hall is step 6.
create function gamecore.is_starter(p_track text, p_step integer)
returns boolean
language sql immutable set search_path = ''
as $$
  select p_track = 'community' and p_step between 1 and 5
$$;

-- Progress that counts for a project on a day: actions up to yesterday (they show the next day),
-- except the Welcome sign, whose helps count at once (v1.55 §7.6).
create function gamecore.counted_progress(p_project_id uuid, p_day date)
returns integer
language sql stable set search_path = ''
as $$
  select case when b.track = 'root'
              then (select count(*)::integer from gamecore.actions a where a.project_id = p.id and a.calgary_day <= p_day)
              else gamecore.applied_progress(p.id, p_day) end
  from gamecore.projects p join gamecore.building_types b on b.key = p.building_key
  where p.id = p_project_id
$$;

create or replace function gamecore.built_level(p_community_id uuid, p_building_key text, p_day date)
returns integer
language sql stable set search_path = ''
as $$
  select coalesce(max(p.level), 0)::integer
  from gamecore.projects p
  where p.community_id = p_community_id and p.building_key = p_building_key
    and p.started_on <= p_day
    and gamecore.counted_progress(p.id, p_day) >= p.required_actions
$$;

create or replace function gamecore.active_project(p_community_id uuid, p_building_key text, p_day date)
returns uuid
language sql stable set search_path = ''
as $$
  select p.id from gamecore.projects p
  where p.community_id = p_community_id and p.building_key = p_building_key
    and p.started_on <= p_day
    and gamecore.counted_progress(p.id, p_day) < p.required_actions
  order by p.level desc
  limit 1
$$;

create or replace function gamecore.active_count(p_community_id uuid, p_day date)
returns integer
language sql stable set search_path = ''
as $$
  select count(*)::integer from gamecore.projects p
  where p.community_id = p_community_id and p.started_on <= p_day
    and gamecore.counted_progress(p.id, p_day) < p.required_actions
$$;

-- The step a step waits for (shown as "Build … first"): starter steps only wait for the Welcome
-- sign (they open 3 at a time), the Hall for the last starter step, every other step for the
-- previous step of its track.
create or replace function gamecore.previous_step(p_community_id uuid, p_track text, p_step integer)
returns text
language sql stable set search_path = ''
as $$
  select s.key from gamecore.community_steps(p_community_id) s
  where (p_track <> 'root')
    and (((p_step = 1 or gamecore.is_starter(p_track, p_step)) and s.track = 'root')
         or (p_step > 1 and not gamecore.is_starter(p_track, p_step) and s.track = p_track and s.step = p_step - 1))
  limit 1
$$;

create or replace function gamecore.ensure_tree(p_community_id uuid, p_day date)
returns void
language plpgsql set search_path = ''
as $$
declare
  v_residents integer;
  v_streak integer;
  v_members integer;
  v_root_built boolean;
  v_starters_built integer;
  v_next record;
begin
  -- Serialize per community: openings and project starts are written once.
  perform pg_advisory_xact_lock(hashtextextended('gamecore.tree:' || p_community_id::text, 0));
  v_residents := gamecore.cumulative_residents(p_community_id);
  v_streak := gamecore.community_streak(p_community_id, p_day);
  select coalesce(bool_or(gamecore.built_level(p_community_id, s.key, p_day) > 0), false) into v_root_built
  from gamecore.community_steps(p_community_id) s where s.track = 'root';
  select count(*)::integer into v_starters_built
  from gamecore.community_steps(p_community_id) s
  where gamecore.is_starter(s.track, s.step) and gamecore.built_level(p_community_id, s.key, p_day) > 0;

  insert into gamecore.building_openings (community_id, building_key, opened_on)
  select p_community_id, s.key, p_day
  from gamecore.community_steps(p_community_id) s
  where s.residents <= v_residents
    and s.streak_days <= v_streak
    and gamecore.land_residents_missing(p_community_id, s.key, v_residents) = 0
    and (s.track = 'root'
         -- starter steps: 3 open at a time, the next in order when one is built
         or (gamecore.is_starter(s.track, s.step) and v_root_built and s.step <= v_starters_built + 3)
         -- the Community Hall once every starter step is built
         or (s.track = 'community' and s.step = 6 and v_starters_built >= 5)
         or (not gamecore.is_starter(s.track, s.step) and not (s.track = 'community' and s.step = 6)
             and gamecore.built_level(p_community_id, gamecore.previous_step(p_community_id, s.track, s.step), p_day) > 0))
  on conflict do nothing;

  v_members := gamecore.member_count(p_community_id, p_day);
  loop
    -- the opened step never started yet: every opened starter step, otherwise one construction
    -- at a time per track
    select s.key, s.stage, s.fixed_actions into v_next
    from gamecore.community_steps(p_community_id) s
    join gamecore.building_openings o on o.community_id = p_community_id and o.building_key = s.key and o.opened_on <= p_day
    where not exists (select 1 from gamecore.projects p where p.community_id = p_community_id and p.building_key = s.key)
      and (s.track = 'root' or gamecore.is_starter(s.track, s.step)
           or not exists (
             select 1 from gamecore.projects p join gamecore.building_types b on b.key = p.building_key
             where p.community_id = p_community_id and b.track = s.track and not gamecore.is_starter(b.track, b.step)
               and p.started_on <= p_day and gamecore.counted_progress(p.id, p_day) < p.required_actions))
    order by o.opened_on, s.step, gamecore.track_order(s.track)
    limit 1;
    exit when v_next is null;
    insert into gamecore.projects (community_id, building_key, level, required_actions, started_on)
    values (p_community_id, v_next.key, 1, coalesce(v_next.fixed_actions, gamecore.required_actions(v_members, v_next.stage, 1)), p_day);
    v_next := null;
  end loop;
end;
$$;
