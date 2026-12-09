-- Module: talk — Helpful, comments, reports, removal and their Materials.
begin;
select plan(42);

delete from talk.posts;
delete from materials.entries;
delete from accounts.profiles;

-- Ann writes; Ben, Cy, Di, Ed, Flo react (30-day-old accounts); Newt is 1 hour old.
insert into auth.users (id, aud, role, email, created_at, updated_at) values
  ('a0000000-0000-4000-8000-0000000000a1', 'authenticated', 'authenticated', 'ann@t.local', now() - interval '30 days', now()),
  ('b0000000-0000-4000-8000-0000000000b1', 'authenticated', 'authenticated', 'ben@t.local', now() - interval '30 days', now()),
  ('c0000000-0000-4000-8000-0000000000c1', 'authenticated', 'authenticated', 'cy@t.local', now() - interval '30 days', now()),
  ('d0000000-0000-4000-8000-0000000000d1', 'authenticated', 'authenticated', 'di@t.local', now() - interval '30 days', now()),
  ('e0000000-0000-4000-8000-0000000000e1', 'authenticated', 'authenticated', 'ed@t.local', now() - interval '30 days', now()),
  ('f0000000-0000-4000-8000-0000000000f1', 'authenticated', 'authenticated', 'flo@t.local', now() - interval '30 days', now()),
  ('90000000-0000-4000-8000-000000000091', 'authenticated', 'authenticated', 'newt@t.local', now() - interval '1 hour', now());
insert into accounts.profiles (user_id, display_name, community_code)
select id, initcap(split_part(email, '@', 1)), 'MAH' from auth.users where email like '%@t.local';

set local role authenticated;
select set_config('request.headers', '{"x-real-ip": "10.0.0.1"}', true);
select set_config('request.jwt.claims', '{"sub": "a0000000-0000-4000-8000-0000000000a1", "role": "authenticated"}', true);
select set_config('t.p1', public.talk_create_post(gen_random_uuid(), 'news', 'community', 'The rink on 52 St is open again') -> 'post' ->> 'id', true);
select set_config('t.p2', public.talk_create_post(gen_random_uuid(), 'news', 'community', 'Lost cat near the pond, grey') -> 'post' ->> 'id', true);
select set_config('t.short', public.talk_create_post(gen_random_uuid(), 'news', 'community', 'short post') -> 'post' ->> 'id', true);

select throws_ok(format($$ select public.talk_set_helpful(%L, true) $$, current_setting('t.p1')),
  '22023', 'you cannot mark your own post helpful', 'own posts cannot be marked Helpful');

-- A young account's Helpful counts, but earns nothing for anyone
select set_config('request.headers', '{"x-real-ip": "10.0.0.9"}', true);
select set_config('request.jwt.claims', '{"sub": "90000000-0000-4000-8000-000000000091", "role": "authenticated"}', true);
select is(public.talk_set_helpful(current_setting('t.p1')::uuid, true) ->> 'earned', '0', 'an account under 24 h earns nothing for giving');
select is(public.talk_set_helpful(current_setting('t.p1')::uuid, true) ->> 'helpful_count', '1', 'setting Helpful twice is idempotent (count 1)');

-- A Helpful from the author's own IP earns nothing
select set_config('request.headers', '{"x-real-ip": "10.0.0.1"}', true);
select set_config('request.jwt.claims', '{"sub": "b0000000-0000-4000-8000-0000000000b1", "role": "authenticated"}', true);
select is(public.talk_set_helpful(current_setting('t.p1')::uuid, true) ->> 'earned', '0', 'a Helpful from the author''s IP earns nothing');

-- Normal Helpful: giver +1, author +1
select set_config('request.headers', '{"x-real-ip": "10.0.0.3"}', true);
select set_config('request.jwt.claims', '{"sub": "c0000000-0000-4000-8000-0000000000c1", "role": "authenticated"}', true);
select is(public.talk_set_helpful(current_setting('t.p1')::uuid, true) ->> 'earned', '1', 'giving Helpful earns 1');
-- Giving to the same author again the same day earns nothing for the giver
select is(public.talk_set_helpful(current_setting('t.p2')::uuid, true) ->> 'earned', '0', 'giving counts once per author per day');
-- Helpful on a post under 20 characters earns nothing
select is(public.talk_set_helpful(current_setting('t.short')::uuid, true) ->> 'earned', '0', 'Helpful on a short post earns nothing');
reset role;
select is(materials.total_of('a0000000-0000-4000-8000-0000000000a1'), 3 + 3 + 1 + 1,
  'Ann: two posts (3+3) and two counted Helpful received (Cy on p1 and p2)');
select is(materials.total_of('c0000000-0000-4000-8000-0000000000c1'), 1, 'Cy earned 1 for giving');

-- Taking Helpful back revokes both sides, and giving again does not earn again
set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "c0000000-0000-4000-8000-0000000000c1", "role": "authenticated"}', true);
select is(public.talk_set_helpful(current_setting('t.p1')::uuid, false) ->> 'earned', '-1', 'taking Helpful back revokes the giver''s 1');
select is(public.talk_set_helpful(current_setting('t.p1')::uuid, false) ->> 'helpful_count', '2', 'taking it back twice is idempotent (Newt and Ben remain)');
select is(public.talk_set_helpful(current_setting('t.p1')::uuid, true) ->> 'earned', '0', 'giving the same Helpful again earns nothing');
reset role;
select is(materials.total_of('a0000000-0000-4000-8000-0000000000a1'), 3 + 3 + 1, 'the author lost the revoked Helpful and did not regain it');
select is(materials.total_of('c0000000-0000-4000-8000-0000000000c1'), 0, 'the giver lost the revoked 1');

-- Promotion to Calgary Square at 5 Helpful (Newt, Ben, Cy so far on p1)
set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "d0000000-0000-4000-8000-0000000000d1", "role": "authenticated"}', true);
select set_config('request.headers', '{"x-real-ip": "10.0.0.4"}', true);
select is(public.talk_set_helpful(current_setting('t.p1')::uuid, true) ->> 'helpful_count', '4', 'four Helpful');
select ok(not exists (select 1 from jsonb_array_elements(public.talk_feed('square')) e where e ->> 'id' = current_setting('t.p1')),
  'four Helpful do not promote');
select set_config('request.jwt.claims', '{"sub": "e0000000-0000-4000-8000-0000000000e1", "role": "authenticated"}', true);
select set_config('request.headers', '{"x-real-ip": "10.0.0.5"}', true);
select is(public.talk_set_helpful(current_setting('t.p1')::uuid, true) ->> 'helpful_count', '5', 'five Helpful');
select is((select e ->> 'promoted' from jsonb_array_elements(public.talk_feed('square')) e where e ->> 'id' = current_setting('t.p1')),
  'true', 'five Helpful promote a community post to Calgary Square');
select is(public.talk_set_helpful(current_setting('t.p1')::uuid, false) ->> 'helpful_count', '4', 'back to four');
select ok(exists (select 1 from jsonb_array_elements(public.talk_feed('square')) e where e ->> 'id' = current_setting('t.p1')),
  'a promoted post stays promoted');
reset role;

-- Helpful received cap (30 per day)
insert into materials.entries (user_id, amount, reason, ref, community_code, calgary_day)
select 'b0000000-0000-4000-8000-0000000000b1', 1, 'helpful_received', gen_random_uuid(), 'MAH', common.calgary_day(now())
from generate_series(1, 30);
set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "b0000000-0000-4000-8000-0000000000b1", "role": "authenticated"}', true);
select set_config('request.headers', '{"x-real-ip": "10.0.0.2"}', true);
select set_config('t.bp', public.talk_create_post(gen_random_uuid(), 'news', 'community', 'Ben asks: best pizza nearby?') -> 'post' ->> 'id', true);
select set_config('request.jwt.claims', '{"sub": "f0000000-0000-4000-8000-0000000000f1", "role": "authenticated"}', true);
select set_config('request.headers', '{"x-real-ip": "10.0.0.6"}', true);
select is(public.talk_set_helpful(current_setting('t.bp')::uuid, true) ->> 'earned', '1', 'the giver still earns');
reset role;
select is((select count(*)::int from materials.entries where user_id = 'b0000000-0000-4000-8000-0000000000b1' and reason = 'helpful_received'),
  30, 'the 31st Helpful received in a day earns the author nothing');

-- Comments
set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "f0000000-0000-4000-8000-0000000000f1", "role": "authenticated"}', true);
select is(public.talk_add_comment(gen_random_uuid(), current_setting('t.p2')::uuid, 'Saw a grey cat by the school') ->> 'earned', '1', 'a 20+ character comment earns 1');
select is(public.talk_add_comment(gen_random_uuid(), current_setting('t.p2')::uuid, 'me too!') ->> 'earned', '0', 'a short comment earns nothing');
select is(public.talk_add_comment('20000000-0000-4000-8000-000000000001', current_setting('t.p2')::uuid, 'Will keep an eye out for it') ->> 'earned', '1', 'second earning comment');
select is(public.talk_add_comment('20000000-0000-4000-8000-000000000001', current_setting('t.p2')::uuid, 'Will keep an eye out for it') ->> 'earned', '0', 'replaying a comment action earns nothing');
select is(jsonb_array_length(public.talk_post(current_setting('t.p2')::uuid) -> 'comments'), 3, 'the replay added no comment');
select lives_ok(format($$ select public.talk_add_comment(gen_random_uuid(), %L, 'Comment number ' || g || ' long enough') from generate_series(1, 8) g $$, current_setting('t.p2')),
  'more comments');
select is(public.talk_add_comment(gen_random_uuid(), current_setting('t.p2')::uuid, 'An eleventh earning comment today') ->> 'earned', '0', 'the 11th earning comment of the day earns nothing (cap 10)');

-- Reports: unqualified reporters do not hide; three qualified ones do
select throws_ok(format($$ select public.talk_report(%L, 'spam') $$, current_setting('t.bp')), '22023', 'you cannot report your own post'::text, 'cannot report own post') from (select set_config('request.jwt.claims', '{"sub": "b0000000-0000-4000-8000-0000000000b1", "role": "authenticated"}', true)) x;
reset role;
-- Cy, Di, Ed become established (30+ Materials, accounts 30 days old); Newt is not.
insert into materials.entries (user_id, amount, reason, ref, community_code, calgary_day)
select id, 30, 'trade', gen_random_uuid(), 'MAH', common.calgary_day(now()) - 1
from auth.users where email in ('cy@t.local', 'di@t.local', 'ed@t.local', 'newt@t.local');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "90000000-0000-4000-8000-000000000091", "role": "authenticated"}', true);
select is(public.talk_report(current_setting('t.p2')::uuid, 'spam') ->> 'reported', 'true', 'a new account can report');
select set_config('request.jwt.claims', '{"sub": "c0000000-0000-4000-8000-0000000000c1", "role": "authenticated"}', true);
select is(public.talk_report(current_setting('t.p2')::uuid, 'spam') ->> 'reported', 'true', 'qualified report 1');
select is(public.talk_report(current_setting('t.p2')::uuid, 'spam') ->> 'reported', 'true', 'reporting twice is idempotent');
select set_config('request.jwt.claims', '{"sub": "d0000000-0000-4000-8000-0000000000d1", "role": "authenticated"}', true);
select is(public.talk_report(current_setting('t.p2')::uuid, 'other') ->> 'reported', 'true', 'qualified report 2');
select ok(exists (select 1 from jsonb_array_elements(public.talk_feed('fort_commons', null, 50)) e where e ->> 'id' = current_setting('t.p2')),
  'two qualified reports (plus one unqualified) do not hide a post');
select set_config('request.jwt.claims', '{"sub": "e0000000-0000-4000-8000-0000000000e1", "role": "authenticated"}', true);
select is(public.talk_report(current_setting('t.p2')::uuid, 'hate') ->> 'reported', 'true', 'qualified report 3');
select ok(not exists (select 1 from jsonb_array_elements(public.talk_feed('fort_commons', null, 50)) e where e ->> 'id' = current_setting('t.p2')),
  'three qualified reports hide the post');
reset role;

-- Removing a post revokes what its author earned from it
select set_config('t.before', materials.total_of('a0000000-0000-4000-8000-0000000000a1')::text, true);
select talk.remove_post(current_setting('t.p1')::uuid);
select is(materials.total_of('a0000000-0000-4000-8000-0000000000a1'),
  current_setting('t.before')::int - 3 - 1,
  'removal revokes the post''s 3 and Di''s counted Helpful (Ed''s was already taken back)');

-- IP hashes: stored hashed (never the raw IP) and deleted after 30 days
select ok((select bool_and(ip_hash ~ '^[0-9a-f]{64}$') from talk.posts where ip_hash is not null), 'IP addresses are stored only as SHA-256 hashes');
select is((select count(*)::int from talk.posts where ip_hash like '%10.0.0%'), 0, 'no raw IP is stored');
update talk.posts set created_at = now() - interval '31 days' where id = current_setting('t.p2')::uuid;
select talk.purge_ip_hashes();
select is((select ip_hash from talk.posts where id = current_setting('t.p2')::uuid), null, 'the purge deletes hashes older than 30 days');
select ok((select ip_hash is not null from talk.posts where id = current_setting('t.bp')::uuid), 'newer hashes are kept');

select * from finish();
rollback;
