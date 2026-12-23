-- Module: market — the safe marketplace (requirement §13, §11, §6.1): closed until the switch, 18+
-- declaration, verified-only posting and trading, prohibited items refused, scam warnings, near/Calgary
-- scope, and the Karrot-style trade flow of v2.17 (docs/market-trade-workflow.md scenarios A–F): handover on
-- the listing, optional appointments, Reserved / Done set by the giver with app prompts, "Tell me
-- if it's available again", pickup addresses (v2.18), optional reviews, trust without Materials, no-show reports,
-- end reasons (closed, sold elsewhere, removed, blocked, left, quiet), stalls, retention, live signals.
begin;
select plan(223);

delete from market.reports; delete from market.watchers; delete from market.no_shows; delete from market.reviews; delete from market.trades;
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
select hasnt_table('market', 'spots', 'no safe-spot list any more (v2.18): people type the place');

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
select is((public.market_create_listing('e0000000-0000-4000-8000-000000000001', 'free', 'Moving boxes', 'About twenty sturdy boxes, come and take them') -> 'listing' ->> 'handover'),
  'home', 'a giveaway; handover defaults to pickup at the giver''s place');
select is((public.market_create_listing('e0000000-0000-4000-8000-000000000001', 'free', 'Moving boxes', 'About twenty sturdy boxes, come and take them') -> 'listing' ->> 'title'),
  'Moving boxes', 'the same action id returns the same listing');
select is((public.market_create_listing(gen_random_uuid(), 'looking', 'Looking for a crib', 'For our new baby, anything clean') -> 'listing' ->> 'kind'),
  'looking', 'a looking-for post');
select is((public.market_create_listing(gen_random_uuid(), 'free', 'Old chairs', 'Two chairs free, pick up anytime', null, 'either') -> 'listing' ->> 'pay_cash')::boolean,
  false, 'a giveaway takes no payment');
select throws_ok($$ select public.market_create_listing(gen_random_uuid(), 'free', 'Garden hose', 'Twenty metres', null, 'drone') $$,
  '22023', 'choose pickup at your place, meeting somewhere else, or both', 'handover is home, meet or either');
select throws_ok($$ select public.market_create_listing(gen_random_uuid(), 'sell', 'Garden hose', 'Twenty metres', 1000, 'home', false, false) $$,
  '22023', 'choose cash, e-Transfer or both', 'a sale accepts at least one way to pay');
reset role;
select is((select handover from market.listings where title = 'Looking for a crib'), 'either', 'a looking-for listing has no handover choice (stored as either)');
select is((select count(*)::int from materials.entries where reason in ('market_post', 'trade')), 0, 'the market gives no Materials (v2.17)');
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
select is((public.market_create_listing('e0000000-0000-4000-8000-000000000002', 'sell', 'Snow shovel', 'Barely used, ergonomic handle', 1500, 'meet', true, true) -> 'listing' ->> 'price_cents')::int,
  1500, 'verified Ann sells a shovel for $15');
select is((public.market_create_listing('e0000000-0000-4000-8000-000000000003', 'sell', 'Winter tires', 'Please e-transfer a deposit first and I will hold them', 40000, 'either') -> 'listing' -> 'warnings'),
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

-- Residents, and reading a chat as one of its residents (superuser).
create or replace function pg_temp.ann() returns uuid language sql as $$ select 'a0000000-0000-4000-8000-00000000fa01'::uuid $$;
create or replace function pg_temp.ben() returns uuid language sql as $$ select 'b0000000-0000-4000-8000-00000000fb01'::uuid $$;
create or replace function pg_temp.cy() returns uuid language sql as $$ select 'c0000000-0000-4000-8000-00000000fc01'::uuid $$;
create or replace function pg_temp.v(k text) returns uuid language sql as $$ select v from ids where k = $1 $$;
create or replace function pg_temp.tj(k text, u uuid) returns jsonb language sql as $$
  select market.trade_json(t, u) from market.trades t where t.id = (select v from ids where ids.k = $1)
$$;
create or replace function pg_temp.lj(k text, u uuid) returns jsonb language sql as $$
  select market.listing_json(l, u) from market.listings l where l.id = (select v from ids where ids.k = $1)
$$;
create or replace function pg_temp.reminders(k text) returns integer language sql as $$
  select count(*)::int from notify.outbox where kind = 'trade_reminder' and ref = (select v from ids where ids.k = $1) and status = 'pending'
$$;
create or replace function pg_temp.cancel_mails(k text, u uuid) returns integer language sql as $$
  select count(*)::int from notify.outbox where kind = 'trade_cancelled' and ref = (select v from ids where ids.k = $1) and user_id = u
$$;
grant execute on function pg_temp.v(text) to authenticated;
-- Cy is verified too, so three residents can trade.
insert into verification.verified (user_id, community_code, calgary_day) values ('c0000000-0000-4000-8000-00000000fc01', 'RCK', common.calgary_day(now()));

-- =============================================================================================
-- A1: sell, meet somewhere else. Ben buys Ann's shovel: chat → appointment → OK → reserve → done → reviews.
set local role authenticated;
select pg_temp.as_user('b0000000-0000-4000-8000-00000000fb01');
select is((public.market_listing(pg_temp.v('shovel')) -> 'listing' ->> 'pay_cash')::boolean, true, 'the listing accepts cash');
select is((public.market_listing(pg_temp.v('shovel')) -> 'listing' ->> 'pay_etransfer')::boolean, true, 'and e-Transfer');
select is((public.market_start_trade(gen_random_uuid(), pg_temp.v('shovel'), 'Hi Ann, is the shovel still available?') ->> 'status'),
  'live', 'a trade starts as a live chat');
reset role;
insert into ids values ('t_shovel', pg_temp.trade_of('shovel', pg_temp.ben()));
select is(pg_temp.tj('t_shovel', pg_temp.ben()) -> 'appointment', 'null'::jsonb, 'no appointment yet (it is optional)');
select is(pg_temp.tj('t_shovel', pg_temp.ben()) ->> 'listing_state', 'open', 'the listing is open');
select is((pg_temp.tj('t_shovel', pg_temp.ann()) ->> 'i_give')::boolean, true, 'Ann (the seller) is the giver');
select is((pg_temp.tj('t_shovel', pg_temp.ann()) ->> 'unread')::boolean, true, 'a new chat is unread for Ann');
select ok((pg_temp.tj('t_shovel', pg_temp.ben()) ->> 'suggest_day' || ' ' || (pg_temp.tj('t_shovel', pg_temp.ben()) ->> 'suggest_time'))::timestamp
  at time zone 'America/Edmonton' > now() + interval '1 hour 58 minutes', 'the suggested time is about two hours ahead or later');
set local role authenticated;
select pg_temp.as_user('b0000000-0000-4000-8000-00000000fb01');
select throws_ok($$ select public.market_reserve(pg_temp.v('t_shovel')) $$, '42501', 'only the person handing over the item reserves it', 'the buyer cannot reserve');
select throws_ok($$ select public.market_complete(pg_temp.v('shovel'), pg_temp.v('t_shovel')) $$, '42501', 'only the person handing over the item marks it done', 'the buyer cannot mark it done');
select pg_temp.as_user('c0000000-0000-4000-8000-00000000fc01');
select throws_ok($$ select public.market_end_chat(pg_temp.v('t_shovel')) $$, 'P0002', 'trade not found', 'others cannot touch the chat');
select pg_temp.as_user('a0000000-0000-4000-8000-00000000fa01');
select is((public.market_reserve(pg_temp.v('t_shovel')) ->> 'listing_state'), 'reserved_me', 'Ann reserves it for Ben');
select throws_ok($$ select public.market_share_pickup_address(pg_temp.v('t_shovel'), '1 Mahogany Blvd') $$,
  '22023', 'this listing is for meeting somewhere else', 'no address on a meet-only listing');
reset role;
select is((pg_temp.tj('t_shovel', pg_temp.ben()) ->> 'unread')::boolean, true, 'Ben sees it reserved for him (unread)');
select is((select count(*)::int from notify.outbox where kind = 'trade_checkin'), 0, 'and no after-meeting check-ins (v2.17)');
set local role authenticated;
select pg_temp.as_user('c0000000-0000-4000-8000-00000000fc01');
select is((public.market_listing(pg_temp.v('shovel')) -> 'listing' ->> 'reserved')::boolean, true, 'others see Reserved');
select throws_ok($$ select public.market_start_trade(gen_random_uuid(), pg_temp.v('shovel'), 'Is it still there?') $$,
  '22023', 'this listing is reserved for another neighbour', 'a reserved listing takes no new chats');
select is((public.market_watch(pg_temp.v('shovel'), true) ->> 'watching')::boolean, true, 'Cy taps "Tell me if it''s available again"');
select pg_temp.as_user('a0000000-0000-4000-8000-00000000fa01');
select throws_ok($$ select public.market_watch(pg_temp.v('shovel'), true) $$, '22023', 'this is your own listing', 'not on my own listing');
reset role;
select is(pg_temp.tj('t_shovel', pg_temp.ann()) ->> 'prompt', null, 'no question on the day of reserving');
select is((pg_temp.tj('t_shovel', pg_temp.ben()) ->> 'can_release')::boolean, true, 'Ben may tap "I can''t make it"');
update market.listings set reserved_at = now() - interval '25 hours' where id = pg_temp.v('shovel');
select is(pg_temp.tj('t_shovel', pg_temp.ann()) ->> 'prompt', 'sold_check', 'a day after reserving: "Did you sell it to Ben?" (v2.23)');
select is(pg_temp.tj('t_shovel', pg_temp.ben()) ->> 'prompt', 'received_check', 'and the buyer is asked "Did you get the item?" (v2.27)');
set local role authenticated;
select pg_temp.as_user('a0000000-0000-4000-8000-00000000fa01');
select is((select (x ->> 'needs_me')::boolean from jsonb_array_elements(public.market_my_listings()) x where x ->> 'title' = 'Snow shovel'), true,
  'My listings marks the shovel as waiting for Ann');
select is((select x ->> 'reserved_with' from jsonb_array_elements(public.market_my_listings()) x where x ->> 'title' = 'Snow shovel'), 'Ben',
  'and says who it is reserved for');
select is((public.market_complete(pg_temp.v('shovel'), pg_temp.v('t_shovel')) -> 'trade' ->> 'status'), 'done', 'Ann marks it Sold to Ben');
select throws_ok($$ select public.market_complete(pg_temp.v('shovel'), null) $$, '22023', 'this listing is already closed', 'only once');
reset role;
select is((select status from market.listings where title = 'Snow shovel'), 'closed', 'the listing leaves Browse');
select is((select count(*)::int from market.watchers where listing_id = pg_temp.v('shovel')), 0, '"tell me" requests end with the listing');
select is(pg_temp.tj('t_shovel', pg_temp.ben()) ->> 'listing_state', 'done_me', 'Ben sees it went to him');
select is((pg_temp.tj('t_shovel', pg_temp.ben()) ->> 'unread')::boolean, true, 'which is news for Ben');
select is((pg_temp.tj('t_shovel', pg_temp.ben()) ->> 'can_review')::boolean, true, 'Ben may review');
select ok(not (pg_temp.tj('t_shovel', pg_temp.ben()) ? 'can_not_me'), 'there is no "Not me" any more (v2.25)');
select is((market.trust_json(pg_temp.ann()) ->> 'completed')::int, 0, 'a trade marked done counts only once the receiver confirms it (v2.25)');
select is((select count(*)::int from notify.outbox where ref = pg_temp.v('t_shovel') and kind = 'trade_reminder' and status = 'pending'), 0,
  'reminders stop once it is done');
set local role authenticated;
select pg_temp.as_user('b0000000-0000-4000-8000-00000000fb01');
select ok((public.market_send_message(gen_random_uuid(), pg_temp.v('t_shovel'), 'Thanks again!') ->> 'id') is not null, 'the chat stays open after Done');
select throws_ok($$ select public.market_review(pg_temp.v('t_shovel'), null) $$, '22023', 'say 👍 or 😕', 'a review is 👍 or 😕');
select is((public.market_review(pg_temp.v('t_shovel'), true, 'Great seller, on time') ->> 'my_review'), 'good', 'Ben leaves 👍 with a note');
select throws_ok($$ select public.market_review(pg_temp.v('t_shovel'), true) $$, '22023', 'you already reviewed this trade', 'one review each');
reset role;
select is(pg_temp.tj('t_shovel', pg_temp.ann()) ->> 'their_review', null, 'Ann does not see it before she reviews (or 7 days)');
select is((market.trust_json(pg_temp.ann()) ->> 'neighbours')::int, 0, 'and it does not count before it is revealed');
select is((select note_public from market.reviews where trade_id = pg_temp.v('t_shovel') and author_id = pg_temp.ben()), true,
  'a 👍 note written from v2.17 may be shown on the house');
set local role authenticated;
select pg_temp.as_user('a0000000-0000-4000-8000-00000000fa01');
select is((public.market_review(pg_temp.v('t_shovel'), false, 'Haggled a lot at the door') ->> 'their_note'), 'Great seller, on time',
  'once both wrote, Ann sees Ben''s 👍 note');
reset role;
select is(pg_temp.tj('t_shovel', pg_temp.ben()) ->> 'their_review', 'problem', 'Ben sees only that Ann had a problem');
select is(pg_temp.tj('t_shovel', pg_temp.ben()) ->> 'their_note', null, 'never the 😕 note');
select is((market.trust_json(pg_temp.ann()) ->> 'neighbours')::int, 1, 'Ann: 👍 from one neighbour');
select is((market.trust_json(pg_temp.ann()) ->> 'completed')::int, 1, 'Ann: one completed trade');
select is((market.trust_json(pg_temp.ben()) ->> 'neighbours')::int, 0, 'a 😕 never counts');
select ok(not (market.trust_json(pg_temp.ben()) ? 'bad') and not (market.trust_json(pg_temp.ben()) ? 'no_shows'), 'trust carries no 😕 or no-show counts');
select is((select count(*)::int from materials.entries where reason = 'trade'), 0, 'a trade earns no Materials');
select is((public.market_stalls() -> 0 ->> 'name'), 'Ann', 'Ann gets a market stall for 👍 from a neighbour');
select is((public.market_stalls() -> 0 ->> 'tier')::int, 1, 'tier 1');
select ok(social.related(pg_temp.ann(), pg_temp.ben()), 'a completed trade is a relationship (decoration gifts)');
select is((market.trade_day_counts(common.calgary_day(now())) ->> 'completed')::int, 1, 'operator numbers: one completed today');

-- A3/A4 and different neighbours: Ann sells skates to Ben with no appointment and no reservation.
set local role authenticated;
select pg_temp.as_user('a0000000-0000-4000-8000-00000000fa01');
select public.market_create_listing(gen_random_uuid(), 'sell', 'Ice skates', 'Size 9, sharpened last week', 2000, 'either');
reset role;
insert into ids select 'skates', id from market.listings where title = 'Ice skates';
set local role authenticated;
select pg_temp.as_user('b0000000-0000-4000-8000-00000000fb01');
select public.market_start_trade(gen_random_uuid(), pg_temp.v('skates'), 'Skates for my son? I can come at 5.');
reset role;
insert into ids values ('t_skates', pg_temp.trade_of('skates', pg_temp.ben()));
set local role authenticated;
select pg_temp.as_user('a0000000-0000-4000-8000-00000000fa01');
select is((public.market_complete(pg_temp.v('skates'), pg_temp.v('t_skates')) -> 'listing' ->> 'done')::boolean, true,
  'Done straight from Open, without an appointment or a reservation');
select pg_temp.as_user('b0000000-0000-4000-8000-00000000fb01');
select public.market_review(pg_temp.v('t_skates'), true);
reset role;
update market.listings set done_at = now() - interval '8 days' where id = pg_temp.v('skates');
select is(pg_temp.tj('t_skates', pg_temp.ann()) ->> 'their_review', 'good', 'a one-sided review is revealed after 7 days');
select is((market.trust_json(pg_temp.ann()) ->> 'neighbours')::int, 1, 'two 👍 from the same neighbour count once');
select is((market.trust_json(pg_temp.ann()) ->> 'completed')::int, 2, 'two completed trades');
update market.listings set done_at = now() - interval '31 days' where id = pg_temp.v('skates');
set local role authenticated;
select pg_temp.as_user('a0000000-0000-4000-8000-00000000fa01');
select throws_ok($$ select public.market_review(pg_temp.v('t_skates'), true) $$, '22023', 'the time to review this trade has passed', 'reviews only within 30 days');
reset role;

-- A5: sold outside the app. Cy's chat ends "Sold to another neighbour".
set local role authenticated;
select pg_temp.as_user('a0000000-0000-4000-8000-00000000fa01');
select public.market_create_listing(gen_random_uuid(), 'sell', 'Ice scraper', 'Long handle, brush on the end', 500, 'either');
reset role;
insert into ids select 'scraper', id from market.listings where title = 'Ice scraper';
set local role authenticated;
select pg_temp.as_user('c0000000-0000-4000-8000-00000000fc01');
select public.market_start_trade(gen_random_uuid(), pg_temp.v('scraper'), 'I could use a scraper');
reset role;
insert into ids values ('t_scraper', pg_temp.trade_of('scraper', pg_temp.cy()));
update market.trades set other_read_at = now() - interval '1 minute' where id = pg_temp.v('t_scraper');
set local role authenticated;
select pg_temp.as_user('a0000000-0000-4000-8000-00000000fa01');
select is((public.market_complete(pg_temp.v('scraper')) -> 'listing' ->> 'done_outside')::boolean, true, 'Ann sold it to someone outside the app');
reset role;
select is(pg_temp.tj('t_scraper', pg_temp.cy()) ->> 'end_reason', 'sold_elsewhere', 'Cy''s chat ends as sold to another neighbour');
select is((pg_temp.tj('t_scraper', pg_temp.cy()) ->> 'unread')::boolean, true, 'which Cy is told about');
select is((pg_temp.tj('t_scraper', pg_temp.cy()) ->> 'can_review')::boolean, false, 'Cy cannot review it');
set local role authenticated;
select pg_temp.as_user('c0000000-0000-4000-8000-00000000fc01');
select throws_ok($$ select public.market_send_message(gen_random_uuid(), pg_temp.v('t_scraper'), 'Oh no') $$, '22023', 'this chat has ended', 'an ended chat takes no messages');
reset role;

-- =============================================================================================
-- A8 + B6: "looking for". Ann has the crib Ben is looking for: Ann is the giver in her own chat.
insert into ids select 'crib', id from market.listings where title = 'Looking for a crib';
set local role authenticated;
select pg_temp.as_user('a0000000-0000-4000-8000-00000000fa01');
select public.market_start_trade(gen_random_uuid(), pg_temp.v('crib'), 'I have a crib, clean, you can pick it up');
reset role;
insert into ids values ('t_crib', pg_temp.trade_of('crib', pg_temp.ann()));
select is((pg_temp.tj('t_crib', pg_temp.ann()) ->> 'i_give')::boolean, true, 'on a looking-for listing the responder is the giver');
select is((pg_temp.tj('t_crib', pg_temp.ann()) ->> 'home_allowed')::boolean, true, 'and may offer their own place');
set local role authenticated;
select pg_temp.as_user('b0000000-0000-4000-8000-00000000fb01');
select throws_ok($$ select public.market_reserve(pg_temp.v('t_crib')) $$, '42501', 'only the person handing over the item reserves it',
  'the listing owner is the receiver here and cannot reserve');
select pg_temp.as_user('a0000000-0000-4000-8000-00000000fa01');
select throws_ok($$ select public.market_share_pickup_address(pg_temp.v('t_crib'), '12 Mahogany Way SE, side door') $$,
  '22023', 'reserve the listing for this neighbour first', 'no address before the listing is reserved for that receiver');
select is((public.market_reserve(pg_temp.v('t_crib')) ->> 'listing_state'), 'reserved_me', 'the giver reserves in her own chat');
select is((public.market_share_pickup_address(pg_temp.v('t_crib'), '12 Mahogany Way SE, side door') ->> 'address_sent')::boolean, true,
  'Ann sends her address once the listing is reserved for Ben');
reset role;
select is(pg_temp.tj('t_crib', pg_temp.ben()) ->> 'pickup_note', '12 Mahogany Way SE, side door', 'Ben sees it at once (no time lock)');
select is(pg_temp.tj('t_crib', pg_temp.ben()) ->> 'prompt', null, 'right after reserving the receiver is asked nothing (v2.27)');
select is((pg_temp.tj('t_crib', pg_temp.ben()) ->> 'address_sent')::boolean, false, '"Address sent" is only on the giver''s side');
select isnt(pg_temp.tj('t_crib', pg_temp.ann()) ->> 'address_until_local', null, 'Ann sees until when it stays');
select is((pg_temp.lj('crib', pg_temp.cy()) ->> 'reserved')::boolean, true, 'the looking-for listing shows Reserved');
set local role authenticated;
select pg_temp.as_user('b0000000-0000-4000-8000-00000000fb01');
reset role;
update market.listings set reserved_at = now() - interval '25 hours' where id = pg_temp.v('crib');
select is(pg_temp.tj('t_crib', pg_temp.ben()) ->> 'prompt', 'received_check', 'a day after reserving: "Did you get the item?"');
set local role authenticated;
select pg_temp.as_user('b0000000-0000-4000-8000-00000000fb01');
select is((select (x ->> 'needs_me')::boolean from jsonb_array_elements(public.market_my_listings()) x where x ->> 'title' = 'Looking for a crib'), false,
  'the receiver''s question is quiet: it does not mark My listings');
select is((public.market_picked_up(pg_temp.v('t_crib')) ->> 'picked_up')::boolean, true, 'Ben taps "I picked it up"');
reset role;
select is(pg_temp.tj('t_crib', pg_temp.ben()) ->> 'prompt', null, 'once confirmed the question goes away');
select is(pg_temp.tj('t_crib', pg_temp.ann()) ->> 'prompt', 'picked_up', 'Ann is asked to mark it done');
set local role authenticated;
select pg_temp.as_user('b0000000-0000-4000-8000-00000000fb01');
select throws_ok($$ select public.market_complete(pg_temp.v('crib'), pg_temp.v('t_crib')) $$, '42501', 'only the person handing over the item marks it done',
  'the listing owner cannot mark it found through the giver''s chat');
select pg_temp.as_user('a0000000-0000-4000-8000-00000000fa01');
select is((public.market_complete(pg_temp.v('crib'), pg_temp.v('t_crib')) -> 'trade' ->> 'listing_state'), 'done_me', 'Ann marks it Found');
reset role;
select is(pg_temp.tj('t_crib', pg_temp.ben()) ->> 'pickup_note', '12 Mahogany Way SE, side door', 'after Done the address stays for 24 hours');
update market.listings set done_at = now() - interval '25 hours' where id = pg_temp.v('crib');
select is(pg_temp.tj('t_crib', pg_temp.ben()) ->> 'pickup_note', null, 'and is gone after that');
update market.listings set done_at = now() where id = pg_temp.v('crib');
-- "I received the item" counts the crib as completed for Ann without a review (v2.25).
select is((select count(*)::int from market.trades t where t.id = pg_temp.v('t_crib') and t.picked_up_at is not null), 1, 'Ben confirmed he received it');

-- =============================================================================================
-- A9 + A10 + A11: pickup at the giver's place, a giveaway. Ben gives Cy a lamp (handover "either").
set local role authenticated;
select pg_temp.as_user('b0000000-0000-4000-8000-00000000fb01');
select public.market_create_listing(gen_random_uuid(), 'free', 'Floor lamp', 'Works fine, shade a bit dusty', null, 'either');
reset role;
insert into ids select 'lamp', id from market.listings where title = 'Floor lamp';
set local role authenticated;
select pg_temp.as_user('c0000000-0000-4000-8000-00000000fc01');
select public.market_start_trade(gen_random_uuid(), pg_temp.v('lamp'), 'I would love the lamp');
reset role;
insert into ids values ('t_lamp', pg_temp.trade_of('lamp', pg_temp.cy()));
set local role authenticated;
select pg_temp.as_user('c0000000-0000-4000-8000-00000000fc01');
select pg_temp.as_user('b0000000-0000-4000-8000-00000000fb01');
select throws_ok($$ select public.market_share_pickup_address(pg_temp.v('t_lamp'), '5 Auburn Bay Ave') $$,
  '22023', 'reserve the listing for this neighbour first', 'no address before reserving');
select public.market_reserve(pg_temp.v('t_lamp'));
select pg_temp.as_user('c0000000-0000-4000-8000-00000000fc01');
select throws_ok($$ select public.market_share_pickup_address(pg_temp.v('t_lamp'), 'my place') $$, '42501',
  'only the person handing over the item sends the address', 'only the giver sends an address');
select pg_temp.as_user('b0000000-0000-4000-8000-00000000fb01');
select public.market_share_pickup_address(pg_temp.v('t_lamp'), '5 Auburn Bay Ave — lamp by the garage');
reset role;
select is(pg_temp.tj('t_lamp', pg_temp.cy()) ->> 'pickup_note', '5 Auburn Bay Ave — lamp by the garage', 'Cy sees the address at once');
select is((select count(*)::int from notify.outbox where kind = 'trade_reminder' and ref = pg_temp.v('t_lamp')), 0, 'no reminder emails (v2.23: no pickup times)');
-- 48 hours after sending, the address goes (unless the item is done).
update market.trades set pickup_note_at = now() - interval '49 hours' where id = pg_temp.v('t_lamp');
select is(pg_temp.tj('t_lamp', pg_temp.cy()) ->> 'pickup_note', null, '48 hours after sending, the address is no longer shown');
select is((pg_temp.tj('t_lamp', pg_temp.ben()) ->> 'can_share_address')::boolean, true, 'Ben can send it again');
select cmp_ok((market.purge_expired_data() ->> 'erased_notes')::int, '>=', 1, 'the hourly purge erases an expired address');
select is((select pickup_note from market.trades where id = pg_temp.v('t_lamp')), null, 'the expired address is null in the database');
-- D11: a day after reserving Ben is asked; "Not yet" asks again two days later.
update market.listings set reserved_at = now() - interval '25 hours' where id = pg_temp.v('lamp');
select is(pg_temp.tj('t_lamp', pg_temp.ben()) ->> 'prompt', 'sold_check', 'a day after reserving: "Did you give it to Cy?"');
select is(pg_temp.tj('t_lamp', pg_temp.cy()) ->> 'prompt', 'received_check', 'the receiver is asked "Did you get the item?"');
set local role authenticated;
select pg_temp.as_user('b0000000-0000-4000-8000-00000000fb01');
select is((public.market_keep_reserved(pg_temp.v('t_lamp')) ->> 'prompt'), null, '"Not yet": the question goes away for now');
reset role;
update market.listings set reserve_checked_at = now() - interval '49 hours' where id = pg_temp.v('lamp');
select is(pg_temp.tj('t_lamp', pg_temp.ben()) ->> 'prompt', 'sold_check', 'and comes back two days later');
-- No-show report: while reserved (no appointment times any more); goes to the operator.
set local role authenticated;
select pg_temp.as_user('c0000000-0000-4000-8000-00000000fc01');
select is((public.market_report_no_show(pg_temp.v('t_lamp'), 'Nobody home') ->> 'i_reported_no_show')::boolean, true, 'Cy can report a no-show while reserved');
-- "I can't make it": the listing opens again; Ben is told in the app and by one email.
select is((public.market_release(pg_temp.v('t_lamp')) ->> 'listing_state'), 'open', '"I can''t make it": the listing opens again');
reset role;
select is((pg_temp.tj('t_lamp', pg_temp.ben()) ->> 'released_by_them')::boolean, true, 'Ben is told the listing is open again');
select ok((select body from notify.outbox where kind = 'trade_cancelled' and ref = pg_temp.v('t_lamp') and user_id = pg_temp.ben() limit 1)
  like 'Cy cancelled the reservation.%Your listing is open again for other neighbours.%', 'Ben gets one email: open again');
select is((select count(*)::int from notify.outbox where kind = 'trade_cancelled' and ref = pg_temp.v('t_lamp') and user_id = pg_temp.cy()), 0, 'Cy, who cancelled, does not');
select is((pg_temp.tj('t_lamp', pg_temp.ben()) ->> 'can_report_no_show')::boolean, true, 'a no-show can still be reported for 30 days after the reservation ended');
set local role authenticated;
select pg_temp.as_user('b0000000-0000-4000-8000-00000000fb01');
select public.market_reserve(pg_temp.v('t_lamp'));
select is((public.market_release(pg_temp.v('t_lamp')) ->> 'listing_state'), 'open', 'Ben opens it again');
reset role;
select is((pg_temp.tj('t_lamp', pg_temp.cy()) ->> 'released_by_them')::boolean, true, 'Cy is told it is no longer reserved for Cy');
select ok((select body from notify.outbox where kind = 'trade_cancelled' and ref = pg_temp.v('t_lamp') and user_id = pg_temp.cy() order by send_after desc limit 1)
  like '%It is no longer reserved for you%', 'Cy''s email says it is no longer reserved');

-- =============================================================================================
-- B: two chat partners on Ann's bike pump.
set local role authenticated;
select pg_temp.as_user('a0000000-0000-4000-8000-00000000fa01');
select public.market_create_listing(gen_random_uuid(), 'sell', 'Bike pump', 'Floor pump with gauge', 1000, 'either');
reset role;
insert into ids select 'pump', id from market.listings where title = 'Bike pump';
set local role authenticated;
select pg_temp.as_user('b0000000-0000-4000-8000-00000000fb01');
select public.market_start_trade(gen_random_uuid(), pg_temp.v('pump'), 'Pump still there?');
select pg_temp.as_user('c0000000-0000-4000-8000-00000000fc01');
select public.market_start_trade(gen_random_uuid(), pg_temp.v('pump'), 'I would take the pump');
reset role;
insert into ids values ('t_pump_ben', pg_temp.trade_of('pump', pg_temp.ben())), ('t_pump_cy', pg_temp.trade_of('pump', pg_temp.cy()));
set local role authenticated;
select pg_temp.as_user('a0000000-0000-4000-8000-00000000fa01');
select is((select (x ->> 'live_chats')::int from jsonb_array_elements(public.market_my_listings()) x where x ->> 'title' = 'Bike pump'), 2, 'My listings: Open · 2 chats');
select public.market_reserve(pg_temp.v('t_pump_cy'));
select throws_ok($$ select public.market_reserve(pg_temp.v('t_pump_ben')) $$, '22023', 'reserved for Cy — open it again first', 'one reservation at a time');
reset role;
select is(pg_temp.tj('t_pump_ben', pg_temp.ben()) ->> 'listing_state', 'reserved_other', 'Ben sees it reserved for another neighbour');
select is(pg_temp.tj('t_pump_ben', pg_temp.ben()) ->> 'reserved_with_name', null, 'without a name');
select is(pg_temp.tj('t_pump_ben', pg_temp.ann()) ->> 'reserved_with_name', 'Cy', 'Ann sees who it is reserved for in Ben''s chat');
set local role authenticated;
select pg_temp.as_user('b0000000-0000-4000-8000-00000000fb01');
select ok((public.market_send_message(gen_random_uuid(), pg_temp.v('t_pump_ben'), 'Let me know if it falls through') ->> 'id') is not null,
  'but Ben can still message Ann');
select public.market_watch(pg_temp.v('pump'), true);
select is(jsonb_array_length(public.market_me() -> 'available_again'), 0, 'nothing available again yet');
select pg_temp.as_user('c0000000-0000-4000-8000-00000000fc01');
select is((public.market_release(pg_temp.v('t_pump_cy')) ->> 'listing_state'), 'open', 'Cy taps "I can''t make it": open again');
reset role;
select is((pg_temp.tj('t_pump_cy', pg_temp.ann()) ->> 'released_by_them')::boolean, true, 'Ann is told Cy can''t make it');
select is((pg_temp.tj('t_pump_cy', pg_temp.ann()) ->> 'unread')::boolean, true, 'as news');
set local role authenticated;
select pg_temp.as_user('b0000000-0000-4000-8000-00000000fb01');
select is((public.market_me() -> 'available_again' -> 0 ->> 'title'), 'Bike pump', 'Ben gets "available again"');
select is((public.market_watch(pg_temp.v('pump'), false) ->> 'watching')::boolean, false, 'seen: the notice goes away');
select is(jsonb_array_length(public.market_me() -> 'available_again'), 0, 'and is gone');
select pg_temp.as_user('a0000000-0000-4000-8000-00000000fa01');
select public.market_reserve(pg_temp.v('t_pump_ben'));
select is((public.market_release(pg_temp.v('t_pump_ben')) ->> 'listing_state'), 'open', 'the giver can open it again');
reset role;
select is((pg_temp.tj('t_pump_ben', pg_temp.ben()) ->> 'released_by_them')::boolean, true, 'Ben is told Ann opened it again');
set local role authenticated;
select pg_temp.as_user('a0000000-0000-4000-8000-00000000fa01');
select public.market_complete(pg_temp.v('pump'), pg_temp.v('t_pump_ben'));
reset role;
select is(pg_temp.tj('t_pump_cy', pg_temp.cy()) ->> 'end_reason', 'sold_elsewhere', 'Cy''s chat ends when it goes to Ben');

-- =============================================================================================
-- C: ending chats and appointments.
set local role authenticated;
select pg_temp.as_user('a0000000-0000-4000-8000-00000000fa01');
select public.market_create_listing(gen_random_uuid(), 'sell', 'Study desk', 'Pine desk with two drawers', 4000, 'either');
reset role;
insert into ids select 'desk', id from market.listings where title = 'Study desk';
set local role authenticated;
select pg_temp.as_user('b0000000-0000-4000-8000-00000000fb01');
select public.market_start_trade(gen_random_uuid(), pg_temp.v('desk'), 'Desk for my daughter?');
reset role;
insert into ids values ('t_desk', pg_temp.trade_of('desk', pg_temp.ben()));
set local role authenticated;
select pg_temp.as_user('a0000000-0000-4000-8000-00000000fa01');
select public.market_reserve(pg_temp.v('t_desk'));
reset role;
select is(pg_temp.cancel_mails('t_desk', pg_temp.ben()), 0, 'reserving sends no email');
-- C1 with a reservation: Ben ends the chat while reserved.
set local role authenticated;
select pg_temp.as_user('b0000000-0000-4000-8000-00000000fb01');
select throws_ok($$ select public.market_end_chat(pg_temp.v('t_desk'), 'not_available') $$, '42501',
  'only the person handing over the item can say it is not available', '"not available" is the giver''s word');
select is((public.market_end_chat(pg_temp.v('t_desk')) ->> 'end_reason'), 'ended', 'Ben ends the chat');
reset role;
select is((select reserved_trade_id from market.listings where id = pg_temp.v('desk')), null, 'the reservation is released');
select is((pg_temp.tj('t_desk', pg_temp.ann()) ->> 'ended_by_them')::boolean, true, 'Ann sees Ben ended it');
select is((pg_temp.tj('t_desk', pg_temp.ann()) ->> 'unread')::boolean, true, 'as news');
select is(pg_temp.cancel_mails('t_desk', pg_temp.ann()), 1, 'and gets one email, because the chat was reserved');
select is(pg_temp.cancel_mails('t_desk', pg_temp.ben()), 0, 'Ben, who ended it, does not');
-- C6/C7: Ann closes the winter tires listing with two chats, one of them reserved.
set local role authenticated;
select pg_temp.as_user('b0000000-0000-4000-8000-00000000fb01');
select public.market_start_trade(gen_random_uuid(), pg_temp.v('tires'), 'Do the tires fit a Civic?');
select pg_temp.as_user('c0000000-0000-4000-8000-00000000fc01');
select public.market_start_trade(gen_random_uuid(), pg_temp.v('tires'), 'Interested in the tires');
reset role;
insert into ids values ('t_tires_ben', pg_temp.trade_of('tires', pg_temp.ben())), ('t_tires_cy', pg_temp.trade_of('tires', pg_temp.cy()));
set local role authenticated;
select pg_temp.as_user('a0000000-0000-4000-8000-00000000fa01');
select public.market_reserve(pg_temp.v('t_tires_cy'));
select is((public.market_close_listing(pg_temp.v('tires')) ->> 'status'), 'closed', 'Ann closes the listing');
reset role;
select is(pg_temp.tj('t_tires_ben', pg_temp.ben()) ->> 'end_reason', 'listing_closed', 'every chat ends: listing closed');
select is(pg_temp.tj('t_tires_cy', pg_temp.cy()) ->> 'end_reason', 'listing_closed', 'the reserved chat too');
select is(pg_temp.cancel_mails('t_tires_cy', pg_temp.cy()), 1, 'the reserved partner gets an email');
select ok((select body from notify.outbox where kind = 'trade_cancelled' and ref = pg_temp.v('t_tires_cy') limit 1) like 'Ann closed the listing.%',
  'saying Ann closed the listing');
select is(pg_temp.cancel_mails('t_tires_ben', pg_temp.ben()), 0, 'the other partner does not (not reserved)');
-- C9: a quiet chat ends after 30 days unless reserved.
set local role authenticated;
select pg_temp.as_user('c0000000-0000-4000-8000-00000000fc01');
select public.market_start_trade(gen_random_uuid(), pg_temp.v('desk'), 'Is the desk still free?');
reset role;
insert into ids values ('t_desk_cy', pg_temp.trade_of('desk', pg_temp.cy()));
update market.trades set created_at = now() - interval '31 days' where id = pg_temp.v('t_desk_cy');
update market.messages set created_at = now() - interval '31 days' where trade_id = pg_temp.v('t_desk_cy');
select cmp_ok((market.purge_expired_data() ->> 'quiet_ended')::int, '>=', 1, 'the hourly job ends quiet chats');
select is(pg_temp.tj('t_desk_cy', pg_temp.cy()) ->> 'end_reason', 'quiet', 'as "no reply"');

-- =============================================================================================
-- D: after the appointment — still reserved, no-show reports.
set local role authenticated;
select pg_temp.as_user('a0000000-0000-4000-8000-00000000fa01');
select public.market_create_listing(gen_random_uuid(), 'sell', 'Toboggan', 'Wooden toboggan, waxed', 3000, 'either');
reset role;
insert into ids select 'toboggan', id from market.listings where title = 'Toboggan';
set local role authenticated;
select pg_temp.as_user('b0000000-0000-4000-8000-00000000fb01');
select public.market_start_trade(gen_random_uuid(), pg_temp.v('toboggan'), 'Toboggan for the weekend?');
reset role;
insert into ids values ('t_tob', pg_temp.trade_of('toboggan', pg_temp.ben()));
set local role authenticated;
select pg_temp.as_user('a0000000-0000-4000-8000-00000000fa01');
select public.market_reserve(pg_temp.v('t_tob'));
reset role;
select is(pg_temp.tj('t_tob', pg_temp.ann()) ->> 'prompt', null, 'a fresh reservation asks nothing');
select is((pg_temp.tj('t_tob', pg_temp.ben()) ->> 'can_report_no_show')::boolean, true, 'a reserved chat can report a no-show');
set local role authenticated;
select pg_temp.as_user('c0000000-0000-4000-8000-00000000fc01');
select throws_ok($$ select public.market_report_no_show(pg_temp.v('t_tob')) $$, 'P0002', null, 'others cannot report on the chat');
reset role;
set local role authenticated;
select pg_temp.as_user('b0000000-0000-4000-8000-00000000fb01');
select is((public.market_report_no_show(pg_temp.v('t_tob'), 'Waited 30 minutes') ->> 'i_reported_no_show')::boolean, true, 'Ben reports that Ann did not come');
select is((public.market_report_no_show(pg_temp.v('t_tob')) ->> 'can_report_no_show')::boolean, false, 'once');
reset role;
select is((select note from market.no_shows where trade_id = pg_temp.v('t_tob')), 'Waited 30 minutes', 'the report and its note go to the operator');
select is((pg_temp.tj('t_tob', pg_temp.ann()) ->> 'status'), 'live', 'nothing automatic: the chat and the reservation stay');
select is((market.trust_json(pg_temp.ann()) ->> 'neighbours')::int, 1, 'and trust is unchanged');

-- =============================================================================================
-- E: hidden by reports, removal, blocks, leaving, the market switched off, anon.
insert into materials.entries (user_id, amount, reason, ref, community_code, calgary_day)
select u, 40, 'post', gen_random_uuid(), 'MAH', common.calgary_day(now()) - 1
from unnest(array['a0000000-0000-4000-8000-00000000fa01', 'c0000000-0000-4000-8000-00000000fc01', 'd0000000-0000-4000-8000-00000000fd01']::uuid[]) u;
set local role authenticated;
select pg_temp.as_user('c0000000-0000-4000-8000-00000000fc01');
select public.market_start_trade(gen_random_uuid(), pg_temp.v('chairs'), 'Could I have the chairs?');
reset role;
insert into ids values ('t_chairs', pg_temp.trade_of('chairs', pg_temp.cy()));
set local role authenticated;
select pg_temp.as_user('a0000000-0000-4000-8000-00000000fa01');
select public.market_report(pg_temp.v('chairs'), 'spam');
select pg_temp.as_user('c0000000-0000-4000-8000-00000000fc01');
select public.market_report(pg_temp.v('chairs'), 'spam');
reset role;
select is((select hidden_at from market.listings where title = 'Old chairs'), null, 'two reports do not hide');
set local role authenticated;
select pg_temp.as_user('d0000000-0000-4000-8000-00000000fd01');
select public.market_report(pg_temp.v('chairs'), 'spam');
reset role;
select ok((select hidden_at from market.listings where title = 'Old chairs') is not null, 'the third qualified report hides it');
select is((pg_temp.tj('t_chairs', pg_temp.cy()) ->> 'listing_under_review')::boolean, true, 'the chat says it is under review');
set local role authenticated;
select pg_temp.as_user('c0000000-0000-4000-8000-00000000fc01');
select throws_ok($$ select public.market_reserve(pg_temp.v('t_chairs')) $$, '42501', null, 'the receiver cannot reserve, under review or not');
reset role;
select market.remove_listing(pg_temp.v('chairs'));
select is(pg_temp.tj('t_chairs', pg_temp.cy()) ->> 'end_reason', 'removed', 'operator removal ends the chat');
select is(pg_temp.tj('t_chairs', pg_temp.cy()) ->> 'listing_state', 'removed', 'and the chat says it was removed');

-- E4: Ann blocks Cy from her guestbook: their live chats end silently and they no longer see each other's listings.
set local role authenticated;
select pg_temp.as_user('c0000000-0000-4000-8000-00000000fc01');
select public.market_start_trade(gen_random_uuid(), pg_temp.v('desk'), 'Is the desk still there?');
reset role;
insert into ids values ('t_desk_cy2', pg_temp.trade_of('desk', pg_temp.cy()));
update market.trades set owner_read_at = now(), other_read_at = now() where id = pg_temp.v('t_desk_cy2');
insert into social.blocks (owner_id, blocked_id) values (pg_temp.ann(), pg_temp.cy());
select is(pg_temp.tj('t_desk_cy2', pg_temp.cy()) ->> 'end_reason', 'blocked', 'a block ends the live chat');
select is((pg_temp.tj('t_desk_cy2', pg_temp.cy()) ->> 'unread')::boolean, false, 'silently');
set local role authenticated;
select pg_temp.as_user('c0000000-0000-4000-8000-00000000fc01');
select is((select count(*)::int from jsonb_array_elements(public.market_listings('calgary')) x where x ->> 'title' = 'Study desk'), 0,
  'the blocked resident no longer sees the listings');
select throws_ok($$ select public.market_start_trade(gen_random_uuid(), pg_temp.v('desk'), 'Hello?') $$, 'P0002', 'listing not found', 'nor can start a chat');
select pg_temp.as_user('a0000000-0000-4000-8000-00000000fa01');
select is((select count(*)::int from jsonb_array_elements(public.market_listings('calgary')) x where x ->> 'seller_name' = 'Cy'), 0,
  'and the blocker does not see theirs');
reset role;
delete from social.blocks where owner_id = pg_temp.ann() and blocked_id = pg_temp.cy();

-- E5: a chat partner deletes their account while reserved: the chat ends as "left", the listing opens again.
insert into auth.users (id, aud, role, email, created_at, updated_at) values
  ('e0000000-0000-4000-8000-00000000fe01', 'authenticated', 'authenticated', 'eve@m.local', now() - interval '30 days', now());
insert into accounts.profiles (user_id, display_name, community_code) values ('e0000000-0000-4000-8000-00000000fe01', 'Eve', 'MAH');
insert into market.adults (user_id, wording_version) values ('e0000000-0000-4000-8000-00000000fe01', 'v1');
insert into verification.verified (user_id, community_code, calgary_day) values ('e0000000-0000-4000-8000-00000000fe01', 'MAH', common.calgary_day(now()));
set local role authenticated;
select pg_temp.as_user('e0000000-0000-4000-8000-00000000fe01');
select public.market_start_trade(gen_random_uuid(), pg_temp.v('desk'), 'Eve here, desk please');
reset role;
insert into ids values ('t_desk_eve', pg_temp.trade_of('desk', 'e0000000-0000-4000-8000-00000000fe01'));
set local role authenticated;
select pg_temp.as_user('a0000000-0000-4000-8000-00000000fa01');
select public.market_reserve(pg_temp.v('t_desk_eve'));
reset role;
delete from auth.users where id = 'e0000000-0000-4000-8000-00000000fe01';
select is(pg_temp.tj('t_desk_eve', pg_temp.ann()) ->> 'end_reason', 'left', 'the chat ends as "This neighbour left"');
select is((pg_temp.tj('t_desk_eve', pg_temp.ann()) ->> 'with_left')::boolean, true, 'Ann''s chat knows the neighbour left');
select is((select reserved_trade_id from market.listings where id = pg_temp.v('desk')), null, 'the listing opens again');
select is((select count(*)::int from market.trades where id = pg_temp.v('t_desk_eve')), 1, 'the owner keeps the chat');

-- E6: the market switched off: nothing new starts, but a started trade can still finish.
update eras.settings set market_override = false;
set local role authenticated;
select pg_temp.as_user('b0000000-0000-4000-8000-00000000fb01');
select throws_ok($$ select public.market_start_trade(gen_random_uuid(), pg_temp.v('desk'), 'Hi') $$, '22023', 'the market opens when the railway arrives',
  'no new chats while the market is off');
select pg_temp.as_user('a0000000-0000-4000-8000-00000000fa01');
select is((public.market_complete(pg_temp.v('toboggan'), pg_temp.v('t_tob')) -> 'trade' ->> 'status'), 'done', 'a reserved trade can still be marked done');
reset role;
update eras.settings set market_override = true;

-- Anonymous reads while open; no writes
set local role anon;
select set_config('request.jwt.claims', '{"role": "anon"}', true);
select ok(jsonb_array_length(public.market_listings('calgary')) > 0, 'anon can browse while open');
select throws_ok($$ select public.market_declare_adult('v1') $$, '42501', null, 'anon cannot declare');
select throws_ok($$ select public.market_review(pg_temp.v('t_shovel'), true) $$, '42501', null, 'anon cannot review');
select throws_ok($$ select public.market_reserve(pg_temp.v('t_desk')) $$, '42501', null, 'anon cannot reserve');
select throws_ok($$ select public.market_complete(pg_temp.v('desk')) $$, '42501', null, 'anon cannot mark anything done');
select is((public.market_me() ->> 'signed_in')::boolean, false, 'anon market state');
reset role;

-- Privacy: chats are seen only by their two residents
set local role authenticated;
select pg_temp.as_user('c0000000-0000-4000-8000-00000000fc01');
select is((select count(*)::int from jsonb_array_elements(public.market_my_trades()) x where x ->> 'id' = pg_temp.v('t_shovel')::text), 0,
  'Cy does not see Ann and Ben''s chat');
select is(jsonb_array_length(public.market_listing(pg_temp.v('lamp')) -> 'trades'), 1, 'on a listing Cy sees only her own chat');
reset role;

-- Houses: Lv7 needs verification (M2 hook now real)
select ok(accounts.is_verified(pg_temp.ann()), 'Ann counts as verified for houses and stages');

-- Coarse seller response-time bucket: null below 3 reply samples
select is(market.reply_bucket(pg_temp.ben()), null, 'reply_bucket is null with fewer than 3 reply samples');

-- Retention: 24 h after a chat ends the pickup address is erased; 30 days after, messages go, except with a no-show report.
update market.trades set ended_at = now() - interval '25 hours', pickup_note = 'old note' where id = pg_temp.v('t_scraper');
select cmp_ok((market.purge_expired_data() ->> 'erased_notes')::int, '>=', 1, '24h after a chat ends, the pickup address is erased');
select is((select pickup_note from market.trades where id = pg_temp.v('t_scraper')), null, 'the pickup address is null in the database');
update market.trades set ended_at = now() - interval '31 days' where id in (pg_temp.v('t_scraper'), pg_temp.v('t_tob'));
select market.purge_expired_data();
select is((select count(*)::int from market.messages where trade_id = pg_temp.v('t_scraper')), 0, '30 days after a chat ends its messages are deleted');
select ok((select count(*)::int from market.messages where trade_id = pg_temp.v('t_tob')) > 0, 'a chat with a no-show report keeps its messages');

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
select public.market_create_listing('e0000000-0000-4000-8000-0000000000e1', 'sell', 'Live test lamp', 'Brass lamp for the live chat test', 1800, 'either');
reset role;
insert into ids select 'livelamp', id from market.listings where title = 'Live test lamp';
set local role authenticated;
select pg_temp.as_user('b0000000-0000-4000-8000-00000000fb01');
select public.market_start_trade(gen_random_uuid(), pg_temp.v('livelamp'), 'Ben here — is the lamp available?');
select pg_temp.as_user('c0000000-0000-4000-8000-00000000fc01');
select public.market_start_trade(gen_random_uuid(), pg_temp.v('livelamp'), 'Cy here — I would like the lamp');
reset role;
insert into ids values ('live_cy', pg_temp.trade_of('livelamp', pg_temp.cy()));
insert into ids values ('live_ben', pg_temp.trade_of('livelamp', pg_temp.ben()));

select case when (select on_ from rt_on)
  then is(pg_temp.rt_count('a0000000-0000-4000-8000-00000000fa01', pg_temp.v('live_cy'), 'trade_message'), 1, 'seller gets a live signal for the buyer''s first message')
  else skip('Realtime not running', 1) end;
select case when (select on_ from rt_on)
  then is(pg_temp.rt_payload('a0000000-0000-4000-8000-00000000fa01', pg_temp.v('live_cy')),
          jsonb_build_object('trade_id', pg_temp.v('live_cy')), 'the live signal carries only the trade id (no message text)')
  else skip('Realtime not running', 1) end;

create temp table rt_before as select pg_temp.rt_count('c0000000-0000-4000-8000-00000000fc01', pg_temp.v('live_cy'), 'trade_update') as n;
set local role authenticated;
select pg_temp.as_user('a0000000-0000-4000-8000-00000000fa01');
select jsonb_array_length(public.market_trade_messages(pg_temp.v('live_cy')));
reset role;
select case when (select on_ from rt_on)
  then is(pg_temp.rt_count('c0000000-0000-4000-8000-00000000fc01', pg_temp.v('live_cy'), 'trade_update'), (select n from rt_before), 'reading messages (read receipt only) sends no signal')
  else skip('Realtime not running', 1) end;

create temp table rt_ben_before as select pg_temp.rt_count('b0000000-0000-4000-8000-00000000fb01', pg_temp.v('live_ben'), 'trade_update') as n;
set local role authenticated;
select pg_temp.as_user('a0000000-0000-4000-8000-00000000fa01');
select public.market_reserve(pg_temp.v('live_cy'));
reset role;
select case when (select on_ from rt_on)
  then cmp_ok(pg_temp.rt_count('b0000000-0000-4000-8000-00000000fb01', pg_temp.v('live_ben'), 'trade_update'), '>', (select n from rt_ben_before), 'another chat partner gets a live signal when the listing is reserved')
  else skip('Realtime not running', 1) end;

create temp table rt_cy_before as select pg_temp.rt_count('c0000000-0000-4000-8000-00000000fc01', pg_temp.v('live_cy'), 'trade_update') as n;
set local role authenticated;
select pg_temp.as_user('a0000000-0000-4000-8000-00000000fa01');
select public.market_share_pickup_address(pg_temp.v('live_cy'), '14 Mahogany Way SE');
reset role;
select case when (select on_ from rt_on)
  then cmp_ok(pg_temp.rt_count('c0000000-0000-4000-8000-00000000fc01', pg_temp.v('live_cy'), 'trade_update'), '>', (select n from rt_cy_before), 'the buyer gets a live signal when the seller sends the address')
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
