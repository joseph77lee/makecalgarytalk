-- Module: construction — weekly votes (open, one vote per account, residents only, closing at
-- Calgary Monday 00:00, ties), construction progress from active residents' Materials since the
-- start, completion and top contributor (Lv8), persona votes, no union villages, the map.
begin;
select plan(41);

delete from construction.ballots; delete from construction.projects; delete from construction.votes; delete from construction.ticked;
delete from communities.stages; delete from communities.refreshed;
delete from social.guestbook; delete from houses.houses; delete from talk.comments; delete from talk.posts;
delete from talk.activity; delete from materials.entries; delete from accounts.profiles;

create function pg_temp.add(p_code text, n integer, p_active boolean default true) returns setof uuid
language plpgsql as $$
declare u uuid;
begin
  for i in 1..n loop
    u := gen_random_uuid();
    insert into auth.users (id, aud, role, email, created_at, updated_at)
    values (u, 'authenticated', 'authenticated', u::text || '@build.local', now() - interval '40 days', now());
    insert into accounts.profiles (user_id, display_name, community_code) values (u, p_code || i, p_code);
    if p_active then insert into talk.activity (user_id, calgary_day) values (u, common.calgary_day(now())); end if;
    return next u;
  end loop;
end $$;
create function pg_temp.earn(p_user uuid, n integer, p_at timestamptz default now()) returns void language sql as $$
  insert into materials.entries (user_id, amount, reason, ref, calgary_day, created_at)
  values (p_user, n, 'post', gen_random_uuid(), common.calgary_day(p_at), p_at)
$$;
create function pg_temp.as_user(p_user uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true)
$$;

-- Three settlement residents (Evanston) and one quiet one; a village (Hillhurst, 25 active)
select set_config('t.a', (select x::text from pg_temp.add('EVN', 1) x), true);
select set_config('t.b', (select x::text from pg_temp.add('EVN', 1) x), true);
select set_config('t.c', (select x::text from pg_temp.add('EVN', 1) x), true);
select set_config('t.quiet', (select x::text from pg_temp.add('EVN', 1, false) x), true);
select set_config('t.h', (select min(x::text) from pg_temp.add('HIL', 25) x), true);

-- The week closes at Calgary Monday 00:00
-- (Instants come from the server's Calgary day functions; no offsets are written here.)
select is(common.calgary_day(construction.week_close(common.calgary_day_start(date '2026-12-14') - interval '1 hour')), date '2026-12-14',
  'Sunday 23:00 Calgary: the vote closes at the coming Monday');
select is(construction.week_close(common.calgary_day_start(date '2026-12-14') - interval '1 hour'), common.calgary_day_start(date '2026-12-14'), 'exactly at Calgary midnight');
select is(construction.week_close(common.calgary_day_start(date '2026-12-14') + interval '30 minutes'), common.calgary_day_start(date '2026-12-21'), 'Monday 00:30: the next Monday');

select construction.tick(true);
select is((select count(*)::int from construction.votes where polity = 'settlement' and closed_at is null), 1, 'the settlement opens a weekly vote');
select is((select kind from construction.votes where polity = 'settlement'), 'building', 'a building vote');
select is((select jsonb_array_length(options) from construction.votes where polity = 'settlement'), 3, 'three options');
select ok((select bool_and(o ->> 'key' in (select key from construction.catalogue where kind = 'fort')) from construction.votes v, jsonb_array_elements(v.options) o where v.polity = 'settlement'),
  'options come only from the fort catalogue');
select is((select closes_at from construction.votes where polity = 'settlement'), construction.week_close(now()), 'it closes at Calgary Monday 00:00');
select is((select kind from construction.votes where polity = 'c:HIL'), 'persona', 'an independent village first votes on its persona building');
select ok((select bool_or(o ->> 'key' = 'landmark') from construction.votes v, jsonb_array_elements(v.options) o where v.polity = 'c:HIL'),
  'its signature landmark is an option');
select set_config('t.vote', (select id::text from construction.votes where polity = 'settlement'), true);
select set_config('t.o1', (select options -> 0 ->> 'key' from construction.votes where polity = 'settlement'), true);
select set_config('t.o2', (select options -> 1 ->> 'key' from construction.votes where polity = 'settlement'), true);

-- Voting
set local role authenticated;
select pg_temp.as_user(current_setting('t.a')::uuid);
select is(public.construction_state() ->> 'polity', 'settlement', 'my polity is the settlement');
select ok((public.construction_state() ->> 'mine')::boolean, 'and it is mine');
select is(public.construction_vote(current_setting('t.vote')::uuid, current_setting('t.o2')) ->> 'my_vote', current_setting('t.o2'), 'I vote');
select is(public.construction_vote(current_setting('t.vote')::uuid, current_setting('t.o1')) ->> 'my_vote', current_setting('t.o1'), 'I can change my vote while open');
select is((public.construction_vote(current_setting('t.vote')::uuid, current_setting('t.o2')) ->> 'total'), '1', 'changing a vote still counts as one vote per account');
select pg_temp.as_user(current_setting('t.b')::uuid);
select throws_ok(format($$ select public.construction_vote(%L, 'hotel_of_dreams') $$, current_setting('t.vote')), '22023', 'not an option of this vote', 'only catalogue options');
select public.construction_vote(current_setting('t.vote')::uuid, current_setting('t.o1'));
select pg_temp.as_user(current_setting('t.h')::uuid);
select throws_ok(format($$ select public.construction_vote(%L, %L) $$, current_setting('t.vote'), current_setting('t.o1')), '42501', 'only residents who build here can vote',
  'a village resident cannot vote on the settlement');
select is(public.construction_state('settlement') -> 'vote' ->> 'total', '2', 'the live tally counts two votes');
select ok(public.construction_state('settlement') -> 'vote' -> 'my_vote' = 'null'::jsonb, 'without my vote');
set local role anon;
select set_config('request.jwt.claims', '{"role": "anon"}', true);
select is(public.construction_state() ->> 'polity', 'settlement', 'visitors see the settlement');
select throws_ok(format($$ select public.construction_vote(%L, %L) $$, current_setting('t.vote'), current_setting('t.o1')), '42501', null, 'visitors cannot vote');
reset role;

-- A tie goes to the first option in the vote's order
update construction.votes set closes_at = now() - interval '1 minute' where id = current_setting('t.vote')::uuid;
set local role authenticated;
select pg_temp.as_user(current_setting('t.a')::uuid);
select throws_ok(format($$ select public.construction_vote(%L, %L) $$, current_setting('t.vote'), current_setting('t.o1')), '22023', 'this vote has closed', 'cannot change vote after closing');
reset role;
select construction.tick(true);
select is((select winner from construction.votes where id = current_setting('t.vote')::uuid), current_setting('t.o1'), 'a 1–1 tie goes to the first option');
select is((select count(*)::int from construction.projects where polity = 'settlement' and completed_at is null), 1, 'construction starts');
select is((select started_at from construction.projects where polity = 'settlement'), (select closes_at from construction.votes where id = current_setting('t.vote')::uuid),
  'it starts when the vote closed (Monday 00:00)');
select is((select count(*)::int from construction.votes where polity = 'settlement' and closed_at is null), 0, 'no new vote while building');

-- Progress: active residents' Materials since the start
select set_config('t.start', (select started_at::text from construction.projects where polity = 'settlement'), true);
select pg_temp.earn(current_setting('t.a')::uuid, 40, current_setting('t.start')::timestamptz - interval '1 hour');
select pg_temp.earn(current_setting('t.quiet')::uuid, 90);
select pg_temp.earn(current_setting('t.a')::uuid, 30);
select pg_temp.earn(current_setting('t.b')::uuid, 20);
select is((public.construction_state('settlement') -> 'project' ->> 'earned')::int, 50,
  'progress counts active residents'' Materials since the start (not before, not from quiet residents)');
select set_config('t.goal', (select goal::text from construction.projects where polity = 'settlement'), true);
select pg_temp.earn(current_setting('t.b')::uuid, current_setting('t.goal')::int - 51);
select construction.tick(true);
select ok((select completed_at is null from construction.projects where polity = 'settlement'), 'one Material short: still building');
select pg_temp.earn(current_setting('t.c')::uuid, 1);
select construction.tick(true);
select is((select completed_day from construction.projects where polity = 'settlement'), common.calgary_day(now()), 'reaching the goal completes it');
select is((select top_contributor from construction.projects where polity = 'settlement'), current_setting('t.b')::uuid, 'the top contributor is recorded');
select ok(houses.is_top_contributor(current_setting('t.b')::uuid), 'the top contributor qualifies for Lv8');
select ok(not houses.is_top_contributor(current_setting('t.a')::uuid), 'others do not');
select is((public.construction_state('settlement') -> 'built' -> 0 ->> 'top_contributor'), accounts.display_name_of(current_setting('t.b')::uuid), 'the building names its top builder');
select is((public.construction_map() -> 0 ->> 'lot'), '0', 'the map puts it on the first lot');
select ok((public.construction_map() -> 0 ->> 'done')::boolean, 'and shows it built');

-- After completion a new vote opens without the built option
select is((select count(*)::int from construction.votes where polity = 'settlement' and closed_at is null), 1, 'a new vote opens after completion');
select ok(not (select bool_or(o ->> 'key' = current_setting('t.o1')) from construction.votes v, jsonb_array_elements(v.options) o where v.polity = 'settlement' and v.closed_at is null),
  'built buildings are not offered again');

-- A vote nobody voted in closes without a winner and the next one opens
select set_config('t.vote2', (select id::text from construction.votes where polity = 'settlement' and closed_at is null), true);
update construction.votes set closes_at = now() - interval '1 minute' where id = current_setting('t.vote2')::uuid;
select construction.tick(true);
select ok((select closed_at is not null and winner is null from construction.votes where id = current_setting('t.vote2')::uuid), 'no votes: no winner');
select is((select count(*)::int from construction.votes where polity = 'settlement' and closed_at is null), 1, 'and the next vote opens');

-- No union villages (requirement v2.5): neighbours together build nothing of their own
select pg_temp.add('MAH', 15);
select pg_temp.add('AUB', 10);
select construction.tick(true);
select is((select count(*)::int from construction.projects where polity like 'u:%'), 0, 'no union village builds');
select is((select count(*)::int from construction.catalogue where key = 'union_hall'), 0, 'no union hall in the catalogue');

select * from finish();
rollback;
