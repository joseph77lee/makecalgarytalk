-- Module: gamecore — who helps where, the Welcome sign tutorial, Founding Residents
-- (requirement.md v1.55 §6.3, §7.6, §7.6d, §8).
--
-- * Help goes to any community's island: the Welcome sign and the 5 starter steps take anyone's
--   help; the Community Hall only Verified Residents of that community with a linked account
--   (Google or email); every other step only Verified Residents of that community.
-- * The daily visitor help limit is removed (what Visitors can reach is small now).
-- * A construction already full today takes no more help (the energy is kept).
-- * The Welcome sign tutorial: a player's first 3 helps on the Welcome sign of their community
--   are their tutorial. They use tutorial slots 4–6 (not the 3 daily energy), so a first day has 6,
--   and are accepted even when the sign already stands (it rises for them). Once per account.
-- * Founding Resident: everyone who helped build their community's Community Hall, once built.

-- Tutorial helps use energy slots 4–6.
alter table gamecore.actions drop constraint actions_energy_slot_check;
alter table gamecore.actions add constraint actions_energy_slot_check check (energy_slot between 1 and 6);

-- Daily energy spent: the 3 daily slots only (tutorial helps are free).
create or replace function gamecore.energy_used(p_uid uuid, p_day date)
returns integer
language sql stable set search_path = ''
as $$
  select count(*)::integer from gamecore.actions a where a.user_id = p_uid and a.calgary_day = p_day and a.energy_slot <= 3
$$;

-- Tutorial helps a player has given (ever; at most 3).
create function gamecore.tutorial_used(p_uid uuid)
returns integer
language sql stable set search_path = ''
as $$
  select count(*)::integer from gamecore.actions a where a.user_id = p_uid and a.energy_slot >= 4
$$;

-- Whether the player linked an account (Google or email), i.e. is no longer anonymous (§6.1).
create function gamecore.linked(p_uid uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce((select not coalesce(u.is_anonymous, false) from auth.users u where u.id = p_uid), false)
$$;
revoke all on function gamecore.linked(uuid) from public, anon, authenticated;

-- Everything a project counts today and before (today's helps included), to refuse help on a
-- construction that is already full today.
create function gamecore.progress_with_today(p_project_id uuid, p_day date)
returns integer
language sql stable set search_path = ''
as $$
  select count(*)::integer from gamecore.actions a where a.project_id = p_project_id and a.calgary_day <= p_day
$$;

-- Users who helped build a community's Community Hall, once it is built (Founding Residents, §7.6).
create function gamecore.hall_founders(p_community_id uuid, p_day date)
returns setof uuid
language sql stable set search_path = ''
as $$
  select distinct a.user_id
  from gamecore.projects p
  join gamecore.actions a on a.project_id = p.id
  where p.community_id = p_community_id and p.building_key = 'community-hall'
    and gamecore.built_level(p_community_id, 'community-hall', p_day) > 0
$$;

-- Communities whose Community Hall this player helped build (their Founding Resident badges);
-- the badge comes as soon as the last help is in.
create function gamecore.founding_communities(p_uid uuid)
returns setof uuid
language sql stable set search_path = ''
as $$
  select distinct p.community_id
  from gamecore.actions a
  join gamecore.projects p on p.id = a.project_id
  where a.user_id = p_uid and p.building_key = 'community-hall'
    and (select count(*) from gamecore.actions x where x.project_id = p.id) >= p.required_actions
$$;

revoke all on function gamecore.tutorial_used(uuid) from public, anon, authenticated;
revoke all on function gamecore.progress_with_today(uuid, date) from public, anon, authenticated;
revoke all on function gamecore.hall_founders(uuid, date) from public, anon, authenticated;
revoke all on function gamecore.founding_communities(uuid) from public, anon, authenticated;

create or replace function gamecore.submit_actions_at(p_uid uuid, p_actions jsonb, p_now timestamptz)
returns jsonb
language plpgsql set search_path = ''
as $$
declare
  v_day date := common.calgary_day(p_now);
  v_max integer := gamecore.energy_per_day();
  v_home uuid;
  v_used integer;
  v_tutorial integer;
  v_results jsonb := '[]'::jsonb;
  v_entry jsonb;
  v_id uuid;
  v_project_id uuid;
  v_project gamecore.projects;
  v_step gamecore.building_types;
  v_existing gamecore.actions;
  v_inserted uuid;
  v_status text;
  v_reason text;
  v_resident boolean;
  v_is_tutorial boolean;
  v_slot integer;
  v_root_touched uuid[] := '{}';
  v_c uuid;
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

  select p.community_id into v_home from residency.play_on(p_uid, v_day) p;
  v_used := gamecore.energy_used(p_uid, v_day);
  v_tutorial := gamecore.tutorial_used(p_uid);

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
      elsif v_home is null then
        v_reason := 'not_member';
      else
        select p.* into v_project from gamecore.projects p where p.id = v_project_id;
        if not found then
          v_reason := 'project_not_found';
        else
          -- the project's community: its tree is brought up to date, one player at a time
          perform pg_advisory_xact_lock(hashtextextended('gamecore.help:' || v_project.community_id::text, 0));
          perform gamecore.ensure_tree(v_project.community_id, v_day);
          select b.* into v_step from gamecore.building_types b where b.key = v_project.building_key;
          v_resident := residency.community_on(p_uid, v_day) is not distinct from v_project.community_id;
          -- the tutorial: the first 3 helps on the Welcome sign of my community (§7.6d)
          v_is_tutorial := v_step.track = 'root' and v_project.community_id = v_home and v_tutorial < 3;

          if v_project.started_on > v_day then
            v_reason := 'project_not_active';
          elsif not v_is_tutorial and gamecore.counted_progress(v_project.id, v_day) >= v_project.required_actions then
            v_reason := 'project_not_active';
          elsif not v_is_tutorial and gamecore.progress_with_today(v_project.id, v_day) >= v_project.required_actions then
            v_reason := 'full_today';
          elsif v_step.track not in ('root') and not gamecore.is_starter(v_step.track, v_step.step) and not v_resident then
            v_reason := 'residents_only';
          elsif v_step.key = 'community-hall' and not gamecore.linked(p_uid) then
            v_reason := 'link_account';
          elsif not v_is_tutorial and v_used >= v_max then
            v_reason := 'no_energy';
          else
            v_slot := case when v_is_tutorial then 4 + v_tutorial else v_used + 1 end;
            insert into gamecore.actions (id, user_id, community_id, project_id, calgary_day, energy_slot, pending, visitor)
            values (v_id, p_uid, v_project.community_id, v_project.id, v_day, v_slot, false, not v_resident)
            on conflict (id) do nothing
            returning id into v_inserted;
            if v_inserted is null then
              v_reason := 'id_conflict';
            else
              if v_is_tutorial then
                v_tutorial := v_tutorial + 1;
              else
                v_used := v_used + 1;
              end if;
              v_status := 'accepted';
              if v_step.track = 'root' then
                v_root_touched := array_append(v_root_touched, v_project.community_id);
              end if;
            end if;
            v_inserted := null;
          end if;
        end if;
      end if;
    end if;

    v_results := v_results || jsonb_build_array(
      jsonb_strip_nulls(jsonb_build_object('id', v_entry -> 'id', 'status', v_status, 'reason', v_reason))
    );
  end loop;

  -- The Welcome sign stands at once (§7.6): open what it opens today and rebuild the community's
  -- snapshot, so the next read shows it.
  foreach v_c in array coalesce((select array_agg(distinct x) from unnest(v_root_touched) x), '{}'::uuid[]) loop
    perform gamecore.ensure_tree(v_c, v_day);
    perform gamecore.refresh_snapshot(v_c, p_now);
  end loop;

  return gamecore.day_info(v_day) || jsonb_build_object(
    'visitor', residency.community_on(p_uid, v_day) is distinct from v_home,
    'visitor_help_left', null,
    'energy_max', v_max,
    'energy_left', v_max - v_used,
    'tutorial_left', greatest(0, 3 - v_tutorial),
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
    'visitor_help_left', null,
    'energy_max', gamecore.energy_per_day(),
    'energy_left', gamecore.energy_per_day() - gamecore.energy_used(p_uid, v_day),
    'tutorial_left', greatest(0, 3 - gamecore.tutorial_used(p_uid)),
    'linked', gamecore.linked(p_uid)
  );
end;
$$;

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
      -- a Visitor here: not a Verified Resident of this community (help reaches the starter steps)
      'visitor', residency.community_on(p_uid, v_day) is distinct from p_community_id,
      'visitor_help_left', null,
      'energy_max', gamecore.energy_per_day(),
      'energy_left', gamecore.energy_per_day() - gamecore.energy_used(p_uid, v_day),
      'tutorial_left', case when v_mine then greatest(0, 3 - gamecore.tutorial_used(p_uid)) else 0 end,
      'linked', gamecore.linked(p_uid),
      'founding', p_uid in (select gamecore.hall_founders(p_community_id, v_day))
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

-- Founding Resident badges: the Community Halls a player helped build (invites lists the badges).
create or replace function invites.badges_at(p_uid uuid)
returns jsonb
language sql stable set search_path = ''
as $$
  with founded as (
    select jsonb_build_object('key', 'founding_resident', 'community', gamecore.community_name(f)) as b
    from gamecore.founding_communities(p_uid) f
  ), counts as (
    select
      (select count(*) from invites.acceptances a where a.inviter_id = p_uid and invites.rewarded(a.invitee_id))
        + case when invites.rewarded(p_uid) then 1 else 0 end as good,
      (select count(*) from invites.acceptances a where a.inviter_id = p_uid and invites.pioneered(a.invitee_id)) as pioneer
  )
  select coalesce((select jsonb_agg(b order by b ->> 'community') from founded), '[]'::jsonb)
         || case when c.good > 0 then jsonb_build_array(jsonb_build_object('key', 'good_neighbour', 'count', c.good)) else '[]'::jsonb end
         || case when c.pioneer > 0 then jsonb_build_array(jsonb_build_object('key', 'pioneer_sponsor', 'count', c.pioneer)) else '[]'::jsonb end
         || case when posts.thanks_received(p_uid) >= posts.reporter_thanks() then jsonb_build_array(jsonb_build_object('key', 'community_reporter')) else '[]'::jsonb end
  from counts c
$$;

-- The operator dashboard loses the visitor help section (the limit is gone, §21).
create or replace function admin.dashboard_at(p_uid uuid, p_days integer, p_now timestamptz)
returns jsonb
language plpgsql set search_path = ''
as $$
declare
  v_today date := common.calgary_day(p_now);
  v_days integer := least(greatest(coalesce(p_days, 28), 1), 120);
  v_from date := v_today - (v_days - 1);
begin
  if not admin.is_operator(p_uid) then
    raise exception 'operators only' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'today', v_today,
    'days', analytics.daily(v_from, v_today, v_today),
    'communities_7d', analytics.community_visits(v_today - 6, v_today, 20),
    'spikes', admin.verification_spikes(v_today - 13, v_today),
    'email_updates', identity.email_updates_count(),
    'visitor_reported', posts.visitor_reported(p_now)
  );
end;
$$;

-- The daily visitor help limit is removed (§6.3).
drop function gamecore.visitor_limit_days(date, date);
drop function gamecore.visitor_help_left(uuid, date);
drop function gamecore.visitor_help_used(uuid, date);
drop function gamecore.visitor_help_limit();
delete from gamecore.settings where key = 'visitor_help_limit';
