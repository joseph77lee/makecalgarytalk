-- Module: market — the safe marketplace (requirement §13, §11, §6.1): closed until the switch, 18+
-- declaration, verified-only posting and trading, prohibited items refused, scam warnings, near/Calgary
-- scope, the three-step trade flow (chat, one Deal & meet card, one after-meeting question; v2.13), closing
-- vs both-confirm credit with the 48-hour and 7-day windows and the 30-day pair limit, no-shows and
-- disputes, trust, stalls, relationships, reports, porch addresses, Pending, retention, live signals.
begin;
select plan(190);

delete from market.reports; delete from market.disputes; delete from market.no_shows; delete from market.reviews; delete from market.trades;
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
select is((public.market_declare_adult('v1') -> 'can_post'), '[]'::jsonb, 'unverified Ben cannot post in verified-only market');
select pg_temp.as_user('c0000000-0000-4000-8000-00000000fc01');
select public.market_declare_adult('v1');
reset role;
select is((select wording_version from market.adults where user_id = 'a0000000-0000-4000-8000-00000000fa01'), 'v1', 'the wording version is recorded');
select ok((select declared_at from market.adults where user_id = 'a0000000-0000-4000-8000-00000000fa01') is not null, 'with its time');

-- Unverified: browse only; posting any kind or starting a trade is refused (v2.9 §13.3)
set local role authenticated;
select pg_temp.as_user('b0000000-0000-4000-8000-00000000fb01');
select throws_ok($$ select public.market_create_listing(gen_random_uuid(), 'sell', 'Snow shovel', 'Barely used', 1500) $$,
  '42501', 'only verified residents can post or trade in the market', 'unverified residents cannot sell');
select throws_ok($$ select public.market_create_listing(gen_random_uuid(), 'swap', 'Board games', 'Swap for puzzles') $$,
  '42501', 'only verified residents can post or trade in the market', 'unverified residents cannot swap');
select throws_ok($$ select public.market_create_listing(gen_random_uuid(), 'free', 'Moving boxes', 'About twenty sturdy boxes') $$,
  '42501', 'only verified residents can post or trade in the market', 'unverified residents cannot give away');
select throws_ok($$ select public.market_create_listing(gen_random_uuid(), 'looking', 'Looking for a crib', 'Anything clean') $$,
  '42501', 'only verified residents can post or trade in the market', 'unverified residents cannot post looking-for');
reset role;
-- Verify Ben so he can post and participate in trade & chat tests below.
insert into verification.verified (user_id, community_code, calgary_day) values ('b0000000-0000-4000-8000-00000000fb01', 'AUB', common.calgary_day(now()));
set local role authenticated;
select pg_temp.as_user('b0000000-0000-4000-8000-00000000fb01');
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


create temporary table ids (k text primary key, v uuid) on commit drop;
grant all on ids to authenticated;
insert into ids select 'shovel', id from market.listings where title = 'Snow shovel';
insert into ids select 'tires', id from market.listings where title = 'Winter tires';
insert into ids select 'boxes', id from market.listings where title = 'Moving boxes';
insert into ids select 'chairs', id from market.listings where title = 'Old chairs';
-- Trade ids by listing and buyer, read as the superuser.
create or replace function pg_temp.trade_of(p_listing text, p_buyer uuid) returns uuid language sql as $$
  select id from market.trades where listing_id = (select v from ids where k = p_listing) and other_id = p_buyer
  order by created_at desc limit 1
$$;
-- A future Calgary wall-clock time, n days from today at hh:mi.
create or replace function pg_temp.at(n integer, hm time) returns timestamp language sql as $$ select (common.calgary_day(now()) + n) + hm $$;

-- =============================================================================================
-- Step 1–2: chat, then one Deal & meet card (v2.13 §13.3). Ben buys Ann's shovel.
set local role authenticated;
select pg_temp.as_user('b0000000-0000-4000-8000-00000000fb01');
select is(jsonb_array_length(public.market_listing((select v from ids where k = 'shovel')) -> 'spots'), 3, 'the three nearest safe spots are suggested');
select is((public.market_listing((select v from ids where k = 'shovel')) -> 'spots' -> 0 ->> 'id'), 'cps-d8-midnapore', 'nearest to Mahogany: Midnapore');
select is((public.market_start_trade(gen_random_uuid(), (select v from ids where k = 'shovel'), 'Hi Ann, is the shovel still available?') ->> 'stage'),
  'chatting', 'a trade starts as a chat');
reset role;
insert into ids values ('t_shovel', pg_temp.trade_of('shovel', 'b0000000-0000-4000-8000-00000000fb01'));
set local role authenticated;
select pg_temp.as_user('b0000000-0000-4000-8000-00000000fb01');
select throws_ok($$ select public.market_propose_deal((select v from ids where k = 't_shovel'), 1200, 'safe_spot', 'cps-d8-midnapore', pg_temp.at(3, '14:30')) $$,
  '42501', 'the person handing over the item sends the first Deal & meet card — ask them for one', 'the buyer cannot send the first card (v2.16)');
select ok(((public.market_my_trades() -> 0 ->> 'suggest_day') || ' ' || (public.market_my_trades() -> 0 ->> 'suggest_time'))::timestamp
  at time zone 'America/Edmonton' > now() + interval '1 hour 58 minutes', 'the suggested card time is about two hours ahead or later');
select ok(substr(public.market_my_trades() -> 0 ->> 'suggest_time', 1, 2)::int between 9 and 20, 'and between 9 a.m. and 9 p.m. Calgary time');
select pg_temp.as_user('a0000000-0000-4000-8000-00000000fa01');
select throws_ok($$ select public.market_propose_deal((select v from ids where k = 't_shovel'), null, 'safe_spot', 'cps-d8-midnapore', pg_temp.at(3, '14:30')) $$,
  '22023', 'a price is required for this listing', 'a card on a sale needs a price');
select throws_ok($$ select public.market_propose_deal((select v from ids where k = 't_shovel'), 1200, 'safe_spot', 'nowhere', pg_temp.at(3, '14:30')) $$,
  '22023', 'choose a safe exchange spot', 'a safe-spot card needs a real spot');
select throws_ok($$ select public.market_propose_deal((select v from ids where k = 't_shovel'), 1200, 'safe_spot', 'cps-d8-midnapore', (now() - interval '1 hour') at time zone 'America/Edmonton') $$,
  '22023', 'that time has already passed — pick a later time', 'not in the past, with a message that says so');
select throws_ok($$ select public.market_propose_deal((select v from ids where k = 't_shovel'), 1200, 'safe_spot', 'cps-d8-midnapore', (now() + interval '31 days') at time zone 'America/Edmonton') $$,
  '22023', 'choose a time within the next 30 days', 'not beyond 30 days');
select is((public.market_propose_deal((select v from ids where k = 't_shovel'), 1200, 'safe_spot', 'cps-d8-midnapore', pg_temp.at(3, '14:30')) ->> 'meet_local'),
  to_char(pg_temp.at(3, '14:30'), 'Dy Mon FMDD, ') || '2:30 PM', 'Ann (the seller) sends the first card: $12 at Midnapore, shown in Calgary time');
select is((public.market_my_trades() -> 0 ->> 'stage'), 'card', 'the trade waits on the card');
select is((public.market_my_trades() -> 0 -> 'deal' ->> 'by_me')::boolean, true, 'Ann sees it as her card');
select is((public.market_my_trades() -> 0 ->> 'suggest_day') || ' ' || (public.market_my_trades() -> 0 ->> 'suggest_time'),
  to_char(pg_temp.at(3, '14:30'), 'YYYY-MM-DD HH24:MI'), 'changing a card starts from its own meeting time');
select throws_ok($$ select public.market_accept_deal((select v from ids where k = 't_shovel')) $$,
  '22023', 'the other side accepts your card', 'nobody accepts their own card');
select throws_ok($$ select public.market_answer((select v from ids where k = 't_shovel'), 'good') $$,
  '22023', 'there is no agreed meeting to answer about', 'no answer before an agreed meeting');
select pg_temp.as_user('c0000000-0000-4000-8000-00000000fc01');
select throws_ok($$ select public.market_cancel((select v from ids where k = 't_shovel')) $$, 'P0002', 'trade not found', 'others cannot touch the trade');
select pg_temp.as_user('b0000000-0000-4000-8000-00000000fb01');
select is((public.market_my_trades() -> 0 ->> 'unread')::boolean, true, 'a card waiting for Ben is unread');
select throws_ok($$ select public.market_propose_deal((select v from ids where k = 't_shovel'), 1400, 'porch', null, pg_temp.at(3, '15:00')) $$,
  '42501', 'only the person handing over the item can choose front-door pickup', 'the buyer cannot pick front-door pickup (it is the seller''s door)');
select is((public.market_propose_deal((select v from ids where k = 't_shovel'), 1400, 'safe_spot', 'cps-d8-midnapore', pg_temp.at(3, '15:00')) -> 'deal' ->> 'price_cents')::int,
  1400, 'Ben answers with a changed card ($14, 3 p.m.)');
select pg_temp.as_user('a0000000-0000-4000-8000-00000000fa01');
select is((public.market_my_trades() -> 0 ->> 'unread')::boolean, true, 'the changed card is unread for Ann');
select is((public.market_accept_deal((select v from ids where k = 't_shovel')) ->> 'stage'), 'agreed', 'Ann accepts: agreed');
select pg_temp.as_user('b0000000-0000-4000-8000-00000000fb01');
select is((public.market_listing((select v from ids where k = 'shovel')) -> 'listing' ->> 'pending')::boolean, true, 'the listing shows Pending');
select throws_ok($$ select public.market_answer((select v from ids where k = 't_shovel'), 'good') $$,
  '22023', 'you can answer after the meeting time', 'no completion before the meeting time');
select is((public.market_my_trades() -> 0 ->> 'can_answer')::boolean, false, 'no question before the meeting time');
select throws_ok($$ select public.market_no_show((select v from ids where k = 't_shovel')) $$,
  '22023', 'wait until the meeting time has passed', 'no no-show before the time');
reset role;
select is((select count(*)::int from notify.outbox where kind = 'trade_reminder' and ref = (select v from ids where k = 't_shovel') and status = 'pending'),
  4, 'agreeing queues day-before and hour-before reminders for both sides');
select is((select count(*)::int from notify.outbox where kind = 'trade_checkin' and ref = (select v from ids where k = 't_shovel') and status = 'pending'),
  4, 'and two after-meeting check-ins for each side');
select is((select min(send_after) from notify.outbox where kind = 'trade_checkin' and ref = (select v from ids where k = 't_shovel')),
  (pg_temp.at(3, '15:00') at time zone 'America/Edmonton') + interval '1 hour', 'the first check-in one hour after the meeting');
select is((select max(send_after) from notify.outbox where kind = 'trade_checkin' and ref = (select v from ids where k = 't_shovel')),
  pg_temp.at(4, '10:00') at time zone 'America/Edmonton', 'the second at 10 a.m. Calgary time the next day');

-- Step 3: after the meeting time, one question. Ann answers first; that closes the trade.
update market.trades set meet_at = now() - interval '1 hour', owner_read_at = now() - interval '2 hours', other_read_at = now() - interval '2 hours'
 where id = (select v from ids where k = 't_shovel');
set local role authenticated;
select pg_temp.as_user('a0000000-0000-4000-8000-00000000fa01');
select is((public.market_my_trades() -> 0 ->> 'stage'), 'check_in', 'after the meeting time: the question');
select is((public.market_my_trades() -> 0 ->> 'unread')::boolean, true, 'a meeting that just passed is unread until answered');
select throws_ok($$ select public.market_answer((select v from ids where k = 't_shovel'), 'maybe') $$, '22023', 'answer good or problem', 'only good or problem');
select is((public.market_answer((select v from ids where k = 't_shovel'), 'good') ->> 'status'), 'completed', 'the first answer closes the trade');
select is((public.market_my_trades() -> 0 ->> 'closed_by_me')::boolean, true, 'closed by Ann');
reset role;
select is((select status from market.listings where title = 'Snow shovel'), 'closed', 'the listing closes with the first answer');
select is((select count(*)::int from materials.entries where reason = 'trade'), 0, 'one answer earns nothing');
set local role authenticated;
select pg_temp.as_user('b0000000-0000-4000-8000-00000000fb01');
select is((public.market_my_trades() -> 0 ->> 'they_answered')::boolean, true, 'Ben sees Ann answered');
select is((public.market_my_trades() -> 0 ->> 'their_answer'), null, 'but not her rating yet');
select is((public.market_my_trades() -> 0 ->> 'can_object')::boolean, true, 'Ben may object within 48 hours');
select is((public.market_my_trades() -> 0 ->> 'unread')::boolean, true, 'Ann''s answer is unread for Ben');
select pg_temp.as_user('a0000000-0000-4000-8000-00000000fa01');
select is((public.market_my_trades() -> 0 ->> 'can_undo')::boolean, true, 'Ann may undo while Ben has not answered');
select is((public.market_undo_answer((select v from ids where k = 't_shovel')) ->> 'status'), 'confirmed', 'undo reopens the trade as agreed');
reset role;
select is((select status from market.listings where title = 'Snow shovel'), 'open', 'and the listing is open (Pending) again');
set local role authenticated;
select pg_temp.as_user('a0000000-0000-4000-8000-00000000fa01');
select throws_ok($$ select public.market_undo_answer((select v from ids where k = 't_shovel')) $$, '22023', 'there is no answer to undo', 'nothing left to undo');
select public.market_answer((select v from ids where k = 't_shovel'), 'good');
select pg_temp.as_user('b0000000-0000-4000-8000-00000000fb01');
select is((public.market_answer((select v from ids where k = 't_shovel'), 'problem', 'Late by 20 minutes') ->> 'earned')::int, 10, 'both answered in time: Ben earns the trade Materials');
select is((public.market_my_trades() -> 0 ->> 'credited')::boolean, true, 'the trade is credited');
select is((public.market_answer((select v from ids where k = 't_shovel'), 'good') ->> 'my_answer'), 'problem', 'a second answer changes nothing');
select pg_temp.as_user('a0000000-0000-4000-8000-00000000fa01');
select is((public.market_my_trades() -> 0 ->> 'their_answer'), 'problem', 'both answered: ratings are revealed');
select is((public.market_my_trades() -> 0 ->> 'their_note'), null, 'but a problem note is never shown to the person it is about');
reset role;
select is((select note from market.reviews where author_id = 'b0000000-0000-4000-8000-00000000fb01' and trade_id = (select v from ids where k = 't_shovel')),
  'Late by 20 minutes', 'the problem note is kept for the operator');
set local role authenticated;
select pg_temp.as_user('a0000000-0000-4000-8000-00000000fa01');
select throws_ok($$ select public.market_undo_answer((select v from ids where k = 't_shovel')) $$,
  '22023', 'both sides have answered; this trade is final', 'no undo once both answered');
reset role;
select is((select count(*)::int from materials.entries where reason = 'trade'), 2, 'both sides earned the trade once');
select is((select count(*)::int from notify.outbox where kind = 'trade_checkin' and ref = (select v from ids where k = 't_shovel') and status = 'pending'),
  0, 'check-ins stop once each side has answered');
select is((market.trust_json('a0000000-0000-4000-8000-00000000fa01') ->> 'score')::int, 45, 'Ann''s trust: 50 + 5 confirmed − 10 problem rating');
select is((market.trust_json('b0000000-0000-4000-8000-00000000fb01') ->> 'score')::int, 60, 'Ben''s trust: 50 + 5 confirmed + 5 good rating');
select is((market.trust_json('a0000000-0000-4000-8000-00000000fa01') ->> 'neighbours')::int, 1, 'with one neighbour');
select is(social.related('a0000000-0000-4000-8000-00000000fa01', 'b0000000-0000-4000-8000-00000000fb01'), true, 'a confirmed trade is a relationship');
select is(jsonb_array_length(public.market_stalls()), 2, 'both traders get a stall');
select is((market.trade_day_counts(common.calgary_day(now())) ->> 'confirmed')::int, 1, 'operator metrics: one trade confirmed by both today');

-- Pair limit: the same two residents earn trade credit at most once per 30 days.
set local role authenticated;
select pg_temp.as_user('a0000000-0000-4000-8000-00000000fa01');
select public.market_create_listing(gen_random_uuid(), 'sell', 'Ice skates', 'Size 9, sharpened last week', 2000);
reset role;
insert into ids select 'skates', id from market.listings where title = 'Ice skates';
set local role authenticated;
select pg_temp.as_user('b0000000-0000-4000-8000-00000000fb01');
select public.market_start_trade(gen_random_uuid(), (select v from ids where k = 'skates'), 'Skates for my son?');
reset role;
insert into ids values ('t_skates', pg_temp.trade_of('skates', 'b0000000-0000-4000-8000-00000000fb01'));
set local role authenticated;
select pg_temp.as_user('a0000000-0000-4000-8000-00000000fa01');
select public.market_propose_deal((select v from ids where k = 't_skates'), 2000, 'safe_spot', 'cps-d8-midnapore', pg_temp.at(2, '12:00'));
select pg_temp.as_user('b0000000-0000-4000-8000-00000000fb01');
select public.market_accept_deal((select v from ids where k = 't_skates'));
reset role;
update market.trades set meet_at = now() - interval '2 hours' where id = (select v from ids where k = 't_skates');
set local role authenticated;
select pg_temp.as_user('a0000000-0000-4000-8000-00000000fa01');
select is((public.market_my_trades() -> 0 ->> 'pair_limited')::boolean, true, 'the trade knows the pair already earned credit this month');
select public.market_answer((select v from ids where k = 't_skates'), 'good');
select pg_temp.as_user('b0000000-0000-4000-8000-00000000fb01');
select is((public.market_answer((select v from ids where k = 't_skates'), 'good', 'Easy handover, thanks!') ->> 'earned')::int, 0, 'a second confirmed trade with the same neighbour earns nothing');
select pg_temp.as_user('a0000000-0000-4000-8000-00000000fa01');
select is((select x ->> 'their_note' from jsonb_array_elements(public.market_my_trades()) x where x ->> 'id' = (select v::text from ids where k = 't_skates')),
  'Easy handover, thanks!', 'a good note is shown to the other side');
reset role;
select is((select credited_at from market.trades where id = (select v from ids where k = 't_skates')), null, 'and is not credited');
select is((market.trust_json('a0000000-0000-4000-8000-00000000fa01') ->> 'confirmed')::int, 1, 'trust still counts one confirmed trade');

-- Privacy: a meeting is seen only by its two residents
set local role authenticated;
select pg_temp.as_user('c0000000-0000-4000-8000-00000000fc01');
select is(jsonb_array_length(public.market_my_trades()), 0, 'Cy sees no one else''s trades');
select is(jsonb_array_length(public.market_listing((select v from ids where k = 'boxes')) -> 'trades'), 0, 'nor on a listing');
reset role;

-- Reports: 3 qualified reporters hide a listing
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
select throws_ok($$ select public.market_answer((select v from ids where k = 't_shovel'), 'good') $$, '42501', null, 'anon cannot answer a trade');
select throws_ok($$ select public.market_propose_deal((select v from ids where k = 't_shovel'), 100, 'porch') $$, '42501', null, 'anon cannot propose a card');
reset role;

-- Houses: Lv7 needs verification (M2 hook now real)
select ok(accounts.is_verified('a0000000-0000-4000-8000-00000000fa01'), 'Ann counts as verified for houses and stages');

-- =============================================================================================
-- Chat, unread, a porch card on a giveaway, address sharing and cancel (Cy takes Ben's boxes)
set local role authenticated;
select pg_temp.as_user('c0000000-0000-4000-8000-00000000fc01');
select throws_ok($$ select public.market_start_trade(gen_random_uuid(), (select v from ids where k = 'boxes'), 'Interested!') $$,
  '42501', 'only verified residents can post or trade in the market', 'unverified Cy cannot start a trade chat');
reset role;
insert into verification.verified (user_id, community_code, calgary_day) values ('c0000000-0000-4000-8000-00000000fc01', 'RCK', common.calgary_day(now()));
set local role authenticated;
select pg_temp.as_user('c0000000-0000-4000-8000-00000000fc01');
select is((public.market_start_trade(gen_random_uuid(), (select v from ids where k = 'boxes'), 'Hi Ben, are the boxes still available?') ->> 'stage'),
  'chatting', 'verified Cy starts a 1:1 trade chat');
reset role;
insert into ids values ('t_boxes', pg_temp.trade_of('boxes', 'c0000000-0000-4000-8000-00000000fc01'));
create temp table cy_trust as select (market.trust_json('c0000000-0000-4000-8000-00000000fc01') ->> 'score')::int as score;
set local role authenticated;
select pg_temp.as_user('b0000000-0000-4000-8000-00000000fb01');
select is(public.market_unread_count(), 1, 'owner Ben sees 1 unread trade');
select is(jsonb_array_length(public.market_trade_messages((select v from ids where k = 't_boxes'))), 1, 'Ben reads Cy''s message');
select is(public.market_unread_count(), 0, 'reading trade messages clears unread count');
select is((public.market_send_message(gen_random_uuid(), (select v from ids where k = 't_boxes'), 'Yes! Please e-transfer a deposit? Just kidding, free!') -> 'warnings'),
  '["prepayment"]'::jsonb, 'scam warnings run on trade chat messages too');
select throws_ok($$ select public.market_share_pickup_address((select v from ids where k = 't_boxes'), 'Blue door') $$,
  '22023', 'agree on the card before sharing a pickup address', 'no address before an agreed card');
select is((public.market_propose_deal((select v from ids where k = 't_boxes'), null, 'porch', null, pg_temp.at(3, '16:00')) ->> 'stage'),
  'card', 'Ben (the giver) sends a front-door card, no price on a giveaway');
select pg_temp.as_user('c0000000-0000-4000-8000-00000000fc01');
select is((public.market_propose_deal((select v from ids where k = 't_boxes'), null, 'porch', null, pg_temp.at(3, '16:30')) ->> 'pickup_kind'),
  'porch', 'Cy may change the time and keep the giver''s front-door choice');
select pg_temp.as_user('b0000000-0000-4000-8000-00000000fb01');
select is((public.market_accept_deal((select v from ids where k = 't_boxes')) ->> 'i_give')::boolean, true, 'Ben accepts; he is the one handing over');
select pg_temp.as_user('c0000000-0000-4000-8000-00000000fc01');
select throws_ok($$ select public.market_share_pickup_address((select v from ids where k = 't_boxes'), 'My note') $$,
  '42501', 'only the person handing over the item shares a porch address', 'only the giver shares a porch address');
select pg_temp.as_user('b0000000-0000-4000-8000-00000000fb01');
select public.market_share_pickup_address((select v from ids where k = 't_boxes'), '48 Auburn Bay Green SE, blue porch box', 'now');
select pg_temp.as_user('c0000000-0000-4000-8000-00000000fc01');
select is((public.market_my_trades() -> 0 ->> 'pickup_note'), '48 Auburn Bay Green SE, blue porch box', 'Cy reads the shared porch address');
select is((public.market_cancel((select v from ids where k = 't_boxes')) ->> 'stage'), 'cancelled', 'either side can cancel an agreed trade');
select is((public.market_my_trades() -> 0 ->> 'pickup_note'), null, 'the address disappears at once');
select is((public.market_my_trades() -> 0 ->> 'cancelled_by_me')::boolean, true, 'Cy sees she cancelled');
select is((public.market_my_trades() -> 0 ->> 'unread')::boolean, false, 'her own cancel is not news to her');
select throws_ok($$ select public.market_send_message(gen_random_uuid(), (select v from ids where k = 't_boxes'), 'Wait, can we undo?') $$,
  '22023', 'this trade is closed for messaging', 'the chat closes once cancelled');
select throws_ok($$ select public.market_cancel((select v from ids where k = 't_boxes')) $$,
  '22023', 'this trade is already finished', 'a cancelled trade cannot be cancelled twice');
select is((public.market_listing((select v from ids where k = 'boxes')) -> 'listing' ->> 'pending'), 'false', 'the listing reopens after cancel');
select pg_temp.as_user('b0000000-0000-4000-8000-00000000fb01');
select is((select (x ->> 'cancelled_by_them')::boolean from jsonb_array_elements(public.market_my_trades()) x where x ->> 'id' = (select v::text from ids where k = 't_boxes')),
  true, 'Ben is told the other side cancelled');
select is((select (x ->> 'unread')::boolean from jsonb_array_elements(public.market_my_trades()) x where x ->> 'id' = (select v::text from ids where k = 't_boxes')),
  true, 'and the cancelled trade is unread for him');
select isnt((select x ->> 'ended_local' from jsonb_array_elements(public.market_my_trades()) x where x ->> 'id' = (select v::text from ids where k = 't_boxes')),
  null, 'with when it was cancelled');
select public.market_trade_messages((select v from ids where k = 't_boxes'));
select is((select (x ->> 'unread')::boolean from jsonb_array_elements(public.market_my_trades()) x where x ->> 'id' = (select v::text from ids where k = 't_boxes')),
  false, 'opening the chat clears it');
select is((select (x ->> 'live_chats')::int from jsonb_array_elements(public.market_my_listings()) x where x ->> 'id' = (select v::text from ids where k = 'boxes')),
  0, 'My listings: the giveaway is open again with no live chat');
select is((select (x ->> 'sold')::boolean from jsonb_array_elements(public.market_my_listings()) x where x ->> 'id' = (select v::text from ids where k = 'boxes')),
  false, 'and not sold');
select pg_temp.as_user('a0000000-0000-4000-8000-00000000fa01');
select is((select (x ->> 'sold')::boolean from jsonb_array_elements(public.market_my_listings()) x where x ->> 'title' = 'Snow shovel'),
  true, 'My listings keeps a sold listing, marked sold');
select is((select (x ->> 'unconfirmed')::boolean from jsonb_array_elements(public.market_my_listings()) x where x ->> 'title' = 'Snow shovel'),
  false, 'a sold listing is not waiting for a did-it-happen answer');
reset role;
select is((select count(*)::int from notify.outbox where kind = 'trade_cancelled' and ref = (select v from ids where k = 't_boxes')
           and user_id = 'b0000000-0000-4000-8000-00000000fb01' and status = 'pending'), 1, 'one cancel email to the other side');
select is((select count(*)::int from notify.outbox where kind = 'trade_cancelled' and ref = (select v from ids where k = 't_boxes')
           and user_id = 'c0000000-0000-4000-8000-00000000fc01'), 0, 'none to the one who cancelled');
set local role anon;
select throws_ok($$ select public.market_my_listings() $$, '42501', null, 'anon has no listings');
reset role;
select is((select count(*)::int from notify.outbox where kind in ('trade_reminder', 'trade_checkin') and ref = (select v from ids where k = 't_boxes') and status = 'pending'),
  0, 'cancelling stops its reminders and check-ins');
select is((market.trust_json('c0000000-0000-4000-8000-00000000fc01') ->> 'score')::int, (select score from cy_trust), 'cancelling does not lower trust');

-- =============================================================================================
-- A no-show (Ann's tires, Cy does not come) and its dispute variant
set local role authenticated;
select pg_temp.as_user('c0000000-0000-4000-8000-00000000fc01');
select public.market_start_trade(gen_random_uuid(), (select v from ids where k = 'tires'), 'Tires still here?');
reset role;
insert into ids values ('t_tires', pg_temp.trade_of('tires', 'c0000000-0000-4000-8000-00000000fc01'));
set local role authenticated;
select pg_temp.as_user('a0000000-0000-4000-8000-00000000fa01');
select public.market_propose_deal((select v from ids where k = 't_tires'), 40000, 'safe_spot', 'cps-d8-midnapore', pg_temp.at(1, '18:00'));
select pg_temp.as_user('c0000000-0000-4000-8000-00000000fc01');
select public.market_accept_deal((select v from ids where k = 't_tires'));
reset role;
update market.trades set meet_at = now() - interval '1 hour' where id = (select v from ids where k = 't_tires');
set local role authenticated;
select pg_temp.as_user('a0000000-0000-4000-8000-00000000fa01');
select is((public.market_no_show((select v from ids where k = 't_tires')) ->> 'status'), 'no_show', 'after the time, Ann reports Cy did not come');
reset role;
select is((market.trust_json('c0000000-0000-4000-8000-00000000fc01') ->> 'no_shows')::int, 1, 'Cy has one no-show');

-- Objection to the other side's confirmation, then a no-show claim against a confirmer = dispute only
set local role authenticated;
select pg_temp.as_user('a0000000-0000-4000-8000-00000000fa01');
select public.market_create_listing(gen_random_uuid(), 'free', 'Garden hose', 'Fifty feet, no leaks');
reset role;
insert into ids select 'hose', id from market.listings where title = 'Garden hose';
set local role authenticated;
select pg_temp.as_user('c0000000-0000-4000-8000-00000000fc01');
select public.market_start_trade(gen_random_uuid(), (select v from ids where k = 'hose'), 'Could I have the hose?');
reset role;
insert into ids values ('t_hose', pg_temp.trade_of('hose', 'c0000000-0000-4000-8000-00000000fc01'));
set local role authenticated;
select pg_temp.as_user('a0000000-0000-4000-8000-00000000fa01');
select public.market_propose_deal((select v from ids where k = 't_hose'), null, 'safe_spot', 'cps-d8-midnapore', pg_temp.at(1, '11:00'));
select pg_temp.as_user('c0000000-0000-4000-8000-00000000fc01');
select public.market_accept_deal((select v from ids where k = 't_hose'));
reset role;
update market.trades set meet_at = now() - interval '3 hours' where id = (select v from ids where k = 't_hose');
set local role authenticated;
select pg_temp.as_user('c0000000-0000-4000-8000-00000000fc01');
select public.market_answer((select v from ids where k = 't_hose'), 'good');
select pg_temp.as_user('a0000000-0000-4000-8000-00000000fa01');
select is((public.market_didnt_meet((select v from ids where k = 't_hose')) ->> 'stage'), 'check_in', 'Ann objects: the trade reopens as agreed');
select is((public.market_my_trades() -> 0 ->> 'disputed')::boolean, true, 'and is marked disputed');
select is((public.market_no_show((select v from ids where k = 't_hose')) ->> 'status'), 'cancelled', 'a no-show claim against someone who confirmed ends the trade');
reset role;
select is((market.trust_json('c0000000-0000-4000-8000-00000000fc01') ->> 'no_shows')::int, 1, 'without a no-show penalty');
select is((select count(*)::int from market.disputes where trade_id = (select v from ids where k = 't_hose')), 2, 'both steps are recorded as disputes');
select is((select status from market.listings where title = 'Garden hose'), 'open', 'the listing is open again');
select ok(exists (select 1 from jsonb_array_elements(market.trade_flags()) f where f ->> 'reason' = 'disputes' and f ->> 'name' = 'Cy'),
  'the operator sees a resident with repeated disputes');

-- =============================================================================================
-- Time windows: answers until 7 days after the meeting, undo and objection until 48 hours, auto-close at 48 hours
set local role authenticated;
select pg_temp.as_user('a0000000-0000-4000-8000-00000000fa01');
select public.market_create_listing(gen_random_uuid(), 'free', 'Bird feeder', 'Cedar, hangs from a branch');
select public.market_create_listing(gen_random_uuid(), 'free', 'Plant pots', 'A stack of clay pots');
reset role;
insert into ids select 'feeder', id from market.listings where title = 'Bird feeder';
insert into ids select 'pots', id from market.listings where title = 'Plant pots';
set local role authenticated;
select pg_temp.as_user('c0000000-0000-4000-8000-00000000fc01');
select public.market_start_trade(gen_random_uuid(), (select v from ids where k = 'feeder'), 'Feeder please?');
select public.market_start_trade(gen_random_uuid(), (select v from ids where k = 'pots'), 'Pots please?');
reset role;
insert into ids values ('t_feeder', pg_temp.trade_of('feeder', 'c0000000-0000-4000-8000-00000000fc01'));
insert into ids values ('t_pots', pg_temp.trade_of('pots', 'c0000000-0000-4000-8000-00000000fc01'));
set local role authenticated;
select pg_temp.as_user('a0000000-0000-4000-8000-00000000fa01');
select public.market_propose_deal((select v from ids where k = 't_feeder'), null, 'safe_spot', 'cps-d8-midnapore', pg_temp.at(1, '10:00'));
select public.market_propose_deal((select v from ids where k = 't_pots'), null, 'safe_spot', 'cps-d8-midnapore', pg_temp.at(1, '10:30'));
select pg_temp.as_user('c0000000-0000-4000-8000-00000000fc01');
select public.market_accept_deal((select v from ids where k = 't_feeder'));
select public.market_accept_deal((select v from ids where k = 't_pots'));
reset role;
-- Answer window: closed one minute after 7 days, open just before.
update market.trades set meet_at = now() - interval '7 days' - interval '1 minute' where id = (select v from ids where k = 't_pots');
set local role authenticated;
select pg_temp.as_user('c0000000-0000-4000-8000-00000000fc01');
select throws_ok($$ select public.market_answer((select v from ids where k = 't_pots'), 'good') $$,
  '22023', 'the answer window for this trade has closed', 'no answer more than 7 days after the meeting');
reset role;
update market.trades set meet_at = now() - interval '7 days' + interval '5 minutes' where id = (select v from ids where k = 't_pots');
set local role authenticated;
select pg_temp.as_user('c0000000-0000-4000-8000-00000000fc01');
select is((public.market_answer((select v from ids where k = 't_pots'), 'good') ->> 'status'), 'completed', 'an answer just inside 7 days still counts');
select throws_ok($$ select public.market_undo_answer((select v from ids where k = 't_pots')) $$,
  '22023', 'the undo window has closed', 'no undo more than 48 hours after the meeting');
select pg_temp.as_user('a0000000-0000-4000-8000-00000000fa01');
select throws_ok($$ select public.market_didnt_meet((select v from ids where k = 't_pots')) $$,
  '22023', 'the time to object has passed', 'no objection more than 48 hours after the meeting');
reset role;
-- Auto-close: not at 47 hours, yes at 49 hours.
update market.trades set meet_at = now() - interval '47 hours' where id = (select v from ids where k = 't_feeder');
select market.auto_close_trades();
select is((select status from market.trades where id = (select v from ids where k = 't_feeder')), 'confirmed', '47 hours after the meeting: still open');
update market.trades set meet_at = now() - interval '49 hours' where id = (select v from ids where k = 't_feeder');
select cmp_ok(market.auto_close_trades(), '>=', 1, '49 hours after the meeting, unanswered trades auto-close');
select is((select status || '/' || auto_closed::text from market.trades where id = (select v from ids where k = 't_feeder')), 'completed/true', 'closed by time');
select is((select status from market.listings where title = 'Bird feeder'), 'closed', 'the listing closes');
set local role authenticated;
select pg_temp.as_user('a0000000-0000-4000-8000-00000000fa01');
select is((select (x ->> 'can_relist')::boolean from jsonb_array_elements(public.market_my_trades()) x where x ->> 'id' = (select v from ids where k = 't_feeder')::text),
  true, 'the seller is asked: sold, or relist?');
select is((select (x ->> 'unconfirmed')::boolean::text || '/' || (x ->> 'sold') from jsonb_array_elements(public.market_my_listings()) x where x ->> 'title' = 'Bird feeder'),
  'true/false', 'My listings: closed by time with no answer is "did it happen?", not sold');
select is((public.market_didnt_meet((select v from ids where k = 't_feeder')) ->> 'status'), 'cancelled', 'didn''t happen: the trade ends');
reset role;
select is((select status from market.listings where title = 'Bird feeder'), 'open', 'and the listing is open again');

-- =============================================================================================
-- Porch address revealed 1 hour before, Pending blocks others, a changed card after agreement
set local role authenticated;
select pg_temp.as_user('a0000000-0000-4000-8000-00000000fa01');
select public.market_create_listing('e0000000-0000-4000-8000-0000000000d1', 'sell', 'Brass storm lanterns', 'Set of four, work great', 2500);
reset role;
insert into ids select 'lanterns', id from market.listings where title = 'Brass storm lanterns';
set local role authenticated;
select pg_temp.as_user('c0000000-0000-4000-8000-00000000fc01');
select public.market_start_trade(gen_random_uuid(), (select v from ids where k = 'lanterns'), 'Are these still available?');
select pg_temp.as_user('b0000000-0000-4000-8000-00000000fb01');
select public.market_start_trade(gen_random_uuid(), (select v from ids where k = 'lanterns'), 'I would like the lanterns too');
reset role;
insert into ids values ('t_lan_cy', pg_temp.trade_of('lanterns', 'c0000000-0000-4000-8000-00000000fc01'));
insert into ids values ('t_lan_ben', pg_temp.trade_of('lanterns', 'b0000000-0000-4000-8000-00000000fb01'));
set local role authenticated;
select pg_temp.as_user('a0000000-0000-4000-8000-00000000fa01');
select public.market_propose_deal((select v from ids where k = 't_lan_ben'), 2500, 'safe_spot', 'cps-d8-midnapore', pg_temp.at(2, '12:00'));
select pg_temp.as_user('b0000000-0000-4000-8000-00000000fb01');
select public.market_propose_deal((select v from ids where k = 't_lan_ben'), 2500, 'safe_spot', 'cps-d8-midnapore', pg_temp.at(2, '13:00'));
select pg_temp.as_user('a0000000-0000-4000-8000-00000000fa01');
select public.market_propose_deal((select v from ids where k = 't_lan_cy'), 2500, 'porch', null, pg_temp.at(2, '17:00'));
select pg_temp.as_user('c0000000-0000-4000-8000-00000000fc01');
select public.market_accept_deal((select v from ids where k = 't_lan_cy'));
select pg_temp.as_user('a0000000-0000-4000-8000-00000000fa01');
select throws_ok($$ select public.market_accept_deal((select v from ids where k = 't_lan_ben')) $$,
  '22023', 'another trade is already confirmed on this listing', 'a second buyer''s card cannot be accepted while Pending');
select is((public.market_share_pickup_address((select v from ids where k = 't_lan_cy'), '14 Mahogany Way SE, blue porch bin', '1h_before') ->> 'pickup_note'),
  '14 Mahogany Way SE, blue porch bin', 'the giver sees her own address even when it reveals 1 hour before');
select pg_temp.as_user('b0000000-0000-4000-8000-00000000fb01');
select throws_ok($$ select public.market_propose_deal((select v from ids where k = 't_lan_ben'), 2400, 'safe_spot', 'cps-d8-midnapore', pg_temp.at(2, '14:00')) $$,
  '22023', 'this listing is pending pickup with another neighbour', 'no new card while another neighbour holds the listing');
select is((public.market_my_trades() -> 0 ->> 'listing_pending_other')::boolean, true, 'Ben sees the listing is pending with someone else');
select is((public.market_my_trades() -> 0 ->> 'pending_with_name'), null, 'but a buyer never learns who holds it');
select pg_temp.as_user('a0000000-0000-4000-8000-00000000fa01');
select isnt((select x ->> 'pending_with_name' from jsonb_array_elements(public.market_my_trades()) x where x ->> 'id' = (select v::text from ids where k = 't_lan_ben')),
  null, 'the seller sees who the listing is pending with in the other chat');
select is((select x ->> 'pending_with_name' from jsonb_array_elements(public.market_my_trades()) x where x ->> 'id' = (select v::text from ids where k = 't_lan_ben')),
  (select x ->> 'with_name' from jsonb_array_elements(public.market_my_trades()) x where x ->> 'id' = (select v::text from ids where k = 't_lan_cy')),
  'by the same name as her chat with that neighbour');
select pg_temp.as_user('d0000000-0000-4000-8000-00000000fd01');
reset role;
insert into market.adults (user_id, wording_version) values ('d0000000-0000-4000-8000-00000000fd01', 'v1');
insert into verification.verified (user_id, community_code, calgary_day) values ('d0000000-0000-4000-8000-00000000fd01', 'MAH', common.calgary_day(now()));
set local role authenticated;
select pg_temp.as_user('d0000000-0000-4000-8000-00000000fd01');
select throws_ok($$ select public.market_start_trade(gen_random_uuid(), (select v from ids where k = 'lanterns'), 'Can I buy too?') $$,
  '22023', 'this listing is pending pickup with another neighbour', 'a new buyer cannot start while Pending');
select pg_temp.as_user('c0000000-0000-4000-8000-00000000fc01');
select is((select x ->> 'pickup_note_locked' from jsonb_array_elements(public.market_my_trades()) x where x ->> 'id' = (select v from ids where k = 't_lan_cy')::text),
  'true', 'Cy sees the address locked until 1 hour before');
reset role;
update market.trades set meet_at = now() + interval '30 minutes' where id = (select v from ids where k = 't_lan_cy');
set local role authenticated;
select pg_temp.as_user('c0000000-0000-4000-8000-00000000fc01');
select is((select x ->> 'pickup_note' from jsonb_array_elements(public.market_my_trades()) x where x ->> 'id' = (select v from ids where k = 't_lan_cy')::text),
  '14 Mahogany Way SE, blue porch bin', 'within 1 hour of pickup, the address unlocks');
select is((public.market_propose_deal((select v from ids where k = 't_lan_cy'), 2500, 'safe_spot', 'cps-d8-midnapore', pg_temp.at(3, '12:00')) ->> 'stage'),
  'card', 'a changed card after agreement waits for acceptance');
select is((public.market_my_trades() -> 0 ->> 'pickup_note'), null, 'the changed card clears the address');
reset role;
select is((select status from market.trades where id = (select v from ids where k = 't_lan_cy')), 'confirmed', 'the listing stays held while the change is pending');
select is((select count(*)::int from notify.outbox where ref = (select v from ids where k = 't_lan_cy') and status = 'pending'), 0, 'reminders for the old time stop');
set local role authenticated;
select pg_temp.as_user('a0000000-0000-4000-8000-00000000fa01');
select is((public.market_accept_deal((select v from ids where k = 't_lan_cy')) ->> 'stage'), 'agreed', 'Ann accepts the change');
reset role;
select is((select count(*)::int from notify.outbox where kind = 'trade_reminder' and ref = (select v from ids where k = 't_lan_cy') and status = 'pending'),
  4, 'reminders for the new time are queued');

-- Coarse seller response-time bucket: null below 3 reply samples
select is(market.reply_bucket('b0000000-0000-4000-8000-00000000fb01'), null, 'reply_bucket is null with fewer than 3 reply samples');

-- Two-tier retention purge: 24h erases pickup_note; 30d deletes messages on clean ended trades, holds disputed ones
update market.trades set ended_at = now() - interval '25 hours', pickup_note = 'old note' where id = (select v from ids where k = 't_boxes');
select cmp_ok((market.purge_expired_data() ->> 'erased_notes')::int, '>=', 1, '24h after a trade ends, the porch note is erased');
select is((select pickup_note from market.trades where id = (select v from ids where k = 't_boxes')), null, 'the porch note is null in the database');
insert into market.messages (trade_id, sender_id, action_id, body, calgary_day)
values ((select v from ids where k = 't_tires'), 'a0000000-0000-4000-8000-00000000fa01', gen_random_uuid(), 'Where are you?', common.calgary_day(now())),
       ((select v from ids where k = 't_hose'), 'a0000000-0000-4000-8000-00000000fa01', gen_random_uuid(), 'I am here', common.calgary_day(now()));
update market.trades set ended_at = now() - interval '31 days'
where id in ((select v from ids where k = 't_boxes'), (select v from ids where k = 't_tires'), (select v from ids where k = 't_hose'));
select is((market.purge_expired_data() ->> 'deleted_messages')::int, 2, '30d purge deletes messages on the clean ended trade only');
select is((select count(*)::int from market.messages where trade_id in ((select v from ids where k = 't_tires'), (select v from ids where k = 't_hose'))),
  4, 'no-show and disputed trades keep their messages');

-- =============================================================================================
-- Live trade chat signals (v2.12 §19.4.4): private Broadcast per resident with only the trade id.
-- The CI database job runs Postgres without the Realtime service, so these skip there.
create or replace function pg_temp.rt_count(p_user text, p_trade uuid, p_event text) returns integer language plpgsql as $$
declare n integer;
begin
  if to_regclass('realtime.messages') is null then return null; end if;
  execute 'select count(*)::int from realtime.messages where topic = $1 and payload ->> ''trade_id'' = $2::text and event = $3'
    into n using 'market:user:' || p_user, p_trade, p_event;
  return n;
end $$;
create or replace function pg_temp.rt_payload(p_user text, p_trade uuid) returns jsonb language plpgsql as $$
declare j jsonb;
begin
  if to_regclass('realtime.messages') is null then return null; end if;
  execute 'select payload - ''id'' from realtime.messages where topic = $1 and payload ->> ''trade_id'' = $2::text order by inserted_at desc limit 1'
    into j using 'market:user:' || p_user, p_trade;
  return j;
end $$;
-- Rows a signed-in resident can read on a channel topic (Realtime RLS).
create or replace function pg_temp.rt_visible(p_topic text) returns integer language plpgsql as $$
declare n integer;
begin
  if to_regclass('realtime.messages') is null then return null; end if;
  perform set_config('realtime.topic', p_topic, true);
  execute 'select count(*)::int from realtime.messages where topic = $1' into n using p_topic;
  return n;
end $$;
create temp table rt_on as select to_regprocedure('realtime.send(jsonb,text,text,boolean)') is not null as on_;
grant select on rt_on to authenticated;

set local role authenticated;
select pg_temp.as_user('a0000000-0000-4000-8000-00000000fa01');
select public.market_create_listing('e0000000-0000-4000-8000-0000000000e1', 'sell', 'Live test lamp', 'Brass lamp for the live chat test', 1800);
reset role;
insert into ids select 'livelamp', id from market.listings where title = 'Live test lamp';
set local role authenticated;
select pg_temp.as_user('b0000000-0000-4000-8000-00000000fb01');
select public.market_start_trade(gen_random_uuid(), (select v from ids where k = 'livelamp'), 'Ben here — is the lamp available?');
select pg_temp.as_user('c0000000-0000-4000-8000-00000000fc01');
select public.market_start_trade(gen_random_uuid(), (select v from ids where k = 'livelamp'), 'Cy here — I would like the lamp');
reset role;
insert into ids values ('live_cy', pg_temp.trade_of('livelamp', 'c0000000-0000-4000-8000-00000000fc01'));
insert into ids values ('live_ben', pg_temp.trade_of('livelamp', 'b0000000-0000-4000-8000-00000000fb01'));

select case when (select on_ from rt_on)
  then is(pg_temp.rt_count('a0000000-0000-4000-8000-00000000fa01', (select v from ids where k = 'live_cy'), 'trade_message'), 1, 'seller gets a live signal for the buyer''s first message')
  else skip('Realtime not running', 1) end;
select case when (select on_ from rt_on)
  then is(pg_temp.rt_payload('a0000000-0000-4000-8000-00000000fa01', (select v from ids where k = 'live_cy')),
          jsonb_build_object('trade_id', (select v from ids where k = 'live_cy')), 'the live signal carries only the trade id (no message text)')
  else skip('Realtime not running', 1) end;

create temp table rt_before as select pg_temp.rt_count('c0000000-0000-4000-8000-00000000fc01', (select v from ids where k = 'live_cy'), 'trade_update') as n;
set local role authenticated;
select pg_temp.as_user('a0000000-0000-4000-8000-00000000fa01');
select jsonb_array_length(public.market_trade_messages((select v from ids where k = 'live_cy')));
reset role;
select case when (select on_ from rt_on)
  then is(pg_temp.rt_count('c0000000-0000-4000-8000-00000000fc01', (select v from ids where k = 'live_cy'), 'trade_update'), (select n from rt_before), 'reading messages (read receipt only) sends no signal')
  else skip('Realtime not running', 1) end;

set local role authenticated;
select pg_temp.as_user('a0000000-0000-4000-8000-00000000fa01');
select public.market_propose_deal((select v from ids where k = 'live_cy'), 1800, 'safe_spot', 'cps-d8-midnapore', pg_temp.at(2, '11:00'));
reset role;
select case when (select on_ from rt_on)
  then cmp_ok(pg_temp.rt_count('c0000000-0000-4000-8000-00000000fc01', (select v from ids where k = 'live_cy'), 'trade_update'), '>', (select n from rt_before), 'the buyer gets a live signal when the seller sends a card')
  else skip('Realtime not running', 1) end;

create temp table rt_ben_before as select pg_temp.rt_count('b0000000-0000-4000-8000-00000000fb01', (select v from ids where k = 'live_ben'), 'trade_update') as n;
set local role authenticated;
select pg_temp.as_user('c0000000-0000-4000-8000-00000000fc01');
select public.market_accept_deal((select v from ids where k = 'live_cy'));
reset role;
select case when (select on_ from rt_on)
  then cmp_ok(pg_temp.rt_count('b0000000-0000-4000-8000-00000000fb01', (select v from ids where k = 'live_ben'), 'trade_update'), '>', (select n from rt_ben_before), 'another buyer on the listing gets a live signal when it becomes pending')
  else skip('Realtime not running', 1) end;

set local role authenticated;
select pg_temp.as_user('c0000000-0000-4000-8000-00000000fc01');
select case when (select on_ from rt_on)
  then cmp_ok(pg_temp.rt_visible('market:user:c0000000-0000-4000-8000-00000000fc01'), '>', 0, 'a resident can receive on their own market channel')
  else skip('Realtime not running', 1) end;
select case when (select on_ from rt_on)
  then is(pg_temp.rt_visible('market:user:a0000000-0000-4000-8000-00000000fa01'), 0, 'a resident cannot receive on another resident''s market channel')
  else skip('Realtime not running', 1) end;
reset role;

select * from finish();
rollback;
