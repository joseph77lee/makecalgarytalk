-- Module: gamecore — Visitor help and the daily visitor help limit (requirement.md v1.54 §6.3).
--
--   * Help from a Visitor (residency.play_on: visitor) counts toward construction exactly like a
--     resident's (on the bar the next day). Nothing is pending any more: new actions are stored
--     with pending = false and visitor = true/false. Old pending rows (local data only) keep
--     their rule through gamecore.action_applied_on.
--   * Daily visitor help limit: all Visitors together give at most N actions per community per
--     Calgary day (an operator setting in gamecore.settings, 9 at launch). Over the limit a
--     Visitor's action is refused with reason `visitor_limit` and uses no energy.
--   * The streak, Vitality and ranking are unchanged: they already count Verified Residents only
--     (gamecore.members_on).

-- Operator settings (changed with SQL by the operator; never by players).
create table gamecore.settings (
  key text primary key,
  value integer not null check (value >= 0),
  note text not null default ''
);
alter table gamecore.settings enable row level security;
revoke all on gamecore.settings from public, anon, authenticated;
insert into gamecore.settings (key, value, note)
values ('visitor_help_limit', 9, 'Most actions all Visitors together can give one community in a Calgary day (requirement §6.3)');

create function gamecore.visitor_help_limit()
returns integer
language sql stable set search_path = ''
as $$
  select coalesce((select s.value from gamecore.settings s where s.key = 'visitor_help_limit'), 9)
$$;

alter table gamecore.actions add column visitor boolean not null default false;

-- Visitor actions given to a community on a day.
create function gamecore.visitor_help_used(p_community_id uuid, p_day date)
returns integer
language sql stable set search_path = ''
as $$
  select count(*)::integer from gamecore.actions a
  where a.community_id = p_community_id and a.calgary_day = p_day and a.visitor
$$;

create function gamecore.visitor_help_left(p_community_id uuid, p_day date)
returns integer
language sql stable set search_path = ''
as $$
  select greatest(0, gamecore.visitor_help_limit() - gamecore.visitor_help_used(p_community_id, p_day))
$$;

create or replace function gamecore.submit_actions_at(p_uid uuid, p_actions jsonb, p_now timestamptz)
returns jsonb
language plpgsql set search_path = ''
as $$
declare
  v_day date := common.calgary_day(p_now);
  v_max integer := gamecore.energy_per_day();
  v_community uuid;
  v_visitor boolean;
  v_used integer;
  v_results jsonb := '[]'::jsonb;
  v_entry jsonb;
  v_id uuid;
  v_project_id uuid;
  v_project gamecore.projects;
  v_existing gamecore.actions;
  v_inserted uuid;
  v_status text;
  v_reason text;
begin
  if p_uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  if p_actions is null or jsonb_typeof(p_actions) <> 'array' then
    raise exception 'actions must be a JSON array' using errcode = '22023';
  end if;
  if jsonb_array_length(p_actions) > gamecore.max_actions_per_call() then
    raise exception 'at most % actions per call', gamecore.max_actions_per_call() using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('gamecore.energy:' || p_uid::text, 0));

  select p.community_id, p.visitor into v_community, v_visitor from residency.play_on(p_uid, v_day) p;
  v_visitor := coalesce(v_visitor, false);
  v_used := gamecore.energy_used(p_uid, v_day);
  if v_community is not null then
    perform gamecore.ensure_tree(v_community, v_day);
    if v_visitor then
      -- One visitor at a time per community, so the limit is never passed.
      perform pg_advisory_xact_lock(hashtextextended('gamecore.visitors:' || v_community::text, 0));
    end if;
  end if;

  for v_entry in select e from jsonb_array_elements(p_actions) e loop
    v_status := 'rejected';
    v_reason := null;
    v_id := null;
    v_project_id := null;
    begin
      v_id := (v_entry ->> 'id')::uuid;
      v_project_id := (v_entry ->> 'project_id')::uuid;
    exception when invalid_text_representation then
      null;
    end;

    if v_id is null or v_project_id is null then
      v_reason := 'invalid';
    else
      select a.* into v_existing from gamecore.actions a where a.id = v_id;
      if found then
        if v_existing.user_id = p_uid then
          v_status := 'duplicate';
        else
          v_reason := 'id_conflict';
        end if;
      elsif v_community is null then
        v_reason := 'not_member';
      else
        select p.* into v_project from gamecore.projects p where p.id = v_project_id;
        if not found then
          v_reason := 'project_not_found';
        elsif v_project.community_id <> v_community then
          v_reason := 'other_community';
        elsif v_project.started_on > v_day
           or gamecore.applied_progress(v_project.id, v_day) >= v_project.required_actions then
          v_reason := 'project_not_active';
        elsif v_used >= v_max then
          v_reason := 'no_energy';
        elsif v_visitor and gamecore.visitor_help_left(v_community, v_day) <= 0 then
          v_reason := 'visitor_limit';
        else
          insert into gamecore.actions (id, user_id, community_id, project_id, calgary_day, energy_slot, pending, visitor)
          values (v_id, p_uid, v_community, v_project.id, v_day, v_used + 1, false, v_visitor)
          on conflict (id) do nothing
          returning id into v_inserted;
          if v_inserted is null then
            v_reason := 'id_conflict';
          else
            v_used := v_used + 1;
            v_status := 'accepted';
          end if;
          v_inserted := null;
        end if;
      end if;
    end if;

    v_results := v_results || jsonb_build_array(
      jsonb_strip_nulls(jsonb_build_object('id', v_entry -> 'id', 'status', v_status, 'reason', v_reason))
    );
  end loop;

  return gamecore.day_info(v_day) || jsonb_build_object(
    'visitor', v_visitor,
    'visitor_help_left', case when v_visitor then gamecore.visitor_help_left(v_community, v_day) else null end,
    'energy_max', v_max,
    'energy_left', v_max - v_used,
    'results', v_results
  );
end;
$$;

create or replace function gamecore.me_at(p_uid uuid, p_now timestamptz)
returns jsonb
language plpgsql stable set search_path = ''
as $$
declare
  v_day date := common.calgary_day(p_now);
  v_play record;
begin
  select * into v_play from residency.play_on(p_uid, v_day);
  return gamecore.day_info(v_day) || jsonb_build_object(
    'community_id', v_play.community_id,
    'visitor', coalesce(v_play.visitor, false),
    'visitor_help_left', case when v_play.visitor then gamecore.visitor_help_left(v_play.community_id, v_day) else null end,
    'energy_max', gamecore.energy_per_day(),
    'energy_left', gamecore.energy_per_day() - gamecore.energy_used(p_uid, v_day)
  );
end;
$$;

-- Community state: as before, with `me.visitor` and `me.visitor_help_left` instead of `me.pending`.
create or replace function gamecore.community_state_at(p_community_id uuid, p_now timestamptz, p_uid uuid)
returns jsonb
language plpgsql set search_path = ''
as $$
declare
  v_day date := common.calgary_day(p_now);
  v_state jsonb;
  v_today record;
  v_me jsonb := null;
  v_play record;
  v_mine boolean;
begin
  select s.state into v_state from gamecore.community_snapshots s
  where s.community_id = p_community_id and s.calgary_day = v_day
    -- strictly newer: a change in the same instant (same transaction time) must rebuild
    and s.built_at > coalesce(residency.changed_at(p_community_id), '-infinity'::timestamptz);
  if v_state is null then
    v_state := gamecore.refresh_snapshot(p_community_id, p_now);
  end if;

  select * into v_today from gamecore.day_stats(p_community_id, v_day);

  if p_uid is not null then
    select * into v_play from residency.play_on(p_uid, v_day);
    v_mine := v_play.community_id is not distinct from p_community_id;
    v_me := jsonb_build_object(
      'house_slot', (select l.slot from gamecore.house_lots l where l.community_id = p_community_id and l.user_id = p_uid),
      'member', v_mine,
      'visitor', v_mine and coalesce(v_play.visitor, false),
      'visitor_help_left', case when v_mine and v_play.visitor then gamecore.visitor_help_left(p_community_id, v_day) else null end,
      'energy_max', gamecore.energy_per_day(),
      'energy_left', gamecore.energy_per_day() - gamecore.energy_used(p_uid, v_day)
    );
  end if;

  return gamecore.day_info(v_day) || (v_state - 'streak_before_today') || jsonb_build_object(
    'streak', jsonb_build_object(
      'days', (v_state ->> 'streak_before_today')::integer + case when v_today.attended then 1 else 0 end,
      'today', jsonb_build_object(
        'acted', v_today.acted,
        'active_residents', v_today.active_residents,
        'needed', greatest(1, ceil(v_today.active_residents / 2.0))::integer,
        'attended', v_today.attended
      )
    ),
    'today_actions', gamecore.today_actions(p_community_id, v_day),
    'me', v_me
  );
end;
$$;

revoke all on all functions in schema gamecore from public, anon, authenticated;

comment on function public.gamecore_get_me() is
  'My community (where I play) and whether I am a Visitor there (with the visitor help left today), and my energy for the current Calgary day.';
comment on function public.gamecore_submit_actions(jsonb) is
  'Submit actions [{id, project_id}] (idempotent by id) in my community. Visitors count like residents within the daily visitor help limit (reason visitor_limit). Returns per-action status, visitor, visitor help left and energy left.';
comment on function public.gamecore_get_community_state(uuid) is
  'Community state on the current Calgary day: build map, constructions, land, development level, Vitality, streak, changes, today''s actions for the replay, and me (energy, member, visitor and visitor help left, my house slot).';
