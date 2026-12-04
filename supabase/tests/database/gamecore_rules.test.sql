-- Module: gamecore — build map (v1.55 starter steps), energy, next-day progress, idempotency, security.
--
-- Times are fixed instants so the Calgary day is known (Alberta is UTC-6 year-round
-- since 2026-11-01): day D = 2026-12-01 runs from 2026-12-01T06:00Z to 2026-12-02T06:00Z.
begin;
select plan(68);

-- Start from an empty game (local seed data such as the dev users must not affect results;
-- everything is rolled back at the end).
delete from gamecore.actions;
delete from gamecore.projects;
delete from gamecore.building_openings;
delete from residency.verifications;
delete from residency.moves;
delete from residency.check_ins;
delete from residency.check_days;
delete from gamecore.community_days;
delete from gamecore.community_snapshots;
delete from gamecore.place_lots;  -- seeded from the island plans; each test adds what it needs

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000000000001', 'a@test.local'),
  ('00000000-0000-4000-8000-000000000002', 'b@test.local'),
  ('00000000-0000-4000-8000-000000000003', 'c@test.local'),
  ('00000000-0000-4000-8000-000000000004', 'd@test.local'),
  ('00000000-0000-4000-8000-000000000005', 'e@test.local');

create temp table t (k text primary key, v text);
grant all on t to anon, authenticated;
insert into t values
  ('mah', (select id::text from gamecore.communities where code = 'MAH')),
  ('aub', (select id::text from gamecore.communities where code = 'AUB')),
  ('a', '00000000-0000-4000-8000-000000000001'),
  ('b', '00000000-0000-4000-8000-000000000002'),
  ('c', '00000000-0000-4000-8000-000000000003'),
  ('d', '00000000-0000-4000-8000-000000000004'),
  ('e', '00000000-0000-4000-8000-000000000005'),
  ('d0', '2026-12-01T18:00:00Z'),        -- D 12:00
  ('d0_last', '2026-12-02T05:59:59Z'),   -- D 23:59:59
  ('d1', '2026-12-02T18:00:00Z'),        -- D+1 12:00
  ('d1_midnight', '2026-12-02T06:00:00Z'),
  ('d2', '2026-12-03T18:00:00Z'),
  ('d3', '2026-12-04T18:00:00Z');

create function pg_temp.v(key text) returns text language sql as $$ select v from t where k = key $$;
create function pg_temp.uid(key text) returns uuid language sql as $$ select v::uuid from t where k = key $$;
create function pg_temp.at(key text) returns timestamptz language sql as $$ select v::timestamptz from t where k = key $$;
create function pg_temp.state(community text, at text, who text default null) returns jsonb language sql as $$
  select gamecore.community_state_at(pg_temp.uid(community), pg_temp.at(at), case when who is null then null else pg_temp.uid(who) end)
$$;
create function pg_temp.building(s jsonb, key text) returns jsonb language sql as $$
  select b from jsonb_array_elements(s -> 'buildings') b where b ->> 'key' = key
$$;
create function pg_temp.statuses(j jsonb) returns text[] language sql as $$
  select array_agg(coalesce(r ->> 'reason', r ->> 'status') order by ord)
  from jsonb_array_elements(j -> 'results') with ordinality as x(r, ord)
$$;
-- The newest project of a building in a community.
create function pg_temp.project(community text, key text) returns uuid language sql as $$
  select id from gamecore.projects where community_id = pg_temp.uid(community) and building_key = key order by level desc limit 1
$$;
create function pg_temp.act(project uuid) returns jsonb language sql as $$
  select jsonb_build_object('id', gen_random_uuid(), 'project_id', project)
$$;

-- Build map data -----------------------------------------------------------------
select is((select count(*)::int from gamecore.building_types), 1215, 'the build map has 100 shared steps (39 unique landmarks, requirement v1.61) and 5 starter steps for each of 223 communities');
select is((select count(*)::int from gamecore.building_types where key like '%@%' and gamecore.is_starter(track, step) and fixed_actions is not null), 1115,
  'every starter step has fixed required actions');
select is((select array_agg(key) from gamecore.building_types where track = 'root'), array['welcome-sign'], 'one root: the Welcome sign');
select is((select count(*)::int from gamecore.community_personas), 223, 'every community has a persona');
select is(
  (select array_agg(s.key order by s.step) from gamecore.community_steps(pg_temp.uid('mah')) s where s.track = 'persona'),
  array['place.lake.sailing-dock', 'place.lake.boardwalk', 'place.lake.beach-house', 'landmark.mah', 'landmark-2', 'landmark-3'],
  'Mahogany: lake places, its own beach club replaces the pattern landmark, later landmarks without a model use the generic slots'
);
select is(
  (select array_agg(s.key order by s.step) from gamecore.community_steps((select id from gamecore.communities where code = 'DNC')) s where s.track = 'persona' and s.step >= 4),
  array['landmark.dnc', 'landmark.dnc.2', 'landmark-3'], 'a community with two landmark models gets both, in order'
);
select is(
  (select s.key from gamecore.community_steps((select id from gamecore.communities where code = 'ACA')) s where s.track = 'persona' and s.step = 4),
  'place.mature-suburb.leisure-centre', 'without its own model, a community ends its persona places with the pattern landmark'
);
select is(
  (select count(*)::int from (select s.name from gamecore.community_steps((select id from gamecore.communities where code = 'ACA')) s
                              where s.key not like 'decoration-%' and s.key not like 'landmark-%' group by s.name having count(*) > 1) d),
  0, 'no place twice on one build map'
);
select is(
  (select array_agg(s.key order by s.step) from gamecore.community_steps(pg_temp.uid('mah')) s where s.track = 'community'),
  array['real.splash-park@MAH', 'touch.little-free-library@MAH', 'real.outdoor-rink@MAH', 'touch.community-mailbox@MAH', 'real.soccer-field@MAH', 'community-hall'],
  'Mahogany''s community track: its real places mixed with small touches, then the Community Hall, the last step (v1.55 §7.6c)'
);
select is(
  (select array_agg(s.fixed_actions order by s.step) from gamecore.community_steps(pg_temp.uid('mah')) s where gamecore.is_starter(s.track, s.step)),
  array[5, 3, 8, 3, 10]::smallint[], 'starter steps need fixed actions: a small touch 3, the real places 5, 8 and 10'
);

-- Fixed values ----------------------------------------------------------------------
select is(gamecore.required_actions(0, 0, 1), 3, 'the root: a single resident can finish it on day one (3)');
select is(gamecore.required_actions(4, 1, 1), 6, 'step 1: ×0.3 of 5 per resident');
select is(gamecore.required_actions(1, 2, 1), 10, 'step 2: ×1, minimum 10');
select is(gamecore.required_actions(4, 3, 1), 30, 'step 3: ×1.5');
select is(gamecore.required_actions(4, 4, 1), 40, 'step 4: ×2');
select is(gamecore.required_actions(10, 6, 1), 150, 'landmarks and step 6: ×3');
select is(
  array[gamecore.land_stage(0), gamecore.land_stage(2), gamecore.land_stage(3), gamecore.land_stage(6), gamecore.land_stage(11), gamecore.land_stage(26), gamecore.land_stage(51)],
  array[0, 0, 1, 2, 3, 4, 5], 'land stage follows cumulative residents (§7.8)'
);

-- A new community: only the root starts ---------------------------------------------
select is(jsonb_path_query_array(pg_temp.state('mah', 'd0'), '$.projects[*].building_key'), '["welcome-sign"]'::jsonb, 'a new community starts with the Welcome sign only');
select is(jsonb_path_query_array(pg_temp.state('mah', 'd0'), '$.projects[*].required'), '[3]'::jsonb, 'it needs 3 actions');
select is((pg_temp.state('mah', 'd0') -> 'community' ->> 'settled')::boolean, false, 'not settled before the Welcome sign is built');
select is(
  pg_temp.building(pg_temp.state('mah', 'd0'), 'real.splash-park@MAH'),
  '{"key": "real.splash-park@MAH", "name": "Splash park", "track": "community", "step": 1, "stage": 1, "landmark_order": null, "tiles": [2, 2], "site": "park",
    "level": 1, "status": "locked", "progress": 0,
    "remaining": {"requires": ["welcome-sign"], "residents": 0, "streak_days": 0, "land_residents": 0}}'::jsonb,
  'a starter step waits for the root and says so'
);
select is(
  pg_temp.building(pg_temp.state('mah', 'd0'), 'touch.community-mailbox@MAH') -> 'remaining',
  '{"requires": ["welcome-sign"], "residents": 0, "streak_days": 0, "land_residents": 0}'::jsonb, 'the 4th starter step needs no neighbours (it opens when a starter step is built)'
);
select is(
  pg_temp.building(pg_temp.state('mah', 'd0'), 'neighbourhood-park') - 'remaining' - 'status' - 'progress' - 'level' - 'name' - 'stage' - 'tiles' - 'site' - 'landmark_order'
    || (pg_temp.building(pg_temp.state('mah', 'd0'), 'neighbourhood-park') -> 'remaining'),
  '{"key": "neighbourhood-park", "track": "nature", "step": 5, "requires": ["community-garden"], "residents": 10, "streak_days": 14, "land_residents": 0}'::jsonb,
  'the park is nature step 5: after the Community garden, 10 neighbours and a 14-day streak'
);
select is((select count(*)::int from gamecore.projects where community_id = pg_temp.uid('mah')), 1,
  'reading the state again does not start more projects');
select is(pg_temp.state('mah', 'd0') -> 'me', 'null'::jsonb, 'visitors get no personal data');
select throws_ok($$ select gamecore.community_state_at(gen_random_uuid(), now(), null) $$, 'P0002', 'community not found', 'unknown community');

-- Membership and energy ---------------------------------------------------------------
select is(
  pg_temp.statuses(gamecore.submit_actions_at(pg_temp.uid('a'), jsonb_build_array(pg_temp.act(pg_temp.project('mah', 'welcome-sign'))), pg_temp.at('d0'))),
  array['not_member'], 'a player without a community cannot act'
);
select residency.add_verified_resident_at(pg_temp.uid('a'), pg_temp.uid('mah'), pg_temp.at('d0'));
select is(gamecore.me_at(pg_temp.uid('a'), pg_temp.at('d0')) ->> 'community_id', pg_temp.v('mah'), 'a Verified Resident plays in their community');
insert into t values ('a1', gen_random_uuid());
select is(
  pg_temp.statuses(gamecore.submit_actions_at(pg_temp.uid('a'), jsonb_build_array(
    jsonb_build_object('id', pg_temp.v('a1'), 'project_id', pg_temp.project('mah', 'welcome-sign')),
    pg_temp.act(pg_temp.project('mah', 'welcome-sign')),
    pg_temp.act(pg_temp.project('mah', 'welcome-sign')),
    pg_temp.act(pg_temp.project('mah', 'welcome-sign'))
  ), pg_temp.at('d0'))),
  array['accepted', 'accepted', 'accepted', 'project_not_active'], 'a first resident''s 3 tutorial helps build the Welcome sign at once; it takes no more help (v1.55 §7.6d)'
);
select is((gamecore.me_at(pg_temp.uid('a'), pg_temp.at('d0_last')) ->> 'energy_left')::int, 3, 'the tutorial used none of the 3 daily energy');
select is((gamecore.me_at(pg_temp.uid('a'), pg_temp.at('d1_midnight')) ->> 'energy_left')::int, 3, 'energy resets at Calgary midnight');

-- Idempotency
select is(
  pg_temp.statuses(gamecore.submit_actions_at(pg_temp.uid('a'), jsonb_build_array(
    jsonb_build_object('id', pg_temp.v('a1'), 'project_id', pg_temp.project('mah', 'welcome-sign'))), pg_temp.at('d1'))),
  array['duplicate'], 'a retry (even after midnight) is a duplicate and spends no energy'
);
select is(
  pg_temp.statuses(gamecore.submit_actions_at(pg_temp.uid('b'), jsonb_build_array(
    jsonb_build_object('id', pg_temp.v('a1'), 'project_id', pg_temp.project('mah', 'welcome-sign'))), pg_temp.at('d1'))),
  array['id_conflict'], 'another player cannot reuse an action id'
);

-- The Welcome sign stands at once and opens the three tracks (v1.55 §7.6) ----------------
select is((pg_temp.state('mah', 'd0_last') -> 'community' ->> 'settled')::boolean, true, 'the same day: the Welcome sign stands and the community is settled');
select is(
  jsonb_path_query_array(pg_temp.state('mah', 'd0_last'), '$.projects[*].building_key'),
  '["real.splash-park@MAH", "touch.little-free-library@MAH", "real.outdoor-rink@MAH", "place.lake.sailing-dock", "playground"]'::jsonb,
  'it opens 3 starter steps at once and the first step of the other two tracks'
);
select is(jsonb_path_query_array(pg_temp.state('mah', 'd1'), '$.projects[*].required'), '[5, 3, 8, 3, 3]'::jsonb, 'starter steps keep their fixed actions');
select is((pg_temp.state('mah', 'd1') -> 'community' ->> 'level')::int, 1, 'development level 1: the Welcome sign');
select is(
  pg_temp.building(pg_temp.state('mah', 'd1'), 'place.lake.boardwalk') -> 'remaining',
  '{"requires": ["place.lake.sailing-dock"], "residents": 0, "streak_days": 2, "land_residents": 0}'::jsonb, 'a second persona step waits for the first and the streak; yesterday counted'
);
select ok(not exists (select 1 from gamecore.projects where level > 1), 'no upgrades in place any more');
select is(
  pg_temp.statuses(gamecore.submit_actions_at(pg_temp.uid('a'), jsonb_build_array(
    jsonb_build_object('id', gen_random_uuid(), 'project_id', pg_temp.project('mah', 'welcome-sign'))
  ), pg_temp.at('d1'))),
  array['project_not_active'], 'a finished place takes no more actions'
);

-- Residents, land and at most 5 constructions (3 starter steps, one per other track) ------
select residency.add_verified_resident_at(pg_temp.uid(k), pg_temp.uid('mah'), pg_temp.at('d1')) from unnest(array['b', 'c']) k;
select is((pg_temp.state('mah', 'd1') -> 'community' ->> 'residents')::int, 3, 'three residents');
select is((pg_temp.state('mah', 'd1') -> 'community' ->> 'land_stage')::int, 1, 'three residents → land stage 1');
select is(jsonb_array_length(pg_temp.state('mah', 'd1') -> 'projects'), 5, 'five constructions: three starter steps and one per other track');
-- the island plan puts the beach house on land that rises at 6 residents (stage 2)
insert into gamecore.place_lots (community_id, building_key, land_stage) values (pg_temp.uid('mah'), 'place.lake.beach-house', 2);
select is(
  (pg_temp.building(pg_temp.state('mah', 'd1'), 'place.lake.beach-house') -> 'remaining' ->> 'land_residents')::int, 3,
  'a step whose lot has not risen yet waits for the land: 3 more neighbours'
);
-- the signature landmark (persona step 4, landmark order 1): 11 neighbours and a 14-day streak (§7.6, §7.9)
select is(
  (pg_temp.building(pg_temp.state('mah', 'd1'), 'landmark.mah') - 'remaining' - 'status' - 'progress' - 'level' - 'name' - 'stage' - 'tiles' - 'site'),
  '{"key": "landmark.mah", "track": "persona", "step": 4, "landmark_order": 1}'::jsonb, 'Mahogany''s own landmark replaces the lake pattern''s step 4'
);
select is(
  ((pg_temp.building(pg_temp.state('mah', 'd1'), 'landmark.mah') -> 'remaining') - 'requires' - 'land_residents'),
  '{"residents": 8, "streak_days": 13}'::jsonb, 'the landmark waits for 11 neighbours (8 more) and a 14-day streak (1 day so far: 13 more)'
);
select is(
  pg_temp.statuses(gamecore.submit_actions_at(pg_temp.uid('b'), jsonb_build_array(
    pg_temp.act(pg_temp.project('mah', 'touch.little-free-library@MAH')), pg_temp.act(pg_temp.project('mah', 'touch.little-free-library@MAH')), pg_temp.act(pg_temp.project('mah', 'touch.little-free-library@MAH'))
  ), pg_temp.at('d1'))),
  array['accepted', 'accepted', 'accepted'], 'the Little Free Library gets its 3 actions'
);
select is(
  (select (x ->> 'today')::int from jsonb_array_elements(pg_temp.state('mah', 'd1') -> 'projects') x where x ->> 'building_key' = 'touch.little-free-library@MAH'),
  3, 'the state shows today''s helps on each construction (full today: Done for today)'
);
select is(
  pg_temp.statuses(gamecore.submit_actions_at(pg_temp.uid('c'), jsonb_build_array(
    pg_temp.act(pg_temp.project('mah', 'place.lake.sailing-dock')), pg_temp.act(pg_temp.project('mah', 'place.lake.sailing-dock')), pg_temp.act(pg_temp.project('mah', 'place.lake.sailing-dock'))
  ), pg_temp.at('d1'))),
  array['accepted', 'accepted', 'accepted'], 'the Sailing dock gets its 3 actions'
);
select is(pg_temp.building(pg_temp.state('mah', 'd2'), 'place.lake.sailing-dock') ->> 'status', 'built', 'next day: the Sailing dock is built');
select is((pg_temp.state('mah', 'd2') -> 'community' ->> 'level')::int, 2, 'development level 2: the first persona place');
select is(
  jsonb_path_query_array(pg_temp.state('mah', 'd2'), '$.projects[*].building_key'),
  '["real.splash-park@MAH", "real.outdoor-rink@MAH", "touch.community-mailbox@MAH", "playground"]'::jsonb,
  'a built starter step opens the next one (still 3 at a time); the next persona step waits for the 3-day streak'
);
select is(
  pg_temp.building(pg_temp.state('mah', 'd2'), 'community-hall') ->> 'status', 'locked', 'the Community Hall waits until every starter step is built'
);

-- Nothing re-locks -------------------------------------------------------------------
select residency.add_verified_resident_at(pg_temp.uid('c'), pg_temp.uid('aub'), pg_temp.at('d2'));
select is((pg_temp.state('mah', 'd2') -> 'community' ->> 'residents')::int, 3, 'cumulative residents do not shrink when a resident moves away');
select is(
  (select count(*)::int from gamecore.building_openings where community_id = pg_temp.uid('mah')), 7,
  'openings are kept: root, four starter steps and the first persona and nature steps stay open'
);

-- Own community only -------------------------------------------------------------------
select is(jsonb_array_length(pg_temp.state('aub', 'd3') -> 'projects'), 1, 'another community starts its own root');
select is(
  pg_temp.statuses(gamecore.submit_actions_at(pg_temp.uid('a'), jsonb_build_array(pg_temp.act(
    (select id from gamecore.projects where community_id = pg_temp.uid('aub') limit 1)
  )), pg_temp.at('d3'))),
  array['accepted'], 'help reaches another community''s Welcome sign (v1.55 §6.3)'
);
select is(
  pg_temp.statuses(gamecore.submit_actions_at(pg_temp.uid('a'), jsonb_build_array(
    jsonb_build_object('project_id', pg_temp.project('mah', 'real.splash-park@MAH')),
    jsonb_build_object('id', 'not-a-uuid', 'project_id', pg_temp.project('mah', 'real.splash-park@MAH')),
    jsonb_build_object('id', gen_random_uuid(), 'project_id', gen_random_uuid())
  ), pg_temp.at('d3'))),
  array['invalid', 'invalid', 'project_not_found'], 'malformed entries are rejected one by one'
);
select throws_ok(
  format($$ select gamecore.submit_actions_at(%L, (select jsonb_agg(jsonb_build_object('id', gen_random_uuid())) from generate_series(1, 11)), now()) $$, pg_temp.v('a')),
  '22023', 'at most 10 actions per call', 'more than 10 actions per call is an error'
);

-- Database-level guarantees -------------------------------------------------------------
select throws_ok(
  format($$ insert into gamecore.actions (id, user_id, community_id, project_id, calgary_day, energy_slot)
            values (gen_random_uuid(), %L, %L, %L, '2026-12-01', 4) $$, pg_temp.v('a'), pg_temp.v('mah'), pg_temp.project('mah', 'real.splash-park@MAH')),
  '23505', null, 'an energy slot can be used only once per day'
);
select throws_ok($$ update gamecore.actions set calgary_day = calgary_day + 1 $$, '42501', 'gamecore.actions is append-only', 'actions cannot be updated');
select throws_ok(
  format($$ insert into gamecore.projects (community_id, building_key, level, required_actions, started_on)
            values (%L, 'real.splash-park@MAH', 1, 3, '2026-12-01') $$, pg_temp.v('mah')),
  '23505', null, 'a building level is started only once per community'
);

-- API surface and permissions -----------------------------------------------------------
set local role anon;
select throws_ok($$ select count(*) from gamecore.building_openings $$, '42501', null, 'anon cannot read gamecore tables');
select throws_ok($$ select public.gamecore_submit_actions('[]'::jsonb) $$, '42501', null, 'anon cannot submit actions');
select is(jsonb_array_length(public.gamecore_get_community_state((select v from t where k = 'mah')::uuid) -> 'buildings'), 29, 'anon can view a community''s build map (root, 6 community, 6 persona, 16 nature)');
reset role;

set local role authenticated;
select throws_ok($$ select public.gamecore_submit_actions('[]'::jsonb) $$, '28000', 'not authenticated', 'a signed-in role without a user id is rejected');
set local request.jwt.claims to '{"sub": "00000000-0000-4000-8000-000000000005", "role": "authenticated"}';
select is(public.gamecore_get_me() ->> 'community_id', null, 'a signed-in player with no residency plays nowhere yet');
select throws_ok($$ select public.gamecore_choose_community(gen_random_uuid()) $$, '42883', null, 'the temporary manual community choice is gone');
reset role;

select * from finish();
rollback;
