-- Module: verification — location checks (requirement §13.2): hidden while the marketplace is off,
-- inside/outside the own community by PostGIS, 3 different Calgary days within 7 days (the window
-- edge exactly), a day counted once, the daily attempt limit, accuracy, a community change, the
-- accounts.is_verified hook, and no coordinates or times stored anywhere.
begin;
select plan(26);

delete from verification.checks; delete from verification.attempts; delete from verification.verified;
-- The marketplace switch lives in eras; start closed.
delete from eras.seen; delete from eras.museum; delete from eras.reached;
update eras.settings set market_override = false;
delete from accounts.profiles;
insert into auth.users (id, aud, role, email, created_at, updated_at) values
  ('a0000000-0000-4000-8000-00000000ea01', 'authenticated', 'authenticated', 'ann@v.local', now() - interval '20 days', now()),
  ('b0000000-0000-4000-8000-00000000eb01', 'authenticated', 'authenticated', 'ben@v.local', now() - interval '20 days', now());
insert into accounts.profiles (user_id, display_name, community_code) values
  ('a0000000-0000-4000-8000-00000000ea01', 'Ann', 'MAH'),
  ('b0000000-0000-4000-8000-00000000eb01', 'Ben', 'AUB');

-- A point inside Mahogany and one inside Auburn Bay (from the boundaries, not typed by hand).
create temporary table pts on commit drop as
select code, extensions.st_y(extensions.st_pointonsurface(boundary)) as lat, extensions.st_x(extensions.st_pointonsurface(boundary)) as lng
from communities.communities where code in ('MAH', 'AUB');
grant select on pts to authenticated, anon;

-- Anonymous: nothing
set local role anon;
select set_config('request.jwt.claims', '{"role": "anon"}', true);
select throws_ok($$ select public.verification_status() $$, '42501', null, 'anon cannot read verification');
select throws_ok($$ select public.verification_check(51, -114, 10) $$, '42501', null, 'anon cannot check');
reset role;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "a0000000-0000-4000-8000-00000000ea01", "role": "authenticated"}', true);
select is((public.verification_status() ->> 'open')::boolean, false, 'hidden while the marketplace is off');
select throws_ok($$ select public.verification_check((select lat from pts where code = 'MAH'), (select lng from pts where code = 'MAH'), 20) $$,
  '22023', 'verification opens with the marketplace', 'no checks while the marketplace is off');
reset role;
update eras.settings set market_override = true;
set local role authenticated;

select throws_ok($$ select public.verification_check((select lat from pts where code = 'MAH'), (select lng from pts where code = 'MAH'), 900) $$,
  '22023', 'location is not precise enough; try again outdoors', 'imprecise positions are refused');
select throws_ok($$ select public.verification_check(95, -114, 20) $$, '22023', 'bad position', 'impossible positions are refused');

-- Outside the own community: recorded as an attempt, not as a day
select is((public.verification_check((select lat from pts where code = 'AUB'), (select lng from pts where code = 'AUB'), 20) ->> 'inside')::boolean,
  false, 'a point in Auburn Bay is outside Mahogany');
select is(jsonb_array_length(public.verification_status() -> 'days'), 0, 'no day from outside');

-- Inside: today counts once however many checks
select is((public.verification_check((select lat from pts where code = 'MAH'), (select lng from pts where code = 'MAH'), 20) ->> 'inside')::boolean,
  true, 'a point in Mahogany is inside');
select is((public.verification_check((select lat from pts where code = 'MAH'), (select lng from pts where code = 'MAH'), 20) -> 'days'),
  jsonb_build_array(common.calgary_day(now())), 'the same Calgary day counts once');
select is((public.verification_status() ->> 'checked_today')::boolean, true, 'checked today');
select is((public.verification_status() ->> 'verified')::boolean, false, 'one day is not verified');
reset role;
select is((select calgary_day from verification.checks where user_id = 'a0000000-0000-4000-8000-00000000ea01'), common.calgary_day(now()),
  'the stored day is the Calgary day from the server');

-- 7 days back is outside the window (today − 7): with today and one more day it is still only 2 in a window
insert into verification.checks values ('a0000000-0000-4000-8000-00000000ea01', 'MAH', common.calgary_day(now()) - 7);
set local role authenticated;
select is((public.verification_check((select lat from pts where code = 'MAH'), (select lng from pts where code = 'MAH'), 20) ->> 'verified')::boolean,
  false, 'days 7 apart are not within 7 days');
reset role;
-- 6 days back is inside the window (today − 6 … today): three days → verified on the next check
insert into verification.checks values ('a0000000-0000-4000-8000-00000000ea01', 'MAH', common.calgary_day(now()) - 6);
select is(verification.qualifies('a0000000-0000-4000-8000-00000000ea01', 'MAH'), false, 'two days in the window (−6, today) are not enough');
insert into verification.checks values ('a0000000-0000-4000-8000-00000000ea01', 'MAH', common.calgary_day(now()) - 3);
set local role authenticated;
select is((public.verification_check((select lat from pts where code = 'MAH'), (select lng from pts where code = 'MAH'), 20) ->> 'newly_verified')::boolean,
  true, 'three different days within 7 days verify (window edge −6 included)');
select is((public.verification_check((select lat from pts where code = 'MAH'), (select lng from pts where code = 'MAH'), 20) ->> 'newly_verified')::boolean,
  false, 'verified once');
reset role;
select is(accounts.is_verified('a0000000-0000-4000-8000-00000000ea01'), true, 'accounts.is_verified follows verification');
select is(accounts.is_verified('b0000000-0000-4000-8000-00000000eb01'), false, 'Ben is not verified');

-- The daily limit (10 attempts; Ann has used 6 that were not refused)
set local role authenticated;
select public.verification_check((select lat from pts where code = 'MAH'), (select lng from pts where code = 'MAH'), 20) from generate_series(1, 4);
select throws_ok($$ select public.verification_check((select lat from pts where code = 'MAH'), (select lng from pts where code = 'MAH'), 20) $$,
  '54000', 'that is enough checks for today', 'ten checks a day at most');
reset role;

-- Moving to another community needs a new verification there
update accounts.profiles set community_code = 'AUB' where user_id = 'a0000000-0000-4000-8000-00000000ea01';
select is(accounts.is_verified('a0000000-0000-4000-8000-00000000ea01'), false, 'a community change needs a new verification');
update accounts.profiles set community_code = 'MAH' where user_id = 'a0000000-0000-4000-8000-00000000ea01';
select is(accounts.is_verified('a0000000-0000-4000-8000-00000000ea01'), true, 'back home it holds again');

-- Privacy: no coordinate or time columns; the answer carries no position
select is_empty($$ select column_name from information_schema.columns where table_schema = 'verification'
  and (column_name ~ '(lat|lng|lon|geom|point|coord|accuracy)' or data_type like 'timestamp%') $$,
  'verification stores no coordinates and no times');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "b0000000-0000-4000-8000-00000000eb01", "role": "authenticated"}', true);
select ok(not (public.verification_check((select lat from pts where code = 'AUB'), (select lng from pts where code = 'AUB'), 20) ?| array['lat', 'lng', 'accuracy']),
  'the answer does not echo the position');
select is(jsonb_array_length(public.verification_status() -> 'days'), 1, 'Ben has his own day');
select is((public.verification_status() ->> 'attempts_left')::int, 9, 'and his own attempt count');
reset role;

select * from finish();
rollback;
