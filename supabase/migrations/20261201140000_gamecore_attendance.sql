-- Module: gamecore — attendance at the Welcome sign and the monthly leaderboard
-- (requirement.md v1.55 §7.6d).
--
-- From the day after a player's Welcome sign tutorial, tapping the Welcome sign of my community
-- checks in for the day: once per Calgary day, no energy. The leaderboard shows the top 10 by
-- attendance days in the current Calgary month (+ my rank); it resets on the 1st; during the first
-- 7 days of a month it also shows last month's top 3. Ties share a rank and are listed by nickname,
-- never by who checked in first (day-level only, no times or order of the day). Open to everyone,
-- Visitors included; the operator setting `leaderboard_verified_only` limits it to Verified
-- Residents of the community. Rows are append-only (one per player per day).

create table gamecore.attendance (
  user_id uuid not null references auth.users (id) on delete cascade,
  community_id uuid not null references gamecore.communities (id),
  calgary_day date not null,
  primary key (user_id, calgary_day)
);
create index attendance_community_day_idx on gamecore.attendance (community_id, calgary_day);
alter table gamecore.attendance enable row level security;
revoke all on gamecore.attendance from public, anon, authenticated;

create function gamecore.attendance_append_only()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  raise exception 'gamecore.attendance is append-only' using errcode = '42501';
end;
$$;
create trigger attendance_no_update before update on gamecore.attendance
  for each row execute function gamecore.attendance_append_only();

insert into gamecore.settings (key, value, note) values
  ('leaderboard_verified_only', 0, 'Attendance leaderboard (v1.55 §7.6d): 0 = everyone, Visitors included; 1 = Verified Residents of the community only (announce it in the newspaper)')
on conflict (key) do nothing;

-- The Calgary day a player finished their Welcome sign tutorial (their 3rd tutorial help), or null.
create function gamecore.tutorial_done_on(p_uid uuid)
returns date
language sql stable set search_path = ''
as $$
  select max(a.calgary_day) from gamecore.actions a
  where a.user_id = p_uid and a.energy_slot >= 4
  having count(*) >= 3
$$;

-- Whether the player can check in today: a community picked, the tutorial done before today.
create function gamecore.can_attend(p_uid uuid, p_day date)
returns boolean
language sql stable set search_path = ''
as $$
  select (select p.community_id from residency.play_on(p_uid, p_day) p) is not null
     and coalesce(gamecore.tutorial_done_on(p_uid) < p_day, false)
$$;

-- The leaderboard of one community for a month: everyone with at least one attendance day there,
-- ranked by days (ties share a rank, listed by nickname).
create function gamecore.attendance_ranks(p_community_id uuid, p_month date, p_day date)
returns table (user_id uuid, nickname text, days integer, rank integer)
language sql stable set search_path = ''
as $$
  with counted as (
    select a.user_id, count(*)::integer as days
    from gamecore.attendance a
    where a.community_id = p_community_id
      and a.calgary_day >= p_month and a.calgary_day < (p_month + interval '1 month')::date
      and (coalesce((select s.value from gamecore.settings s where s.key = 'leaderboard_verified_only'), 0) = 0
           or residency.community_on(a.user_id, p_day) is not distinct from p_community_id)
    group by a.user_id
  )
  select c.user_id, coalesce(identity.nickname(c.user_id), 'Neighbour') as nickname, c.days,
         (rank() over (order by c.days desc))::integer as rank
  from counted c
  order by c.days desc, coalesce(identity.nickname(c.user_id), 'Neighbour'), c.user_id
$$;

-- The board shown from a community's Welcome sign (§7.6d).
create function gamecore.attendance_board_at(p_community_id uuid, p_uid uuid, p_now timestamptz)
returns jsonb
language plpgsql stable set search_path = ''
as $$
declare
  v_day date := common.calgary_day(p_now);
  v_month date := date_trunc('month', v_day)::date;
  v_me record;
begin
  if not exists (select 1 from gamecore.communities c where c.id = p_community_id) then
    raise exception 'community not found' using errcode = 'P0002';
  end if;
  select r.days, r.rank into v_me from gamecore.attendance_ranks(p_community_id, v_month, v_day) r where r.user_id = p_uid;
  return gamecore.day_info(v_day) || jsonb_build_object(
    'month', to_char(v_month, 'YYYY-MM'),
    'verified_only', coalesce((select s.value from gamecore.settings s where s.key = 'leaderboard_verified_only'), 0) = 1,
    'top', coalesce((select jsonb_agg(jsonb_build_object('rank', r.rank, 'nickname', r.nickname, 'days', r.days, 'me', r.user_id is not distinct from p_uid))
                     from (select * from gamecore.attendance_ranks(p_community_id, v_month, v_day) limit 10) r), '[]'::jsonb),
    'last_month_top', case when extract(day from v_day) <= 7 then
        coalesce((select jsonb_agg(jsonb_build_object('rank', r.rank, 'nickname', r.nickname, 'days', r.days))
                  from (select * from gamecore.attendance_ranks(p_community_id, (v_month - interval '1 month')::date, v_day) where rank <= 3 limit 3) r), '[]'::jsonb)
      else null end,
    'me', case when p_uid is null then null else jsonb_build_object(
      'days', coalesce(v_me.days, 0),
      'rank', v_me.rank,
      'attended_today', exists (select 1 from gamecore.attendance a where a.user_id = p_uid and a.calgary_day = v_day),
      'can_attend', gamecore.can_attend(p_uid, v_day)
                    and (select p.community_id from residency.play_on(p_uid, v_day) p) is not distinct from p_community_id
    ) end
  );
end;
$$;

-- Check in at my community's Welcome sign. Returns {result: checked_in | already | not_yet |
-- no_community, ...board of my community}.
create function gamecore.check_in_attendance_at(p_uid uuid, p_now timestamptz)
returns jsonb
language plpgsql set search_path = ''
as $$
declare
  v_day date := common.calgary_day(p_now);
  v_home uuid;
  v_result text;
begin
  if p_uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  select p.community_id into v_home from residency.play_on(p_uid, v_day) p;
  if v_home is null then
    return jsonb_build_object('result', 'no_community');
  end if;
  if not gamecore.can_attend(p_uid, v_day) then
    v_result := 'not_yet';
  else
    insert into gamecore.attendance (user_id, community_id, calgary_day) values (p_uid, v_home, v_day)
    on conflict (user_id, calgary_day) do nothing;
    v_result := case when found then 'checked_in' else 'already' end;
  end if;
  return jsonb_build_object('result', v_result) || gamecore.attendance_board_at(v_home, p_uid, p_now);
end;
$$;

revoke all on function gamecore.tutorial_done_on(uuid) from public, anon, authenticated;
revoke all on function gamecore.can_attend(uuid, date) from public, anon, authenticated;
revoke all on function gamecore.attendance_ranks(uuid, date, date) from public, anon, authenticated;
revoke all on function gamecore.attendance_board_at(uuid, uuid, timestamptz) from public, anon, authenticated;
revoke all on function gamecore.check_in_attendance_at(uuid, timestamptz) from public, anon, authenticated;

-- API -------------------------------------------------------------------------------------------

create function public.gamecore_attendance_board(p_community_id uuid)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select gamecore.attendance_board_at(p_community_id, auth.uid(), now())
$$;
revoke all on function public.gamecore_attendance_board(uuid) from public;
grant execute on function public.gamecore_attendance_board(uuid) to anon, authenticated;
comment on function public.gamecore_attendance_board(uuid) is
  'Attendance leaderboard of a community for the current Calgary month (v1.55 §7.6d): top 10 by days, ties by nickname, my rank; last month''s top 3 in the first 7 days. Day-level only.';

create function public.gamecore_check_in_attendance()
returns jsonb
language sql security definer set search_path = ''
as $$
  select gamecore.check_in_attendance_at(auth.uid(), now())
$$;
revoke all on function public.gamecore_check_in_attendance() from public, anon;
grant execute on function public.gamecore_check_in_attendance() to authenticated;
comment on function public.gamecore_check_in_attendance() is
  'Check in at my community''s Welcome sign (v1.55 §7.6d): once per Calgary day, no energy, from the day after the Welcome sign tutorial.';
