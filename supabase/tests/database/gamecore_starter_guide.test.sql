-- Module: gamecore + identity — the starter guide (requirement.md v1.57 §5.3, §7.3): whether the
-- look form was ever saved, whether I checked in at the Welcome sign today, whether I ever helped a
-- community other than my own that day.
--
-- Calgary days (UTC-6 year-round): noon is 18:00Z. Day 0 = 2026-12-10.
begin;
select plan(11);

delete from gamecore.attendance;
delete from gamecore.actions;
delete from gamecore.projects;
delete from gamecore.building_openings;
delete from gamecore.community_snapshots;
delete from gamecore.community_days;
delete from gamecore.house_lots;
delete from residency.home_choices;
delete from residency.verifications;
delete from residency.moves;
delete from residency.check_ins;
delete from residency.check_days;

insert into auth.users (id, email) values ('00000000-0000-4000-8000-000000000b01', 'guide1@test.local'), ('00000000-0000-4000-8000-000000000b02', 'guide2@test.local');

create function pg_temp.u() returns uuid language sql as $$ select '00000000-0000-4000-8000-000000000b01'::uuid $$;
create function pg_temp.c(code text) returns uuid language sql as $$ select gamecore.community_id_by_code('calgary', code) $$;
create function pg_temp.at(day date) returns timestamptz language sql as $$ select (day::text || 'T18:00:00Z')::timestamptz $$;
create function pg_temp.d(n integer) returns date language sql as $$ select '2026-12-10'::date + n $$;
create function pg_temp.me(code text, n integer) returns jsonb language sql as $$ select gamecore.community_state_at(pg_temp.c(code), pg_temp.at(pg_temp.d(n)), pg_temp.u()) -> 'me' $$;
-- n helps on one project (by building key pattern) of a community on day n
create function pg_temp.help(code text, key_like text, times integer, n integer) returns jsonb language sql as $$
  select gamecore.ensure_tree(pg_temp.c(code), pg_temp.d(n));
  select gamecore.submit_actions_at(pg_temp.u(),
    (select jsonb_agg(jsonb_build_object('id', gen_random_uuid(), 'project_id', p.id)) from
      (select p.id from gamecore.projects p where p.community_id = pg_temp.c(code) and p.building_key like key_like order by p.building_key limit 1) p,
      generate_series(1, times)),
    pg_temp.at(pg_temp.d(n)))
$$;

-- Made my villager ----------------------------------------------------------------------------------
select identity.save_profile_at(pg_temp.u(), 'Maple Moose', 0, '{"age": 0, "skin": 1, "hair": 2, "hair_colour": 3, "skirt": false, "beard": false, "glasses": false}'::jsonb, pg_temp.at(pg_temp.d(0)));
select is((identity.profile_at(pg_temp.u(), pg_temp.at(pg_temp.d(0))) ->> 'customized')::boolean, false, 'the automatic first profile is not a made villager');
select identity.save_profile_at(pg_temp.u(), 'Maple Moose', 3, '{"age": 0, "skin": 4, "hair": 2, "hair_colour": 3, "skirt": false, "beard": true, "glasses": false}'::jsonb, pg_temp.at(pg_temp.d(0)) + interval '1 minute');
select is((identity.profile_at(pg_temp.u(), pg_temp.at(pg_temp.d(0))) ->> 'customized')::boolean, true, 'saving the look form later counts');

-- Welcome sign check-in today -----------------------------------------------------------------------
select residency.choose_community_at(pg_temp.u(), pg_temp.c('GLA'), pg_temp.at(pg_temp.d(0)));
select pg_temp.help('GLA', 'welcome-sign', 3, 0);
-- (day by day, in date order) -- a Mahogany player's tutorial settles Mahogany, so its starter steps open
select identity.save_profile_at('00000000-0000-4000-8000-000000000b02', 'Aspen Owl', 1, pg_temp.at(pg_temp.d(0)));
select residency.choose_community_at('00000000-0000-4000-8000-000000000b02', pg_temp.c('MAH'), pg_temp.at(pg_temp.d(0)));
select gamecore.ensure_tree(pg_temp.c('MAH'), pg_temp.d(0));
select gamecore.submit_actions_at('00000000-0000-4000-8000-000000000b02',
  (select jsonb_agg(jsonb_build_object('id', gen_random_uuid(), 'project_id', p.id)) from gamecore.projects p, generate_series(1, 3)
   where p.community_id = pg_temp.c('MAH') and p.building_key = 'welcome-sign'),
  pg_temp.at(pg_temp.d(0)));
select is((pg_temp.me('GLA', 0) ->> 'attended_today')::boolean, false, 'not on the tutorial day');
select is((pg_temp.me('GLA', 0) ->> 'helped_elsewhere')::boolean, false, 'the tutorial at home is not help elsewhere');
select gamecore.check_in_attendance_at(pg_temp.u(), pg_temp.at(pg_temp.d(1)));
select is((pg_temp.me('GLA', 1) ->> 'attended_today')::boolean, true, 'checked in today');
select is((pg_temp.me('GLA', 2) ->> 'attended_today')::boolean, false, 'a new Calgary day starts unchecked');
select is((pg_temp.me('MAH', 1) ->> 'attended_today')::boolean, true, 'the same answer on any island');

-- Helped another neighbourhood ----------------------------------------------------------------------
select pg_temp.help('GLA', '%@GLA', 1, 1);
select is((pg_temp.me('GLA', 1) ->> 'helped_elsewhere')::boolean, false, 'help at home only');
select is(pg_temp.help('MAH', '%@MAH', 1, 1) -> 'results' -> 0 ->> 'status', 'accepted', 'a starter step in Mahogany takes my help');
select is((pg_temp.me('GLA', 1) ->> 'helped_elsewhere')::boolean, true, 'helped another community');
select residency.choose_community_at(pg_temp.u(), pg_temp.c('MAH'), pg_temp.at(pg_temp.d(2)));
select is((pg_temp.me('MAH', 2) ->> 'helped_elsewhere')::boolean, true, 'moving there later does not undo it');

select * from finish();
rollback;
