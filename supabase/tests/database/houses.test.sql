-- Module: houses — levels at every threshold, extra conditions, dormant vines, unlocks, settings.
begin;
select plan(42);

-- The era decides the house style: start from the Fort Era (no era reached yet).
delete from eras.seen; delete from eras.museum; delete from eras.reached;
delete from houses.houses;
delete from talk.posts;
delete from materials.entries;
delete from accounts.profiles;

insert into auth.users (id, aud, role, email, created_at, updated_at) values
  ('a0000000-0000-4000-8000-0000000000a1', 'authenticated', 'authenticated', 'ann@h.local', now() - interval '60 days', now()),
  ('90000000-0000-4000-8000-000000000091', 'authenticated', 'authenticated', 'new@h.local', now() - interval '2 days', now());
insert into accounts.profiles (user_id, display_name, community_code) values
  ('a0000000-0000-4000-8000-0000000000a1', 'Ann', 'MAH'),
  ('90000000-0000-4000-8000-000000000091', 'Newt', 'MAH');

-- Helper: set Ann's cumulative Materials to exactly n (one ledger row from yesterday).
create function pg_temp.set_materials(n integer) returns void language sql as $$
  delete from materials.entries where user_id = 'a0000000-0000-4000-8000-0000000000a1';
  insert into materials.entries (user_id, amount, reason, ref, community_code, calgary_day)
  select 'a0000000-0000-4000-8000-0000000000a1', n, 'trade', gen_random_uuid(), 'MAH', common.calgary_day(now()) - 1
  where n > 0;
$$;

-- Lv1 → Lv2 needs a first Talk
select is(houses.level_of('a0000000-0000-4000-8000-0000000000a1'), 1, 'a new resident lives in a tent (Lv1)');
select pg_temp.set_materials(40);
select is(houses.level_of('a0000000-0000-4000-8000-0000000000a1'), 1, 'Materials alone do not pass Lv2 without a first Talk');
insert into talk.posts (author_id, action_id, category, community_code, body, calgary_day)
values ('a0000000-0000-4000-8000-0000000000a1', gen_random_uuid(), 'general', 'MAH', 'Hello neighbours!', common.calgary_day(now()));
select is(houses.level_of('a0000000-0000-4000-8000-0000000000a1'), 3, 'with a first Talk and 40 Materials the level is 3');

-- Material thresholds, exactly at and just below each one
select pg_temp.set_materials(0);
select is(houses.level_of('a0000000-0000-4000-8000-0000000000a1'), 2, '0 Materials with a Talk: cabin (Lv2)');
select pg_temp.set_materials(29);
select is(houses.level_of('a0000000-0000-4000-8000-0000000000a1'), 2, '29 Materials: Lv2');
select pg_temp.set_materials(30);
select is(houses.level_of('a0000000-0000-4000-8000-0000000000a1'), 3, '30 Materials: Lv3');
select pg_temp.set_materials(149);
select is(houses.level_of('a0000000-0000-4000-8000-0000000000a1'), 3, '149 Materials: Lv3');
select pg_temp.set_materials(150);
select is(houses.level_of('a0000000-0000-4000-8000-0000000000a1'), 4, '150 Materials: Lv4');
select pg_temp.set_materials(399);
select is(houses.level_of('a0000000-0000-4000-8000-0000000000a1'), 4, '399 Materials: Lv4');
select pg_temp.set_materials(400);
select is(houses.level_of('a0000000-0000-4000-8000-0000000000a1'), 5, '400 Materials: Lv5');
select pg_temp.set_materials(999);
select is(houses.level_of('a0000000-0000-4000-8000-0000000000a1'), 5, '999 Materials: Lv5');
select pg_temp.set_materials(1000);
select is(houses.level_of('a0000000-0000-4000-8000-0000000000a1'), 6, '1000 Materials: Lv6');
select pg_temp.set_materials(2500);
select is(houses.level_of('a0000000-0000-4000-8000-0000000000a1'), 6, '2500 Materials without verification stay at Lv6');
select pg_temp.set_materials(9000);
select is(houses.level_of('a0000000-0000-4000-8000-0000000000a1'), 6, 'Lv7 needs verification and Lv8 a top contribution (both later modules)');

-- A revocation can lower the level again (it is computed, not stored)
select pg_temp.set_materials(30);
insert into materials.entries (user_id, amount, reason, ref, community_code, calgary_day)
values ('a0000000-0000-4000-8000-0000000000a1', -1, 'trade', gen_random_uuid(), 'MAH', common.calgary_day(now()));
select is(houses.level_of('a0000000-0000-4000-8000-0000000000a1'), 2, 'losing Materials below 30 goes back to Lv2');

-- Changing community keeps the level
update accounts.profiles set community_code = 'AUB' where user_id = 'a0000000-0000-4000-8000-0000000000a1';
select is(houses.level_of('a0000000-0000-4000-8000-0000000000a1'), 2, 'the level carries over to a new community');
update accounts.profiles set community_code = 'MAH' where user_id = 'a0000000-0000-4000-8000-0000000000a1';

-- Unlocks
select is(houses.unlocks(2), '{"name_plate": true, "colour": false, "yard_slots": 0, "visit_page": false, "house_name": false, "crest": false, "landmark": false}'::jsonb, 'Lv2 unlocks the name plate');
select is((houses.unlocks(3) ->> 'colour')::boolean, true, 'Lv3 unlocks the house colour');
select is((houses.unlocks(4) ->> 'yard_slots')::int, 1, 'Lv4 has 1 yard slot');
select is((houses.unlocks(5) ->> 'visit_page')::boolean, true, 'Lv5 customises the visit page');
select is((houses.unlocks(6) ->> 'yard_slots')::int, 3, 'Lv6 has 3 yard slots');
select is((houses.unlocks(6) ->> 'house_name')::boolean, true, 'Lv6 can name the house');

-- Dormant vines: more than 30 Calgary days without Talk
update talk.posts set calgary_day = common.calgary_day(now()) - 30 where author_id = 'a0000000-0000-4000-8000-0000000000a1';
select is(houses.is_dormant('a0000000-0000-4000-8000-0000000000a1'), false, 'exactly 30 days since the last Talk: not dormant yet');
update talk.posts set calgary_day = common.calgary_day(now()) - 31 where author_id = 'a0000000-0000-4000-8000-0000000000a1';
select is(houses.is_dormant('a0000000-0000-4000-8000-0000000000a1'), true, '31 days without Talk: vines');
insert into talk.posts (author_id, action_id, category, community_code, body, calgary_day)
values ('a0000000-0000-4000-8000-0000000000a1', gen_random_uuid(), 'general', 'MAH', 'Back again!', common.calgary_day(now()));
select is(houses.is_dormant('a0000000-0000-4000-8000-0000000000a1'), false, 'one Talk removes the vines');
select is(houses.is_dormant('90000000-0000-4000-8000-000000000091'), false, 'a 2-day-old account that never talked is not dormant');
update auth.users set created_at = now() - interval '31 days' where id = '90000000-0000-4000-8000-000000000091';
select is(houses.is_dormant('90000000-0000-4000-8000-000000000091'), true, 'an untouched tent older than 30 days is dormant');

-- RPCs as Ann (Lv2 now: 29 Materials and Talk)
set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "a0000000-0000-4000-8000-0000000000a1", "role": "authenticated"}', true);
select is(public.houses_mine() ->> 'level', '2', 'houses_mine reports the level');
select is(public.houses_mine() ->> 'asset_key', 'house.fort.lv2', 'the style follows the era (Fort Era)');
select is(public.houses_mine() -> 'next_level' ->> 'materials', '30', 'the next level needs 30 Materials');
select is((public.houses_mine() -> 'posts' -> 0 ->> 'body'), 'Back again!', 'my latest posts come with my house');
select throws_ok($$ select public.houses_set_colour('teal') $$, '42501', 'house colours open at level 3', 'colour is locked below Lv3');
select throws_ok($$ select public.houses_set_name('Rose Cottage') $$, '42501', 'naming your house opens at level 6', 'naming is locked below Lv6');
select is(public.houses_set_status('  Out walking   the dog ') ->> 'status_line', 'Out walking the dog', 'status line trimmed');
select throws_ok(format($$ select public.houses_set_status(%L) $$, repeat('s', 51)), '22023', null, '51 characters are refused');
select is(public.houses_set_status(repeat('s', 50)) ->> 'status_line', repeat('s', 50), '50 characters are accepted');
select is(public.houses_set_status('   ') ->> 'status_line', null, 'a blank status clears it');
reset role;

select pg_temp.set_materials(1000);
set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "a0000000-0000-4000-8000-0000000000a1", "role": "authenticated"}', true);
select is(public.houses_set_colour('teal') ->> 'colour', 'teal', 'colour works from Lv3');
select is(public.houses_set_name('Rose Cottage') ->> 'house_name', 'Rose Cottage', 'naming works from Lv6');
select set_config('t.house', public.houses_mine() ->> 'id', true);
reset role;

-- Public view: no user id; the seed is stable
set local role anon;
select set_config('request.jwt.claims', '{"role": "anon"}', true);
select ok(
  (select not (h ? 'user_id') and h ->> 'owner_name' = 'Ann' and (h ->> 'mine')::boolean = false
   from (select public.houses_get(current_setting('t.house')::uuid) as h) x),
  'a visitor sees the house without any user id'
);
reset role;

select is(houses.slot_seed('11111111-1111-4111-8111-111111111111'), houses.slot_seed('11111111-1111-4111-8111-111111111111'),
  'the placement seed is the same on every call');
select ok((select bool_and(houses.slot_seed(gen_random_uuid()) between 0 and 268435455) from generate_series(1, 200)),
  'placement seeds are non-negative 28-bit numbers');

select * from finish();
rollback;
