-- Module: residency — my community chosen by the player (requirement.md v1.54 §5.1, §6.2–§6.4).
--
--   * My community: the community the player picked (search, World Map or "near me"). For a
--     Verified Resident who is not moving it is their community; during a move it is the new
--     community they picked. It is a home setting: where the game opens, where daily help goes
--     and where verification counts. Recorded append-only in residency.home_choices.
--   * Two roles: Visitor (not a Verified Resident of that community, including a player who picked
--     it but is not verified yet) and Verified Resident. Visitors help build at once (gamecore
--     counts it like a resident's, within the daily visitor help limit); nothing is pending.
--   * Verification counts only check-ins from my community since it became my community (and
--     since the move started): 3 different Calgary days within 7.
--   * A check from another community is recorded (day level, so starting there today counts the
--     check as day 1) but answers `other_community`: the player decides whether to switch.
--   * "Change my community" replaces "I moved": instant before verification; for a Verified
--     Resident it starts a move (cooldown and free correction unchanged); picking the old
--     community during a move cancels it.
--
-- The candidate-community rule is gone. Old pending actions (local data only) still use
-- residency.applied_on.

create table residency.home_choices (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  community_id uuid not null references gamecore.communities (id),
  chosen_on date not null,
  created_at timestamptz not null default now()
);
alter table residency.home_choices enable row level security;
create index home_choices_user_idx on residency.home_choices (user_id, chosen_on, id);
revoke all on residency.home_choices from public, anon, authenticated;

create function residency.home_choices_append_only()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  raise exception 'residency.home_choices is append-only' using errcode = '42501';
end;
$$;
create trigger home_choices_no_update
before update on residency.home_choices
for each row execute function residency.home_choices_append_only();

-- Lookups -----------------------------------------------------------------------------------

-- The latest community the player picked on or before a day (from p_from on), or no row.
create function residency.choice_on(p_uid uuid, p_day date, p_from date default null)
returns setof residency.home_choices
language sql stable set search_path = ''
as $$
  select h.* from residency.home_choices h
  where h.user_id = p_uid and h.chosen_on <= p_day and (p_from is null or h.chosen_on >= p_from)
  order by h.chosen_on desc, h.id desc
  limit 1
$$;

-- My community on a day: (community, since, visitor). Verified and not moving → their community
-- (since the verification day, not a visitor); moving → the community picked since the move
-- started (a visitor there); not verified → the latest pick (a visitor). No row = none yet.
create function residency.my_community_on(p_uid uuid, p_day date)
returns table (community_id uuid, since date, visitor boolean)
language plpgsql stable set search_path = ''
as $$
declare
  v_resident record;
  v_move residency.moves;
  v_choice residency.home_choices;
begin
  select * into v_resident from residency.resident_on(p_uid, p_day);
  select * into v_move from residency.move_on(p_uid, p_day);
  if v_resident.community_id is not null and v_move.id is null then
    return query select v_resident.community_id, v_resident.verified_on, false;
    return;
  end if;
  select * into v_choice from residency.choice_on(p_uid, p_day, v_move.started_on);
  if v_choice.id is not null then
    return query select v_choice.community_id, greatest(v_choice.chosen_on, v_move.started_on), true;
  elsif v_resident.community_id is not null then
    -- A move without a pick (made before v1.54): still playing in the old community.
    return query select v_resident.community_id, v_resident.verified_on, false;
  end if;
end;
$$;

-- Verification days so far in my community (window ending on p_day, from `since` on).
create function residency.verification_days_on(p_uid uuid, p_day date)
returns table (community_id uuid, days integer, checked_today boolean)
language sql stable set search_path = ''
as $$
  select m.community_id,
         (select count(*)::integer from residency.check_ins c
          where c.user_id = p_uid and c.community_id = m.community_id
            and c.calgary_day between greatest(p_day - residency.window_days() + 1, m.since) and p_day),
         exists (select 1 from residency.check_ins c
                 where c.user_id = p_uid and c.community_id = m.community_id and c.calgary_day = p_day)
  from residency.my_community_on(p_uid, p_day) m
  where m.visitor
$$;

-- Interface for gamecore and questions: the community a player plays in (my community) and
-- whether they are a Visitor there. Replaces the (community, pending) version.
drop function residency.play_on(uuid, date);
create function residency.play_on(p_uid uuid, p_day date)
returns table (community_id uuid, visitor boolean)
language sql stable set search_path = ''
as $$
  select m.community_id, m.visitor from residency.my_community_on(p_uid, p_day) m
$$;

drop function residency.candidate_on(uuid, date);

-- Status -----------------------------------------------------------------------------------

create or replace function residency.status_at(p_uid uuid, p_now timestamptz)
returns jsonb
language plpgsql stable set search_path = ''
as $$
declare
  v_day date := common.calgary_day(p_now);
  v_resident record;
  v_move residency.moves;
  v_my record;
  v_days record;
  v_checks integer;
begin
  select * into v_resident from residency.resident_on(p_uid, v_day);
  select * into v_move from residency.move_on(p_uid, v_day);
  select * into v_my from residency.my_community_on(p_uid, v_day);
  select * into v_days from residency.verification_days_on(p_uid, v_day);
  select d.checks into v_checks from residency.check_days d where d.user_id = p_uid and d.calgary_day = v_day;

  return jsonb_build_object(
    'calgary_day', v_day,
    'status', case when v_resident.community_id is null then
                     case when v_my.community_id is null then 'new' else 'verifying' end
                   when v_move.id is not null then 'moving'
                   else 'verified' end,
    -- The community I am a Verified Resident of (kept during a move).
    'community', case when v_resident.community_id is null then null
                      else residency.community_json(v_resident.community_id) || jsonb_build_object('verified_on', v_resident.verified_on) end,
    -- My community: where the game opens and my help goes; days toward verification while a visitor.
    'my_community', case when v_my.community_id is null then null
                         else residency.community_json(v_my.community_id) || jsonb_build_object(
                           'since', v_my.since,
                           'visitor', v_my.visitor,
                           'days', v_days.days,
                           'needed', residency.days_to_verify(),
                           'checked_today', v_days.checked_today) end,
    'play_community', residency.community_json(v_my.community_id),
    'visitor', coalesce(v_my.visitor, false),
    'move', case when v_move.id is null then null
                 else jsonb_build_object('started_on', v_move.started_on,
                                         'last_day', v_move.started_on + residency.move_days() - 1,
                                         'free_correction', v_move.free_correction) end,
    'can_move', residency.can_move_at(p_uid, v_day),
    'checks_left', greatest(0, residency.max_checks_per_day() - coalesce(v_checks, 0))
  );
end;
$$;

-- Actions ----------------------------------------------------------------------------------

-- Location check. p_lat/p_lon are used only to find the community and are then forgotten:
-- they are never written to a table, a log or the result.
-- result: found (no community picked yet: a suggestion) | counted | verified | other_community |
--         current_community (moving, back in the old one) | not_needed (verified: a suggestion
--         only) | limit | inaccurate | no_community
create or replace function residency.check_location_at(p_uid uuid, p_lat double precision, p_lon double precision,
                                                       p_accuracy double precision, p_now timestamptz)
returns jsonb
language plpgsql set search_path = ''
as $$
declare
  v_day date := common.calgary_day(p_now);
  v_resident record;
  v_move residency.moves;
  v_my record;
  v_checks integer;
  v_community uuid;
  v_days record;
  v_result text;
begin
  if p_uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  if p_lat is null or p_lon is null or not (p_lat between -90 and 90) or not (p_lon between -180 and 180)
     or (p_accuracy is not null and not (p_accuracy between 0 and 1e7)) then
    raise exception 'invalid location' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('residency.user:' || p_uid::text, 0));
  select * into v_resident from residency.resident_on(p_uid, v_day);
  select * into v_move from residency.move_on(p_uid, v_day);
  select * into v_my from residency.my_community_on(p_uid, v_day);

  -- Every check counts toward the daily limit (suggestions too, so the map cannot be probed).
  insert into residency.check_days (user_id, calgary_day, checks) values (p_uid, v_day, 1)
  on conflict (user_id, calgary_day) do update set checks = residency.check_days.checks + 1
  returning checks into v_checks;

  if v_checks > residency.max_checks_per_day() then
    v_result := 'limit';
  elsif p_accuracy is null or p_accuracy > residency.max_accuracy_m() then
    v_result := 'inaccurate';
  else
    v_community := residency.community_at_point(p_lat, p_lon);
    -- The coordinates are not used after this line.
    if v_community is null then
      v_result := 'no_community';
    elsif v_resident.community_id is not null and v_move.id is null then
      v_result := 'not_needed';
    elsif v_move.id is not null and v_community = v_resident.community_id then
      v_result := 'current_community';
    else
      insert into residency.check_ins (user_id, community_id, calgary_day) values (p_uid, v_community, v_day)
      on conflict (user_id, community_id, calgary_day) do update set latest = nextval('residency.check_in_order');
      if v_my.community_id is null then
        v_result := 'found';
      elsif v_community <> v_my.community_id then
        v_result := 'other_community';
      else
        select * into v_days from residency.verification_days_on(p_uid, v_day);
        if v_days.days >= residency.days_to_verify() then
          perform residency.record_verification(p_uid, v_community, v_day, p_now);
          if v_move.id is not null then
            update residency.moves set outcome = 'completed', ended_on = v_day, changed_at = p_now where id = v_move.id;
          end if;
          v_result := 'verified';
        else
          v_result := 'counted';
        end if;
      end if;
    end if;
  end if;

  return jsonb_build_object('result', v_result, 'checked_community', residency.community_json(v_community))
         || residency.status_at(p_uid, p_now);
end;
$$;

-- "Change my community" (also the first pick). Returns {ok: true, ...status} or
-- {ok: false, problem: not_residential|cooldown, ...status}.
create function residency.choose_community_at(p_uid uuid, p_community_id uuid, p_now timestamptz)
returns jsonb
language plpgsql set search_path = ''
as $$
declare
  v_day date := common.calgary_day(p_now);
  v_resident record;
  v_move residency.moves;
  v_my record;
  v_can jsonb;
begin
  if p_uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  if not exists (select 1 from residency.boundaries b where b.community_id = p_community_id) then
    return jsonb_build_object('ok', false, 'problem', 'not_residential') || residency.status_at(p_uid, p_now);
  end if;

  perform pg_advisory_xact_lock(hashtextextended('residency.user:' || p_uid::text, 0));
  select * into v_resident from residency.resident_on(p_uid, v_day);
  select * into v_move from residency.move_on(p_uid, v_day);
  select * into v_my from residency.my_community_on(p_uid, v_day);

  if v_my.community_id is not distinct from p_community_id then
    return jsonb_build_object('ok', true) || residency.status_at(p_uid, p_now);
  end if;

  if v_move.id is not null and p_community_id = v_resident.community_id then
    -- Back to the old community: the move is cancelled (nothing lost, no cooldown used).
    update residency.moves set outcome = 'cancelled', ended_on = v_day, changed_at = p_now where id = v_move.id;
    return jsonb_build_object('ok', true) || residency.status_at(p_uid, p_now);
  end if;

  if v_resident.community_id is not null and v_move.id is null then
    v_can := residency.can_move_at(p_uid, v_day);
    if not (v_can ->> 'allowed')::boolean then
      return jsonb_build_object('ok', false, 'problem', v_can ->> 'reason') || residency.status_at(p_uid, p_now);
    end if;
    -- Close a move that was cancelled automatically (left open for 7 days).
    update residency.moves m set outcome = 'cancelled', ended_on = m.started_on + residency.move_days(), changed_at = p_now
    where m.user_id = p_uid and m.outcome is null and m.started_on + residency.move_days() <= v_day;
    insert into residency.moves (user_id, from_community_id, started_on, free_correction, changed_at)
    values (p_uid, v_resident.community_id, v_day, (v_can ->> 'free_correction')::boolean, p_now);
  end if;

  insert into residency.home_choices (user_id, community_id, chosen_on, created_at)
  values (p_uid, p_community_id, v_day, p_now);
  return jsonb_build_object('ok', true) || residency.status_at(p_uid, p_now);
end;
$$;

drop function public.residency_start_move();
drop function residency.start_move_at(uuid, timestamptz);

revoke all on all functions in schema residency from public, anon, authenticated;

-- Public RPC --------------------------------------------------------------------------------

create function public.residency_choose_community(p_community_id uuid)
returns jsonb
language sql volatile security definer set search_path = ''
as $$
  select residency.choose_community_at(auth.uid(), p_community_id, now())
$$;
comment on function public.residency_choose_community(uuid) is
  'Pick my community, or change it: instant before verification; for a Verified Resident it starts a move (picking the old community again cancels it). {ok: false, problem: not_residential|cooldown} when not allowed; plus my status.';
revoke all on function public.residency_choose_community(uuid) from public;
grant execute on function public.residency_choose_community(uuid) to authenticated;

comment on function public.residency_get_status() is
  'My residency: status (new|verifying|verified|moving), the community I am verified in, my community (where I play; visitor flag and verification days), move in progress, whether I can move, checks left today.';
comment on function public.residency_check_location(double precision, double precision, double precision) is
  'Location check (accuracy in metres). The server finds the community and forgets the coordinates. result: found|counted|verified|other_community|current_community|not_needed|limit|inaccurate|no_community, plus my status.';
