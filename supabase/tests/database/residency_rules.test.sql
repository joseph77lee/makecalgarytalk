-- Module: residency — my community picked by the player, location checks, 3-of-7-day
-- verification in my community, switching, who helps where (v1.55: no daily visitor help limit)
-- (gamecore), moving, privacy and permissions (requirement.md v1.54 §5.1, §6.2–§6.4).
--
-- Day N = date '2026-12-01' + N; its noon is 18:00Z (Alberta is UTC-6 year-round).
-- Points inside a community come from its boundary (ST_PointOnSurface).
begin;
select plan(120);

delete from residency.verifications;
delete from residency.moves;
delete from residency.home_choices;
delete from residency.check_ins;
delete from residency.check_days;
delete from gamecore.actions;
delete from gamecore.projects;
delete from gamecore.building_openings;
delete from gamecore.community_days;
delete from gamecore.community_snapshots;

insert into auth.users (id, email)
select ('00000000-0000-4000-8000-0000000001' || lpad(n::text, 2, '0'))::uuid, 'r' || n || '@test.local'
from generate_series(1, 30) n;

create function pg_temp.u(n integer) returns uuid language sql as $$
  select ('00000000-0000-4000-8000-0000000001' || lpad(n::text, 2, '0'))::uuid
$$;
create function pg_temp.c(code text) returns uuid language sql as $$
  select gamecore.community_id_by_code('calgary', code)
$$;
create function pg_temp.d(n integer) returns date language sql as $$ select date '2026-12-01' + n $$;
create function pg_temp.noon(n integer) returns timestamptz language sql as $$
  select (pg_temp.d(n)::timestamp + interval '18 hours') at time zone 'UTC'
$$;
create function pg_temp.pt(code text) returns extensions.geometry language sql as $$
  select extensions.st_pointonsurface(b.area) from residency.boundaries b where b.community_id = pg_temp.c(code)
$$;
create function pg_temp.check_at(who integer, code text, t timestamptz, acc double precision default 15) returns jsonb language sql as $$
  select residency.check_location_at(pg_temp.u(who), extensions.st_y(pg_temp.pt(code)), extensions.st_x(pg_temp.pt(code)), acc, t)
$$;
create function pg_temp.check(who integer, code text, n integer, acc double precision default 15) returns jsonb language sql as $$
  select pg_temp.check_at(who, code, pg_temp.noon(n), acc)
$$;
create function pg_temp.res(who integer, code text, n integer) returns text language sql as $$
  select pg_temp.check(who, code, n) ->> 'result'
$$;
create function pg_temp.pick_at(who integer, code text, t timestamptz) returns jsonb language sql as $$
  select residency.choose_community_at(pg_temp.u(who), pg_temp.c(code), t)
$$;
create function pg_temp.pick(who integer, code text, n integer) returns jsonb language sql as $$
  select pg_temp.pick_at(who, code, pg_temp.noon(n))
$$;
create function pg_temp.status(who integer, n integer) returns jsonb language sql as $$
  select residency.status_at(pg_temp.u(who), pg_temp.noon(n))
$$;
create function pg_temp.days(who integer, n integer) returns integer language sql as $$
  select (pg_temp.status(who, n) -> 'my_community' ->> 'days')::integer
$$;
create function pg_temp.counted(code text, n integer) returns uuid[] language sql as $$
  select coalesce(array_agg(r.user_id order by r.user_id), '{}') from residency.counted_residents_on(pg_temp.c(code), pg_temp.d(n)) r
$$;
create function pg_temp.sign(code text) returns uuid language sql as $$
  select id from gamecore.projects where community_id = pg_temp.c(code) and building_key = 'welcome-sign'
$$;
-- Submits n actions on a community's Welcome sign; returns the submit result.
create function pg_temp.help(who integer, code text, n integer, k integer default 1) returns jsonb language sql as $$
  select gamecore.submit_actions_at(pg_temp.u(who),
    (select jsonb_agg(jsonb_build_object('id', gen_random_uuid(), 'project_id', pg_temp.sign(code))) from generate_series(1, k)),
    pg_temp.noon(n))
$$;
create function pg_temp.reasons(r jsonb) returns text language sql as $$
  select string_agg(coalesce(e ->> 'reason', e ->> 'status'), ',') from jsonb_array_elements(r -> 'results') e
$$;

-- Location check (§6.2) -----------------------------------------------------------------
select throws_ok($$ select residency.check_location_at(pg_temp.u(1), 91, -114, 10, pg_temp.noon(0)) $$, '22023', null, 'latitude out of range is rejected');
select throws_ok($$ select residency.check_location_at(pg_temp.u(1), 'NaN', -114, 10, pg_temp.noon(0)) $$, '22023', null, 'NaN is rejected');
select is(residency.check_location_at(pg_temp.u(1), 49.2827, -123.1207, 15, pg_temp.noon(0)) ->> 'result', 'no_community', 'outside Calgary: no community');
select is(pg_temp.check(1, 'MAH', 0, 1500) ->> 'result', 'inaccurate', 'accuracy worse than 1 km is not counted');
select is(residency.check_location_at(pg_temp.u(1), 50.9, -113.93, null, pg_temp.noon(0)) ->> 'result', 'inaccurate', 'a check without accuracy is not counted');
select is(pg_temp.status(1, 0) ->> 'status', 'new', 'no community picked yet: new');
select is(pg_temp.status(1, 0) -> 'my_community', 'null'::jsonb, 'and no community');
select is((pg_temp.status(1, 0) ->> 'checks_left')::int, 17, 'every check today counts toward the limit (3 used)');

-- "Near me" before picking: a suggestion; starting there counts the check as day 1 (§5.1)
select is(pg_temp.res(1, 'MAH', 0), 'found', 'a check before picking a community is a suggestion');
select is(pg_temp.check(1, 'MAH', 0) -> 'checked_community' ->> 'name', 'Mahogany', 'it names the community the player is in');
select is(pg_temp.status(1, 0) ->> 'status', 'new', 'nothing is picked by checking');
select is(pg_temp.pick(1, 'MAH', 0) ->> 'ok', 'true', 'start with Mahogany');
select is(pg_temp.status(1, 0) ->> 'status', 'verifying', 'a Visitor of my community, verifying');
select is(pg_temp.status(1, 0) -> 'my_community' ->> 'name', 'Mahogany', 'my community');
select is(pg_temp.days(1, 0), 1, 'the near-me check counts as the first verification day');
select is((pg_temp.status(1, 0) ->> 'visitor')::boolean, true, 'a Visitor until verified');
select is(pg_temp.status(1, 0) -> 'play_community' ->> 'name', 'Mahogany', 'plays in my community');
select is(pg_temp.res(1, 'MAH', 0), 'counted', 'checking again the same day is fine');
select is(pg_temp.days(1, 0), 1, 'but it is still one day');

-- Picking without location (search or map): no check needed
select is(pg_temp.pick(20, 'BLN', 0) ->> 'ok', 'true', 'picking by name needs no location');
select is(pg_temp.days(20, 0), 0, 'no verification days yet');
select is(pg_temp.pick(20, 'BLN', 0) ->> 'ok', 'true', 'picking the same community again is fine');
select is((select count(*)::int from residency.home_choices where user_id = pg_temp.u(20)), 1, 'and records nothing new');
select is(residency.choose_community_at(pg_temp.u(20), gen_random_uuid(), pg_temp.noon(0)) ->> 'problem', 'not_residential', 'only residential communities can be picked');

-- 3 different days within 7, day boundary at Calgary midnight (§6.3) ---------------------
select pg_temp.pick_at(2, 'MAH', '2026-12-02T05:58:00Z');
select pg_temp.check_at(2, 'MAH', '2026-12-02T05:59:00Z'); -- Dec 1, 23:59 in Calgary (day 0)
select pg_temp.check_at(2, 'MAH', '2026-12-02T06:00:00Z'); -- Dec 2, 00:00 in Calgary (day 1)
select is(pg_temp.days(2, 1), 2, 'one minute apart across Calgary midnight = two days');
select is(pg_temp.res(2, 'MAH', 6), 'verified', 'a third day on day 6 (window day 0–6) verifies');
select is(pg_temp.status(2, 6) ->> 'status', 'verified', 'Verified Resident');
select is(pg_temp.status(2, 6) -> 'community' ->> 'verified_on', pg_temp.d(6)::text, 'verified on day 6');
select is((pg_temp.status(2, 6) ->> 'visitor')::boolean, false, 'no longer a Visitor');

select pg_temp.pick(3, 'MAH', 0);
select pg_temp.check(3, 'MAH', 0);
select pg_temp.check(3, 'MAH', 1);
select is(pg_temp.res(3, 'MAH', 7), 'counted', 'days 0, 1 and 7: day 0 is outside the window ending on day 7');
select is(pg_temp.status(3, 7) ->> 'status', 'verifying', 'still verifying');

-- No location checks after verification (a check is only a suggestion)
select is(pg_temp.res(2, 'AUB', 7), 'not_needed', 'a Verified Resident is not checked any more');
select is(pg_temp.check(2, 'AUB', 7) -> 'checked_community' ->> 'name', 'Auburn Bay', 'the check still suggests where they are ("Change my community")');
select is((pg_temp.status(2, 7) ->> 'checks_left')::int, 18, 'and counts toward the daily limit');
select is(pg_temp.status(2, 7) -> 'community' ->> 'name', 'Mahogany', 'checking from elsewhere changes nothing');

-- Another community (workplace): asked, not counted (§6.3) ---------------------------------
select pg_temp.pick(4, 'MAH', 0);
select pg_temp.check(4, 'MAH', 0);
select pg_temp.check(4, 'MAH', 1);
select is(pg_temp.res(4, 'DNC', 2), 'other_community', 'a check downtown (work) asks whether to switch');
select is(pg_temp.check(4, 'DNC', 2) -> 'checked_community' ->> 'name', 'Downtown Commercial Core', 'naming the community');
select is(pg_temp.days(4, 2), 2, 'it is not a Mahogany day');
select is(pg_temp.status(4, 2) -> 'my_community' ->> 'name', 'Mahogany', 'my community stays until the player says yes');
select is(pg_temp.res(4, 'MAH', 2), 'verified', 'home later the same day counts');

-- Switching: yes changes my community; that check is day 1; old days do not carry over ------
select pg_temp.pick(5, 'MAH', 0);
select pg_temp.check(5, 'MAH', 0);
select pg_temp.check(5, 'MAH', 1);
select is(pg_temp.res(5, 'DNC', 2), 'other_community', 'checked in downtown');
select is(pg_temp.pick(5, 'DNC', 2) ->> 'ok', 'true', 'yes: downtown becomes my community');
select is(pg_temp.days(5, 2), 1, 'today''s downtown check is its first day');
select is(pg_temp.pick(5, 'MAH', 3) ->> 'ok', 'true', 'switching back to Mahogany is free before verification');
select is(pg_temp.days(5, 3), 0, 'Mahogany''s earlier days do not carry over');
select is(pg_temp.status(5, 3) ->> 'status', 'verifying', 'still a Visitor, verifying');

-- Rate limit: 20 checks per account per Calgary day
select pg_temp.pick(6, 'MAH', 0);
select pg_temp.check(6, 'MAH', 0) from generate_series(1, 20);
select is(pg_temp.res(6, 'MAH', 0), 'limit', 'the 21st check of the day is refused');
select is((pg_temp.status(6, 0) ->> 'checks_left')::int, 0, 'no checks left today');
select is(pg_temp.res(6, 'MAH', 1), 'counted', 'a new Calgary day resets the limit');

-- Visitor help (gamecore, §6.3) -------------------------------------------------------------
-- User 7 picks Auburn Bay (nobody verified there) and helps build its Welcome sign.
select pg_temp.pick(7, 'AUB', 10);
select gamecore.ensure_tree(pg_temp.c('AUB'), pg_temp.d(10));
select is(pg_temp.help(7, 'AUB', 10) ->> 'visitor', 'true', 'a Visitor''s action is accepted');
select is((select bool_and(visitor and not pending) from gamecore.actions where user_id = pg_temp.u(7)), true, 'stored as Visitor help, nothing pending');
select is(gamecore.applied_progress(pg_temp.sign('AUB'), pg_temp.d(10)), 0, 'not on the bar the same day');
select is(gamecore.applied_progress(pg_temp.sign('AUB'), pg_temp.d(11)), 1, 'on the bar the next day, like a resident''s');
select is(gamecore.me_at(pg_temp.u(7), pg_temp.noon(10)) ->> 'tutorial_left', '2', 'a first help on my Welcome sign is a tutorial help (v1.55 §7.6d)');
select gamecore.ensure_tree(pg_temp.c('BLN'), pg_temp.d(10));
select is(pg_temp.reasons(pg_temp.help(7, 'BLN', 10)), 'accepted', 'another community''s Welcome sign takes anyone''s help too (v1.55 §6.3)');
select pg_temp.check(7, 'AUB', 10); select pg_temp.check(7, 'AUB', 11);
select is(pg_temp.res(7, 'AUB', 12), 'verified', 'verified in Auburn Bay on day 12');
select is(pg_temp.help(7, 'AUB', 12) ->> 'visitor', 'false', 'after verification it is a resident''s help');
select is(gamecore.applied_progress(pg_temp.sign('AUB'), pg_temp.d(13)), 2, 'both count; nothing waited for the verification');

-- Who helps where (v1.55 §6.3, §7.6, §7.6d): no daily visitor help limit -------------------
select pg_temp.pick(n, 'BEL', 20) from generate_series(21, 24) n;
select gamecore.ensure_tree(pg_temp.c('BEL'), pg_temp.d(20));
update gamecore.projects set required_actions = 100 where id = pg_temp.sign('BEL'); -- room for many helps
select is(pg_temp.reasons(pg_temp.help(21, 'BEL', 20, 3)), 'accepted,accepted,accepted', 'the first three helps on my Welcome sign are the tutorial');
select is(gamecore.me_at(pg_temp.u(21), pg_temp.noon(20)) ->> 'energy_left', '3', 'tutorial helps use no daily energy (a first day has 6)');
select is(pg_temp.reasons(pg_temp.help(21, 'BEL', 20, 4)), 'accepted,accepted,accepted,no_energy', 'then the 3 daily energy, and no more');
-- the Welcome sign stands at once with the helps it has; the starter steps open the same day
update gamecore.projects set required_actions = 6 where id = pg_temp.sign('BEL');
select gamecore.ensure_tree(pg_temp.c('BEL'), pg_temp.d(20));
create function pg_temp.proj(code text, pattern text) returns uuid language sql as $$
  select id from gamecore.projects where community_id = pg_temp.c(code) and building_key like pattern order by building_key limit 1
$$;
create function pg_temp.help_on(who integer, project uuid, n integer, k integer default 1) returns text language sql as $$
  select pg_temp.reasons(gamecore.submit_actions_at(pg_temp.u(who),
    (select jsonb_agg(jsonb_build_object('id', gen_random_uuid(), 'project_id', project)) from generate_series(1, k)), pg_temp.noon(n)))
$$;
select is(pg_temp.help_on(22, pg_temp.proj('BEL', 'touch.%@BEL'), 20, 3), 'accepted,accepted,accepted', 'anyone helps a starter step, a Visitor too');
select is(pg_temp.help_on(23, pg_temp.proj('BEL', 'touch.%@BEL'), 20), 'full_today', 'a construction already full today takes no more help');
select is(gamecore.me_at(pg_temp.u(23), pg_temp.noon(20)) ->> 'energy_left', '3', 'and the energy is kept');
select is(pg_temp.help_on(22, pg_temp.proj('BEL', 'place.%'), 20), 'residents_only', 'a persona step is for Verified Residents of that community');
select residency.add_verified_resident_at(pg_temp.u(25), pg_temp.c('BEL'), pg_temp.noon(19));
select is(pg_temp.help_on(25, pg_temp.proj('BEL', 'place.%'), 20), 'accepted', 'a Verified Resident builds it');
-- the Community Hall: Verified Residents of that community with a linked account (Google or email)
insert into gamecore.projects (community_id, building_key, level, required_actions, started_on) values (pg_temp.c('BEL'), 'community-hall', 1, 20, pg_temp.d(20));
update auth.users set is_anonymous = true where id = pg_temp.u(25);
select is(pg_temp.help_on(25, pg_temp.proj('BEL', 'community-hall'), 20), 'link_account', 'the Hall needs a linked account');
update auth.users set is_anonymous = false, email_confirmed_at = now() where id = pg_temp.u(25); -- a confirmed email: linked
select is(pg_temp.help_on(25, pg_temp.proj('BEL', 'community-hall'), 20), 'accepted', 'a linked Verified Resident builds the Hall');
select is(pg_temp.help_on(24, pg_temp.proj('BEL', 'community-hall'), 20), 'residents_only', 'a Visitor cannot help the Hall');
select pg_temp.help(24, 'BEL', 21); -- a Visitor's tutorial help on day 21 (the sign rises for them)

-- Visitor help never counts for the streak (§7.5)
select is((select s.acted from gamecore.day_stats(pg_temp.c('BEL'), pg_temp.d(21)) s), 0, 'day 21: only a Visitor helped Bel-Aire');
select is((select s.attended from gamecore.day_stats(pg_temp.c('BEL'), pg_temp.d(21)) s), false, 'so the day does not count for the streak');
select is((select s.acted from gamecore.day_stats(pg_temp.c('BEL'), pg_temp.d(20)) s), 1, 'day 20: the Verified Resident''s help counts');

-- Moving (§6.4): "Change my community" ------------------------------------------------------
-- User 9: verified in Mahogany on day 0.
select residency.add_verified_resident_at(pg_temp.u(9), pg_temp.c('MAH'), pg_temp.noon(0));
select is(residency.can_move_at(pg_temp.u(9), pg_temp.d(20)) ->> 'reason', 'cooldown', 'after day 14 the first verification cooldown applies');
select is(residency.can_move_at(pg_temp.u(9), pg_temp.d(20)) ->> 'available_on', pg_temp.d(90)::text, '90 days from the first verification');
select is(residency.can_move_at(pg_temp.u(9), pg_temp.d(90)) ->> 'allowed', 'true', 'allowed on day 90');

-- Free correction: day 1 start, cancelled (does not use it), day 2 start again, completed.
select is(pg_temp.pick(9, 'AUB', 1) -> 'move' ->> 'free_correction', 'true', 'changing my community starts a move; within 14 days a free correction');
select is(pg_temp.status(9, 1) ->> 'status', 'moving', 'moving');
select is(pg_temp.status(9, 1) -> 'play_community' ->> 'name', 'Auburn Bay', 'the game opens on the new community');
select is((pg_temp.status(9, 1) ->> 'visitor')::boolean, true, 'as a Visitor there');
select is(pg_temp.status(9, 1) -> 'community' ->> 'name', 'Mahogany', 'still a Verified Resident of Mahogany (no limbo)');
select is(residency.community_on(pg_temp.u(9), pg_temp.d(1)), pg_temp.c('MAH'), 'Thanks, today''s question and posting stay with Mahogany');
select is(pg_temp.counted('MAH', 1), '{}'::uuid[], 'excluded from the old community''s denominators from the start day');
select is(pg_temp.res(9, 'MAH', 1), 'current_community', 'a check-in from the old community does not count');
select is(pg_temp.pick(9, 'MAH', 1) ->> 'ok', 'true', 'picking the old community again cancels the move');
select is(pg_temp.status(9, 1) ->> 'status', 'verified', 'back to normal');
select is(pg_temp.counted('MAH', 1), array[pg_temp.u(9)], 'cancelled: counted normally again that day');
select is(residency.cancel_move_at(pg_temp.u(9), pg_temp.noon(1)) ->> 'problem', 'not_moving', 'nothing to cancel');
select is(pg_temp.pick(9, 'AUB', 2) -> 'move' ->> 'free_correction', 'true', 'a cancelled correction is not used up');
select is(pg_temp.res(9, 'DNC', 2), 'other_community', 'during a move a check elsewhere asks too');
select pg_temp.check(9, 'AUB', 2);
select is(pg_temp.help(9, 'AUB', 2) ->> 'visitor', 'true', 'help during the move goes to the new community as a Visitor''s');
select pg_temp.check(9, 'AUB', 3);
select is(pg_temp.res(9, 'AUB', 5), 'verified', 'three days in the new community complete the move');
select is(pg_temp.status(9, 5) -> 'community' ->> 'name', 'Auburn Bay', 'now a Verified Resident of Auburn Bay');
select is(residency.cumulative_residents_on(pg_temp.c('MAH'), pg_temp.d(20)), 3, 'the old community keeps its cumulative count (users 2, 4 and 9)');
select is(residency.can_move_at(pg_temp.u(9), pg_temp.d(10)) ->> 'reason', 'cooldown', 'the correction is used: no second free move within 14 days');
select is(pg_temp.pick(9, 'MAH', 10) ->> 'problem', 'cooldown', 'so changing my community is refused');
select is(residency.can_move_at(pg_temp.u(9), pg_temp.d(10)) ->> 'available_on', pg_temp.d(95)::text, '90 days from the completed move');

-- Returning to a community does not count the person twice.
select residency.add_verified_resident_at(pg_temp.u(9), pg_temp.c('MAH'), pg_temp.noon(100));
select is(residency.cumulative_residents_on(pg_temp.c('MAH'), pg_temp.d(100)), 3, 'a returner is not counted again');

-- Automatic cancel after 7 days (user 11, verified day 0, moves on day 100).
select residency.add_verified_resident_at(pg_temp.u(11), pg_temp.c('BLN'), pg_temp.noon(0));
select pg_temp.pick(11, 'MAH', 100);
select pg_temp.check(11, 'MAH', 100);
select pg_temp.check(11, 'MAH', 101);
select is(pg_temp.status(11, 106) ->> 'status', 'moving', 'day 7 of the move (day 106): still moving');
select is(pg_temp.status(11, 107) ->> 'status', 'verified', 'day 107: cancelled automatically');
select is(pg_temp.status(11, 107) -> 'play_community' ->> 'name', 'Beltline', 'back home in the old community');
select is(pg_temp.counted('BLN', 107), array[pg_temp.u(11)], 'counted in the old community again');
select is(pg_temp.res(11, 'MAH', 107), 'not_needed', 'check-ins from the cancelled move are no longer used');
select is(residency.can_move_at(pg_temp.u(11), pg_temp.d(107)) ->> 'allowed', 'true', 'the cooldown was not used: can start again');
select is(pg_temp.pick(11, 'MAH', 107) ->> 'ok', 'true', 'starting again closes the old move');
select is(pg_temp.res(11, 'MAH', 108), 'counted', 'check-ins before the new start do not count');
select is(pg_temp.days(11, 108), 1, 'only one day since the new start');

-- Privacy: coordinates are never stored or returned (§6.2) ---------------------------------
select is(
  (select count(*)::int from information_schema.columns
   where table_schema in ('residency', 'gamecore', 'identity', 'common')
     and (data_type in ('double precision', 'real', 'point') or udt_name in ('geometry', 'geography'))
     and not (table_schema = 'residency' and table_name = 'boundaries')),
  0, 'no coordinate-like column exists outside the boundaries table');
create function pg_temp.rows_containing(needle text) returns integer language plpgsql as $$
declare r record; n integer := 0; c integer;
begin
  for r in select table_schema, table_name from information_schema.tables
           where table_schema in ('residency', 'gamecore', 'identity', 'common') and table_type = 'BASE TABLE'
             and not (table_schema = 'residency' and table_name = 'boundaries') loop
    execute format('select count(*) from %I.%I t where row_to_json(t)::text like %L', r.table_schema, r.table_name, '%' || needle || '%') into c;
    n := n + c;
  end loop;
  return n;
end;
$$;
select residency.check_location_at(pg_temp.u(12), 50.886713, -113.947271, 12, pg_temp.noon(0));
select is(pg_temp.rows_containing('50.8867'), 0, 'the latitude is not in any table');
select is(pg_temp.rows_containing('113.9472'), 0, 'the longitude is not in any table');
select ok(residency.check_location_at(pg_temp.u(12), 50.886713, -113.947271, 12, pg_temp.noon(0))::text !~ '50\.88|113\.94', 'the result does not echo the coordinates');
select ok((select p.prosrc !~* 'raise\s+(notice|log|info|debug|warning)' from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'residency' and p.proname = 'check_location_at'), 'the check never logs (no raise notice/log)');

-- Records and permissions ------------------------------------------------------------------
create temp table dnc as select pg_temp.c('DNC') as id;
grant select on dnc to authenticated;
select throws_ok($$ update residency.verifications set verified_on = verified_on - 1 $$, '42501', null, 'verifications are append-only');
select throws_ok($$ update residency.home_choices set chosen_on = chosen_on - 1 $$, '42501', null, 'my community choices are append-only');
set local role anon;
select throws_ok($$ select public.residency_get_status() $$, '42501', null, 'visitors (anon) cannot call residency RPCs');
reset role;
set local role authenticated;
select throws_ok($$ select * from residency.check_ins $$, '42501', null, 'signed-in players cannot read residency tables');
select throws_ok($$ select * from gamecore.settings $$, '42501', null, 'nor the operator settings');
select throws_ok($$ select residency.add_verified_resident_at(auth.uid(), gen_random_uuid(), now()) $$, '42501', null, 'nor call internal functions');
select throws_ok($$ select public.residency_check_location(51.04, -114.07, 10) $$, '28000', 'not authenticated', 'a role without a user id is rejected');
set local request.jwt.claims to '{"sub": "00000000-0000-4000-8000-000000000113", "role": "authenticated"}';
select is(public.residency_check_location(51.0447, -114.0719, 10) -> 'checked_community' ->> 'name', 'Downtown Commercial Core', 'checking in through the RPC');
select is(public.residency_choose_community((select id from dnc)) -> 'my_community' ->> 'name', 'Downtown Commercial Core', 'picking my community through the RPC');
reset role;

select * from finish();
rollback;
