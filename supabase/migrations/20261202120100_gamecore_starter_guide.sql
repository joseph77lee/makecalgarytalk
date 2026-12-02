-- Module: gamecore — the starter guide (requirement.md v1.57 §5.3, §7.3): the community state's
-- "me" tells whether I checked in at the Welcome sign today and whether I ever helped a community
-- other than the one I played in that day (the guide's ✓ and the starter hints).

-- Help given in a community other than my own on that day (moving there later does not undo it).
create function gamecore.helped_elsewhere(p_uid uuid)
returns boolean
language sql stable set search_path = ''
as $$
  select exists (
    select 1 from gamecore.actions a
    where a.user_id = p_uid
      and a.community_id is distinct from (select pl.community_id from residency.play_on(p_uid, a.calgary_day) pl)
  )
$$;
revoke all on function gamecore.helped_elsewhere(uuid) from public, anon, authenticated;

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
      -- the Welcome sign tutorial (v1.55 §7.6d): the project my first 3 helps go to, while some are left
      'tutorial_project', case when v_mine and gamecore.tutorial_used(p_uid) < 3 then (
          select jsonb_build_object('id', p.id, 'building_key', p.building_key, 'title', b.name,
                                    'required', 3, 'progress', gamecore.tutorial_used(p_uid))
          from gamecore.projects p join gamecore.building_types b on b.key = p.building_key
          where p.community_id = p_community_id and b.track = 'root'
          order by p.level desc limit 1)
        else null end,
      -- the day of my tutorial: no "Since yesterday" panel (its news happened in front of me, §5.1)
      'tutorial_done_today', v_mine and gamecore.tutorial_done_on(p_uid) is not distinct from v_day,
      'linked', gamecore.linked(p_uid),
      'founding', p_uid in (select gamecore.hall_founders(p_community_id, v_day)),
      -- the starter guide (v1.57 §5.3, §7.3)
      'attended_today', exists (select 1 from gamecore.attendance t where t.user_id = p_uid and t.calgary_day = v_day),
      'helped_elsewhere', gamecore.helped_elsewhere(p_uid)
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
    -- every construction with today's helps so far (live; the snapshot is cached), so a place full
    -- today shows "Done for today" (v1.55 §7.6)
    'projects', coalesce((
      select jsonb_agg(p.value || jsonb_build_object('today',
               (select count(*) from gamecore.actions a where a.project_id = (p.value ->> 'id')::uuid and a.calgary_day = v_day))
             order by p.ordinality)
      from jsonb_array_elements(v_state -> 'projects') with ordinality p), '[]'::jsonb),
    'me', v_me
  );
end;
$$;

