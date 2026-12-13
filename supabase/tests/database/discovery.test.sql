-- Module: discovery — the NPC journal (Fort Era jobs met once each, signed in only, unknown jobs
-- refused), "Met everyone in the fort" exactly when the last job is met, the hidden cat, both
-- badges with their yard decorations (never Materials), and anonymous reads.
begin;
select plan(24);

delete from discovery.met; delete from discovery.found;
delete from social.items; delete from social.badges; delete from materials.entries; delete from accounts.profiles;
insert into auth.users (id, aud, role, email, created_at, updated_at) values
  ('a0000000-0000-4000-8000-00000000da01', 'authenticated', 'authenticated', 'ann@d.local', now() - interval '10 days', now()),
  ('b0000000-0000-4000-8000-00000000db01', 'authenticated', 'authenticated', 'ben@d.local', now() - interval '10 days', now());
insert into accounts.profiles (user_id, display_name, community_code) values
  ('a0000000-0000-4000-8000-00000000da01', 'Ann', 'MAH'),
  ('b0000000-0000-4000-8000-00000000db01', 'Ben', 'AUB');

select is(cardinality(discovery.fort_jobs()), 13, 'thirteen Fort Era jobs (§4a)');

-- Anonymous: read only
set local role anon;
select set_config('request.jwt.claims', '{"role": "anon"}', true);
select is(jsonb_array_length(public.discovery_journal() -> 'met'), 0, 'anon sees an empty journal');
select is(jsonb_array_length(public.discovery_journal() -> 'jobs'), 13, 'anon sees the job list');
select throws_ok($$ select public.discovery_meet('cook') $$, '42501', null, 'anon cannot meet NPCs (no execute grant)');
select throws_ok($$ select public.discovery_find_cat() $$, '42501', null, 'anon cannot find the cat');
reset role;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "a0000000-0000-4000-8000-00000000da01", "role": "authenticated"}', true);
select throws_ok($$ select public.discovery_meet('stationmaster') $$, '22023', 'unknown job', 'a Railway Era job is not a Fort Era job');
select throws_ok($$ select public.discovery_meet(null) $$, '22023', 'unknown job', 'a job is required');
select is(jsonb_array_length(public.discovery_meet('cook') -> 'met'), 1, 'meeting the cook is recorded');
select is(jsonb_array_length(public.discovery_meet('cook') -> 'met'), 1, 'meeting the cook again changes nothing');
reset role;
select is((select count(*)::int from discovery.met), 1, 'one row per job');
set local role authenticated;
-- Eleven more jobs: still no badge
select public.discovery_meet(j) from unnest(array['nwmp', 'blacksmith', 'carpenter', 'trader', 'laundress', 'farmer', 'teacher', 'doctor', 'mail_rider', 'fisher', 'kids']) j;
select is((public.discovery_journal() ->> 'met_all')::boolean, false, 'twelve of thirteen is not everyone');
reset role;
select is((select count(*)::int from social.badges where badge = 'met_fort'), 0, 'no badge before the last job');
set local role authenticated;
select is((public.discovery_meet('elder') ->> 'new_badge')::boolean, true, 'the last job brings the badge');
select is((public.discovery_journal() ->> 'met_all')::boolean, true, 'the journal is complete');
reset role;
select is((select count(*)::int from social.badges where badge = 'met_fort'), 1, 'one "Met everyone in the fort" badge');
set local role authenticated;
reset role;
select is((select count(*)::int from social.items where item = 'hitching_post'), 1, 'with its hitching post');
set local role authenticated;
select is((public.discovery_meet('elder') ->> 'new_badge')::boolean, false, 'meeting again does not award again');
reset role;
select is((select count(*)::int from social.items where item = 'hitching_post'), 1, 'still one hitching post');
set local role authenticated;
-- The cat
select is((public.discovery_find_cat() ->> 'new_badge')::boolean, true, 'finding the cat brings its badge');
select is((public.discovery_find_cat() ->> 'new_badge')::boolean, false, 'once');
reset role;
select is((select count(*)::int from social.items where item = 'cat_bowl'), 1, 'one cat bowl');
set local role authenticated;
reset role;
select is((select count(*)::int from materials.entries), 0, 'NPCs and the cat never give Materials');
set local role authenticated;
-- Another resident's journal is their own
select set_config('request.jwt.claims', '{"sub": "b0000000-0000-4000-8000-00000000db01", "role": "authenticated"}', true);
select is(jsonb_array_length(public.discovery_journal() -> 'met'), 0, 'Ben has met no one yet');
select is((public.discovery_journal() ->> 'found_cat')::boolean, false, 'and has not found the cat');
reset role;

select * from finish();
rollback;
