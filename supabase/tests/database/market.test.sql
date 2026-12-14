-- Module: market — the safe marketplace (requirement §13, §11, §6.1): closed until the switch, 18+
-- declaration, unverified residents only give away and look for, verified residents sell and swap,
-- prohibited items refused, scam warnings, near/Calgary scope, proposing at a safe spot, confirming,
-- both sides done, mutual reviews only after completion and trade Materials only after both reviews
-- (daily cap 3), no-shows and trust, stalls, relationships, reports, privacy of meeting times.
begin;
select plan(66);

delete from market.reports; delete from market.no_shows; delete from market.reviews; delete from market.trades;
delete from market.listings; delete from market.adults;
delete from verification.checks; delete from verification.attempts; delete from verification.verified;
delete from eras.seen; delete from eras.museum; delete from eras.reached;
update eras.settings set market_override = false;
delete from social.items; delete from social.badges; delete from materials.entries; delete from talk.activity;
delete from accounts.profiles;

insert into auth.users (id, aud, role, email, created_at, updated_at) values
  ('a0000000-0000-4000-8000-00000000fa01', 'authenticated', 'authenticated', 'ann@m.local', now() - interval '30 days', now()),
  ('b0000000-0000-4000-8000-00000000fb01', 'authenticated', 'authenticated', 'ben@m.local', now() - interval '30 days', now()),
  ('c0000000-0000-4000-8000-00000000fc01', 'authenticated', 'authenticated', 'cy@m.local', now() - interval '30 days', now()),
  ('d0000000-0000-4000-8000-00000000fd01', 'authenticated', 'authenticated', 'dee@m.local', now() - interval '30 days', now());
-- Ann (Mahogany) is verified; Ben (Auburn Bay, a neighbour of Mahogany) is not; Cy lives far away
-- (Rosscarrock); Dee never declares 18+.
insert into accounts.profiles (user_id, display_name, community_code) values
  ('a0000000-0000-4000-8000-00000000fa01', 'Ann', 'MAH'),
  ('b0000000-0000-4000-8000-00000000fb01', 'Ben', 'AUB'),
  ('c0000000-0000-4000-8000-00000000fc01', 'Cy', 'RCK'),
  ('d0000000-0000-4000-8000-00000000fd01', 'Dee', 'MAH');
insert into verification.verified (user_id, community_code, calgary_day) values ('a0000000-0000-4000-8000-00000000fa01', 'MAH', common.calgary_day(now()));

select ok(exists (select 1 from communities.neighbours where code = 'MAH' and neighbour = 'AUB'), 'test setup: Auburn Bay neighbours Mahogany');
select is((select count(*)::int from market.spots), 8, 'eight safe spots (CPS district offices open to the public)');

create or replace function pg_temp.as_user(u text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true)
$$;

-- Closed
set local role anon;
select set_config('request.jwt.claims', '{"role": "anon"}', true);
select is((public.market_me() ->> 'open')::boolean, false, 'anon sees the market closed');
select throws_ok($$ select public.market_listings() $$, '22023', 'the market opens when the railway arrives', 'no listings while closed');
reset role;
set local role authenticated;
select pg_temp.as_user('a0000000-0000-4000-8000-00000000fa01');
select throws_ok($$ select public.market_create_listing(gen_random_uuid(), 'free', 'Kids bike', 'Small bike, free to a good home') $$,
  '22023', 'the market opens when the railway arrives', 'no posting while closed');
reset role;
update eras.settings set market_override = true;

-- 18+
set local role authenticated;
select pg_temp.as_user('d0000000-0000-4000-8000-00000000fd01');
select is((public.market_me() ->> 'adult')::boolean, false, 'Dee has not declared 18+');
select throws_ok($$ select public.market_create_listing(gen_random_uuid(), 'free', 'Kids bike', 'Small bike, free to a good home') $$,
  '42501', 'the marketplace is for adults (18+)', 'posting needs the 18+ declaration');
select throws_ok($$ select public.market_declare_adult('v0') $$, '22023', 'unknown wording version', 'only the current wording is accepted');
select pg_temp.as_user('a0000000-0000-4000-8000-00000000fa01');
select is((public.market_declare_adult('v1') ->> 'adult')::boolean, true, 'Ann declares 18+');
select pg_temp.as_user('b0000000-0000-4000-8000-00000000fb01');
select is((public.market_declare_adult('v1') -> 'can_post'), '["free","looking"]'::jsonb, 'unverified Ben may give away and look for');
select pg_temp.as_user('c0000000-0000-4000-8000-00000000fc01');
select public.market_declare_adult('v1');
reset role;
select is((select wording_version from market.adults where user_id = 'a0000000-0000-4000-8000-00000000fa01'), 'v1', 'the wording version is recorded');
select ok((select declared_at from market.adults where user_id = 'a0000000-0000-4000-8000-00000000fa01') is not null, 'with its time');

-- Unverified: giveaway and looking-for only
set local role authenticated;
select pg_temp.as_user('b0000000-0000-4000-8000-00000000fb01');
select throws_ok($$ select public.market_create_listing(gen_random_uuid(), 'sell', 'Snow shovel', 'Barely used', 1500) $$,
  '42501', 'only verified residents can sell or swap', 'unverified residents cannot sell');
select throws_ok($$ select public.market_create_listing(gen_random_uuid(), 'swap', 'Board games', 'Swap for puzzles') $$,
  '42501', 'only verified residents can sell or swap', 'or swap');
select is((public.market_create_listing('e0000000-0000-4000-8000-000000000001', 'free', 'Moving boxes', 'About twenty sturdy boxes, come and take them') ->> 'earned')::int,
  3, 'a giveaway earns the market post Materials');
select is((public.market_create_listing('e0000000-0000-4000-8000-000000000001', 'free', 'Moving boxes', 'About twenty sturdy boxes, come and take them') ->> 'earned')::int,
  0, 'the same action id adds nothing');
select is((public.market_create_listing(gen_random_uuid(), 'looking', 'Looking for a crib', 'For our new baby, anything clean') -> 'listing' ->> 'kind'),
  'looking', 'a looking-for post');
select is((public.market_create_listing(gen_random_uuid(), 'free', 'Old chairs', 'Two chairs free, pick up anytime') ->> 'earned')::int,
  0, 'market post Materials stop at 2 a day');
reset role;
select is((select count(*)::int from talk.activity where user_id = 'b0000000-0000-4000-8000-00000000fb01'), 1, 'a market post counts as Talk for the day');

-- Verified: sell, with checks
set local role authenticated;
select pg_temp.as_user('a0000000-0000-4000-8000-00000000fa01');
select throws_ok($$ select public.market_create_listing(gen_random_uuid(), 'sell', 'Snow shovel', 'Barely used') $$,
  '22023', 'a price is required to sell', 'a sale needs a price');
select throws_ok($$ select public.market_create_listing(gen_random_uuid(), 'free', 'Snow shovel', 'Barely used', 100) $$,
  '22023', 'only sale listings have a price', 'only sales have a price');
select throws_ok($$ select public.market_create_listing(gen_random_uuid(), 'sell', 'Hunting rifle', 'Good condition', 30000) $$,
  '22023', null, 'weapons are refused');
select throws_ok($$ select public.market_create_listing(gen_random_uuid(), 'free', 'Kittens', 'Three kittens need homes') $$,
  '22023', null, 'animals are refused');
select throws_ok($$ select public.market_create_listing(gen_random_uuid(), 'sell', 'ab', 'x', 100) $$,
  '22023', 'a title is 3 to 80 characters', 'titles are 3 to 80 characters');
select is((public.market_create_listing('e0000000-0000-4000-8000-000000000002', 'sell', 'Snow shovel', 'Barely used, ergonomic handle', 1500) -> 'listing' ->> 'price_cents')::int,
  1500, 'verified Ann sells a shovel for $15');
select is((public.market_create_listing('e0000000-0000-4000-8000-000000000003', 'sell', 'Winter tires', 'Please e-transfer a deposit first and I will hold them', 40000) -> 'listing' -> 'warnings'),
  '["prepayment"]'::jsonb, 'a prepayment request carries a scam warning');
select is((public.market_create_listing(gen_random_uuid(), 'swap', 'Overpay test', 'I will overpay, refund the difference by courier will pick up') -> 'listing' -> 'warnings'),
  '["overpayment"]'::jsonb, 'an overpay-and-refund pattern carries a scam warning');
reset role;

-- Scope: Ben (neighbour) sees Ann's; Cy (far) sees them only Calgary-wide
set local role authenticated;
select pg_temp.as_user('b0000000-0000-4000-8000-00000000fb01');
select ok((select bool_or(x ->> 'id' = 'e0000000-0000-4000-8000-000000000002' or x ->> 'title' = 'Snow shovel')
           from jsonb_array_elements(public.market_listings('near')) x), 'a neighbour sees Ann''s shovel nearby');
select ok((select count(*) from jsonb_array_elements(public.market_listings('near', 'free')) x where x ->> 'kind' <> 'free') = 0, 'the kind filter');
select pg_temp.as_user('c0000000-0000-4000-8000-00000000fc01');
select is((select count(*)::int from jsonb_array_elements(public.market_listings('near')) x where x ->> 'title' = 'Snow shovel'), 0, 'far away, not in "near"');
select is((select count(*)::int from jsonb_array_elements(public.market_listings('calgary')) x where x ->> 'title' = 'Snow shovel'), 1, 'but in all of Calgary');
select is((select x -> 'seller_trust' ->> 'verified' from jsonb_array_elements(public.market_listings('calgary')) x where x ->> 'title' = 'Snow shovel'),
  'true', 'the seller shows as verified');
select ok(not (public.market_listings('calgary') -> 0 ? 'created_at'), 'listings show the day, not the time');
reset role;

-- A trade: Ben proposes, Ann confirms, both done, both review
create temporary table ids (k text primary key, v uuid) on commit drop;
grant all on ids to authenticated;
insert into ids select 'shovel', id from market.listings where title = 'Snow shovel';
set local role authenticated;
select pg_temp.as_user('b0000000-0000-4000-8000-00000000fb01');
select is(jsonb_array_length(public.market_listing((select v from ids where k = 'shovel')) -> 'spots'), 3, 'the three nearest safe spots are suggested');
select is((public.market_listing((select v from ids where k = 'shovel')) -> 'spots' -> 0 ->> 'id'), 'cps-d8-midnapore', 'nearest to Mahogany: Midnapore');
select throws_ok($$ select public.market_propose(gen_random_uuid(), (select v from ids where k = 'shovel'), 'nowhere', (now() + interval '1 day') at time zone 'America/Edmonton') $$,
  '22023', 'choose a safe exchange spot', 'a trade needs a safe spot');
select throws_ok($$ select public.market_propose(gen_random_uuid(), (select v from ids where k = 'shovel'), 'cps-d8-midnapore', (now() - interval '1 hour') at time zone 'America/Edmonton') $$,
  '22023', 'choose a time within the next 30 days', 'not in the past');
select throws_ok($$ select public.market_propose(gen_random_uuid(), (select v from ids where k = 'shovel'), 'cps-d8-midnapore', (now() + interval '31 days') at time zone 'America/Edmonton') $$,
  '22023', 'choose a time within the next 30 days', 'not beyond 30 days');
select is((public.market_propose('e0000000-0000-4000-8000-0000000000a1', (select v from ids where k = 'shovel'), 'cps-d8-midnapore', (common.calgary_day(now()) + 1) + time '14:30') ->> 'meet_local'),
  to_char((common.calgary_day(now()) + 1) + time '14:30', 'Dy Mon FMDD, ') || '2:30 PM', 'Ben proposes 2:30 p.m. Calgary time tomorrow, shown back as Calgary time');
select is((public.market_my_trades() -> 0 ->> 'status'), 'proposed', 'the trade waits for the owner');
select throws_ok($$ select public.market_propose(gen_random_uuid(), (select v from ids where k = 'shovel'), 'cps-d8-midnapore', (now() + interval '2 days') at time zone 'America/Edmonton') $$,
  '23505', 'you already have a trade on this listing', 'one live trade per listing and resident');
reset role;
insert into ids select 'trade', id from market.trades;
insert into ids select 'boxes', id from market.listings where title = 'Moving boxes';
insert into ids select 'chairs', id from market.listings where title = 'Old chairs';
set local role authenticated;
select pg_temp.as_user('b0000000-0000-4000-8000-00000000fb01');
select throws_ok($$ select public.market_review((select v from ids where k = 'trade'), true) $$,
  '22023', 'reviews open when both sides mark the trade done', 'no reviews before completion');
select throws_ok($$ select public.market_confirm((select v from ids where k = 'trade')) $$,
  '42501', 'only the listing''s owner confirms', 'Ben cannot confirm his own proposal');
select pg_temp.as_user('c0000000-0000-4000-8000-00000000fc01');
select throws_ok($$ select public.market_cancel((select v from ids where k = 'trade')) $$, 'P0002', 'trade not found', 'others cannot touch the trade');
select pg_temp.as_user('a0000000-0000-4000-8000-00000000fa01');
select is((public.market_confirm((select v from ids where k = 'trade')) ->> 'status'), 'confirmed', 'Ann confirms');
select is((public.market_done((select v from ids where k = 'trade')) ->> 'status'), 'confirmed', 'one side done is not completed');
select pg_temp.as_user('b0000000-0000-4000-8000-00000000fb01');
select is((public.market_done((select v from ids where k = 'trade')) ->> 'status'), 'completed', 'both done: completed');
select is((public.market_review((select v from ids where k = 'trade'), true, 'Friendly and on time') ->> 'earned')::int, 0, 'one review earns nothing yet');
select pg_temp.as_user('a0000000-0000-4000-8000-00000000fa01');
select is((public.market_review((select v from ids where k = 'trade'), true) ->> 'earned')::int, 10, 'the second review earns the trade Materials');
select is((public.market_review((select v from ids where k = 'trade'), false) ->> 'i_reviewed')::boolean, true, 'one review per side');
reset role;
select is((select count(*)::int from materials.entries where reason = 'trade'), 2, 'both sides earned the trade once');
select is((select status from market.listings where title = 'Snow shovel'), 'closed', 'the listing closes when the trade completes');
select is((market.trust_json('a0000000-0000-4000-8000-00000000fa01') ->> 'score')::int, 60, 'trust: 50 + completed 5 + good review 5');
select is(social.related('a0000000-0000-4000-8000-00000000fa01', 'b0000000-0000-4000-8000-00000000fb01'), true, 'a completed trade is a relationship');
select is(jsonb_array_length(public.market_stalls()), 2, 'both traders get a stall');

-- No-show: only after the time, only while confirmed; it lowers trust
insert into market.trades (listing_id, owner_id, other_id, action_id, spot_id, meet_at, status, calgary_day)
select id, seller_id, 'b0000000-0000-4000-8000-00000000fb01', gen_random_uuid(), 'cps-d8-midnapore', now() + interval '2 hours', 'confirmed', common.calgary_day(now())
from market.listings where title = 'Winter tires';
insert into ids select 'noshow', id from market.trades where status = 'confirmed';
set local role authenticated;
select pg_temp.as_user('a0000000-0000-4000-8000-00000000fa01');
select throws_ok($$ select public.market_no_show((select v from ids where k = 'noshow')) $$,
  '22023', 'wait until the meeting time has passed', 'no no-show before the time');
reset role;
update market.trades set meet_at = now() - interval '1 hour' where status = 'confirmed';
set local role authenticated;
select is((public.market_no_show((select v from ids where k = 'noshow')) ->> 'status'), 'no_show', 'after the time, Ann reports Ben did not come');
reset role;
select is((market.trust_json('b0000000-0000-4000-8000-00000000fb01') ->> 'no_shows')::int, 1, 'Ben has one no-show');
select is((market.trust_json('b0000000-0000-4000-8000-00000000fb01') ->> 'score')::int, 35, 'trust: 50 + 5 + 5 − 25');

-- Privacy: a meeting time is seen only by its two residents
set local role authenticated;
select pg_temp.as_user('c0000000-0000-4000-8000-00000000fc01');
select is(jsonb_array_length(public.market_my_trades()), 0, 'Cy sees no one else''s trades');
select is(jsonb_array_length(public.market_listing((select v from ids where k = 'boxes')) -> 'trades'), 0, 'nor on a listing');

-- Reports: 3 qualified reporters hide a listing
reset role;
insert into materials.entries (user_id, amount, reason, ref, community_code, calgary_day)
select u, 40, 'post', gen_random_uuid(), 'MAH', common.calgary_day(now()) - 1
from unnest(array['a0000000-0000-4000-8000-00000000fa01', 'c0000000-0000-4000-8000-00000000fc01', 'd0000000-0000-4000-8000-00000000fd01']::uuid[]) u;
set local role authenticated;
select pg_temp.as_user('a0000000-0000-4000-8000-00000000fa01');
select public.market_report((select v from ids where k = 'chairs'), 'spam');
select pg_temp.as_user('c0000000-0000-4000-8000-00000000fc01');
select public.market_report((select v from ids where k = 'chairs'), 'spam');
reset role;
select is((select hidden_at from market.listings where title = 'Old chairs'), null, 'two reports do not hide');
set local role authenticated;
select pg_temp.as_user('d0000000-0000-4000-8000-00000000fd01');
select public.market_report((select v from ids where k = 'chairs'), 'spam');
reset role;
select ok((select hidden_at from market.listings where title = 'Old chairs') is not null, 'the third qualified report hides it');

-- Anonymous reads while open; no writes
set local role anon;
select set_config('request.jwt.claims', '{"role": "anon"}', true);
select ok(jsonb_array_length(public.market_listings('calgary')) > 0, 'anon can browse while open');
select throws_ok($$ select public.market_declare_adult('v1') $$, '42501', null, 'anon cannot declare');
reset role;

-- Houses: Lv7 needs verification (M2 hook now real)
select ok(accounts.is_verified('a0000000-0000-4000-8000-00000000fa01'), 'Ann counts as verified for houses and stages');

select * from finish();
rollback;
