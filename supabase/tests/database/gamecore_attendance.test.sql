-- Module: gamecore — attendance at the Welcome sign and the monthly leaderboard (v1.55 §7.6d).
--
-- Calgary days (UTC-6 year-round): noon is 18:00Z. Day 0 = 2026-12-29, so the month turns soon.
begin;
select plan(25);

delete from gamecore.attendance;
delete from gamecore.actions;
delete from gamecore.projects;
delete from gamecore.building_openings;
delete from gamecore.community_snapshots;
delete from residency.home_choices;
delete from residency.verifications;
delete from residency.moves;
delete from residency.check_ins;
delete from residency.check_days;

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000000000a01', 'att1@test.local'),
  ('00000000-0000-4000-8000-000000000a02', 'att2@test.local'),
  ('00000000-0000-4000-8000-000000000a03', 'att3@test.local');

create function pg_temp.u(n integer) returns uuid language sql as $$ select ('00000000-0000-4000-8000-000000000a0' || n)::uuid $$;
create function pg_temp.c(code text) returns uuid language sql as $$ select gamecore.community_id_by_code('calgary', code) $$;
create function pg_temp.at(day date) returns timestamptz language sql as $$ select (day::text || 'T18:00:00Z')::timestamptz $$;
create function pg_temp.d(n integer) returns date language sql as $$ select '2026-12-29'::date + n $$;
create function pg_temp.check_in(who integer, n integer) returns jsonb language sql as $$ select gamecore.check_in_attendance_at(pg_temp.u(who), pg_temp.at(pg_temp.d(n))) $$;
create function pg_temp.board(who integer, n integer) returns jsonb language sql as $$ select gamecore.attendance_board_at(pg_temp.c('GLA'), pg_temp.u(who), pg_temp.at(pg_temp.d(n))) $$;
-- the 3 Welcome sign tutorial helps of a player in Glamorgan
create function pg_temp.tutorial(who integer, n integer) returns jsonb language sql as $$
  select gamecore.ensure_tree(pg_temp.c('GLA'), pg_temp.d(n));
  select gamecore.submit_actions_at(pg_temp.u(who),
    (select jsonb_agg(jsonb_build_object('id', gen_random_uuid(), 'project_id', p.id)) from gamecore.projects p, generate_series(1, 3)
     where p.community_id = pg_temp.c('GLA') and p.building_key = 'welcome-sign'),
    pg_temp.at(pg_temp.d(n)))
$$;

select identity.save_profile_at(pg_temp.u(1), 'Maple Moose', 0, now());
select identity.save_profile_at(pg_temp.u(2), 'Aspen Owl', 1, now());
select identity.save_profile_at(pg_temp.u(3), 'Birch Fox', 2, now());

-- Who can check in ---------------------------------------------------------------------------------
select is(pg_temp.check_in(1, 0) ->> 'result', 'no_community', 'no community picked yet');
select residency.choose_community_at(pg_temp.u(n), pg_temp.c('GLA'), pg_temp.at(pg_temp.d(0))) from generate_series(1, 3) n;
select is(pg_temp.check_in(1, 0) ->> 'result', 'not_yet', 'not before the Welcome sign tutorial');
select gamecore.ensure_tree(pg_temp.c('GLA'), pg_temp.d(0));
select is((gamecore.community_state_at(pg_temp.c('GLA'), pg_temp.at(pg_temp.d(0)), pg_temp.u(1)) -> 'me' -> 'tutorial_project') - 'id',
  '{"building_key": "welcome-sign", "title": "Welcome sign", "required": 3, "progress": 0}'::jsonb, 'my community''s state carries the tutorial project');
select pg_temp.tutorial(1, 0);
select is(gamecore.community_state_at(pg_temp.c('GLA'), pg_temp.at(pg_temp.d(0)), pg_temp.u(1)) -> 'me' -> 'tutorial_project', 'null'::jsonb, 'gone once the tutorial is done');
select is(pg_temp.check_in(1, 0) ->> 'result', 'not_yet', 'not on the tutorial day: from the next day');
select is((pg_temp.board(1, 0) -> 'me' ->> 'can_attend')::boolean, false, 'the board knows it');
select is(pg_temp.check_in(1, 1) ->> 'result', 'checked_in', 'the day after the tutorial: checked in');
select is(pg_temp.check_in(1, 1) ->> 'result', 'already', 'once per Calgary day');
select is((select count(*)::int from gamecore.attendance where user_id = pg_temp.u(1)), 1, 'one row for the day');
select is((gamecore.me_at(pg_temp.u(1), pg_temp.at(pg_temp.d(1))) ->> 'energy_left')::int, 3, 'attendance uses no energy');

-- The month's board: ties share a rank, listed by nickname ------------------------------------------
select pg_temp.tutorial(2, 0);
select pg_temp.check_in(2, 1);
select pg_temp.check_in(1, 2);
select pg_temp.check_in(2, 2);
select is(pg_temp.board(1, 2) -> 'top',
  '[{"rank": 1, "nickname": "Aspen Owl", "days": 2, "me": false}, {"rank": 1, "nickname": "Maple Moose", "days": 2, "me": true}]'::jsonb,
  'equal days share a rank and are listed by nickname, never by who came first');
select is((pg_temp.board(1, 2) -> 'me') - 'can_attend', '{"days": 2, "rank": 1, "attended_today": true}'::jsonb, 'my days, rank and today');
select is(pg_temp.board(1, 2) ->> 'month', '2026-12', 'the Calgary month');
select is(pg_temp.board(1, 2) -> 'last_month_top', 'null'::jsonb, 'no last month''s top after the first week');
select pg_temp.tutorial(3, 2);
select is(pg_temp.board(3, 2) -> 'me' ->> 'rank', null, 'a player with no attendance this month has no rank');
select ok((pg_temp.board(3, 2) - 'next_day_start')::text !~ '[0-9]{2}:[0-9]{2}', 'no times of day on the board (day-level only)');

-- A new month: the board resets; the first 7 days show last month's top 3 ---------------------------
select is(pg_temp.board(1, 4) -> 'top', '[]'::jsonb, 'January starts empty');
select is(pg_temp.board(1, 4) -> 'last_month_top',
  '[{"rank": 1, "nickname": "Aspen Owl", "days": 2}, {"rank": 1, "nickname": "Maple Moose", "days": 2}]'::jsonb,
  'in the first 7 days, last month''s top 3');
select is(pg_temp.check_in(1, 4) ->> 'result', 'checked_in', 'checking in on January 2');
select is(pg_temp.board(1, 4) -> 'me' ->> 'days', '1', 'January counts from 1');
select is(pg_temp.board(1, 11) -> 'last_month_top', 'null'::jsonb, 'after the first week, no last month''s top');

-- Operator setting: Verified Residents only --------------------------------------------------------
select residency.add_verified_resident_at(pg_temp.u(2), pg_temp.c('GLA'), pg_temp.at(pg_temp.d(3)));
select pg_temp.check_in(2, 4);
update gamecore.settings set value = 1 where key = 'leaderboard_verified_only';
select is(jsonb_path_query_array(pg_temp.board(1, 4), '$.top[*].nickname'), '["Aspen Owl"]'::jsonb, 'verified only: Visitors leave the board');
update gamecore.settings set value = 0 where key = 'leaderboard_verified_only';

-- Database guarantees and API -------------------------------------------------------------------------
select throws_ok($$ update gamecore.attendance set calgary_day = calgary_day + 1 $$, '42501', 'gamecore.attendance is append-only', 'attendance is append-only');
create temp table gla as select gamecore.community_id_by_code('calgary', 'GLA') as id;
grant select on gla to anon;
set local role anon;
select is(jsonb_typeof(public.gamecore_attendance_board((select id from gla)) -> 'top'), 'array', 'anyone can see the board');
select throws_ok($$ select public.gamecore_check_in_attendance() $$, '42501', null, 'anon cannot check in');
reset role;

select * from finish();
rollback;
