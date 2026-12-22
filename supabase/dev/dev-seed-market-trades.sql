-- LOCAL DEVELOPMENT ONLY (never production): market playtest data for the Karrot-style flow (requirement v2.17).
-- Opens the market, verifies the two dev users (Ann = ?devuser=1, Mahogany; Ben = ?devuser=2, Auburn Bay)
-- plus a non-login helper "Cy", and puts one listing at every step so each part of the chat can be opened
-- directly. Safe to re-run: it first deletes all market data of these three users (listings, chats, messages,
-- reviews, no-show reports, "tell me" requests and queued emails).
-- Run (after `supabase db reset` or any time):
--   docker exec -i supabase_db_makecalgarytalk psql -U postgres -v ON_ERROR_STOP=1 < supabase/dev/dev-seed-market-trades.sql
--
-- Listings (seller Ann unless noted) and where they start, viewed from Market → My trades:
--   S1  Snow shovel            no chat yet                          → Ben runs the whole flow from Browse
--   S2  Kids hockey skates     chatting with offers                 → either side can set a time & place
--   S3  Cast-iron skillet      Ben suggested a time                 → Ann: OK / Other time…; Ben: Change
--   S4  Brass storm lanterns   Ann suggested her front door         → Ben: OK / Other time…
--   S5  Oak bookshelf          front door OK'd, not reserved        → Ann: "Reserve this for Ben?"
--   S6  Rocking chair          reserved, address saved (1h before)  → Ben sees the locked address
--   S7  Desk lamp              reserved, meeting 2 hours ago        → Ann: "Did the trade with Ben happen?"
--   S8  Winter tires           sold to Ben                          → both: review; Ben: "Not me"
--   S9  Board games bundle     sold to Cy, both reviewed            → Ann sees Cy's 👍 note; trust 👍 1
--   S10 Garden tools           Ben chats, reserved for Cy           → Ben: "Reserved for another" + Tell me
--   S11 Coffee table (Ben)     reserved for Ann, meeting 2 h ago    → Ben: "Did the trade with Ann happen?"
--   S12 Bird feeder (Ben)      front door, Ann says picked up       → Ben: "Ann says she picked it up"
--   S13 Looking for a crib (Ben) Ann has one (Ann is the giver)     → Ann suggests her front door, reserves
--   S14 Snow tubes (Ben)       reserved for Cy 8 days ago           → Ben: "Still reserved for Cy?"

\set ann 'd0000000-0000-4000-8000-00000000de01'
\set ben 'd0000000-0000-4000-8000-00000000de02'
\set cy 'c0000000-0000-4000-8000-00000000c7a1'

-- Clean slate for the three users.
create temp table pt_trades as
  select t.id from market.trades t join market.listings l on l.id = t.listing_id
  where l.seller_id in (:'ann', :'ben', :'cy') or t.other_id in (:'ann', :'ben', :'cy');
delete from notify.outbox where kind in ('trade_reminder', 'trade_checkin', 'trade_cancelled') and ref in (select id from pt_trades);
delete from market.watchers where user_id in (:'ann', :'ben', :'cy')
   or listing_id in (select id from market.listings where seller_id in (:'ann', :'ben', :'cy'));
update market.listings set reserved_trade_id = null, done_trade_id = null where seller_id in (:'ann', :'ben', :'cy');
delete from market.messages where trade_id in (select id from pt_trades);
delete from market.reviews where trade_id in (select id from pt_trades);
delete from market.no_shows where trade_id in (select id from pt_trades);
delete from market.trades where id in (select id from pt_trades);
delete from market.reports where listing_id in (select id from market.listings where seller_id in (:'ann', :'ben', :'cy'));
delete from market.listings where seller_id in (:'ann', :'ben', :'cy');

-- Market open, everyone verified and 18+.
update eras.settings set market_override = true;
insert into auth.users (id, aud, role, email, created_at, updated_at)
values (:'cy', 'authenticated', 'authenticated', 'cy@playtest.local', now() - interval '40 days', now())
on conflict (id) do nothing;
insert into accounts.profiles (user_id, display_name, community_code) values (:'cy', 'Cy', 'AUB')
on conflict (user_id) do nothing;
insert into verification.verified (user_id, community_code, calgary_day) values
  (:'ann', 'MAH', common.calgary_day(now())), (:'ben', 'AUB', common.calgary_day(now())), (:'cy', 'AUB', common.calgary_day(now()))
on conflict do nothing;
insert into market.adults (user_id, wording_version) values (:'ann', 'v1'), (:'ben', 'v1'), (:'cy', 'v1')
on conflict do nothing;

select id as spot from market.spots order by name limit 1 \gset
select ((common.calgary_day(now()) + 1) + time '14:00')::text as tomorrow \gset
select ((common.calgary_day(now()) + 2) + time '11:00')::text as later \gset

create or replace function pg_temp.as_user(u text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, false) $$;
create or replace function pg_temp.listing(seller text, kind text, title text, body text, cents integer, handover text default 'meet') returns uuid language sql as $$
  select pg_temp.as_user(seller);
  select (public.market_create_listing(gen_random_uuid(), kind, title, body, cents, handover) -> 'listing' ->> 'id')::uuid $$;
create or replace function pg_temp.start(buyer text, lid uuid, msg text) returns uuid language sql as $$
  select pg_temp.as_user(buyer);
  select (public.market_start_trade(gen_random_uuid(), lid, msg) ->> 'id')::uuid $$;
create or replace function pg_temp.say(who text, tid uuid, msg text) returns void language sql as $$
  select pg_temp.as_user(who);
  select public.market_send_message(gen_random_uuid(), tid, msg);
  select null::void $$;
create or replace function pg_temp.appt(who text, tid uuid, kind text, spot text, meet text) returns text language sql as $$
  select pg_temp.as_user(who);
  select public.market_propose_appointment(tid, kind, spot, meet::timestamp) ->> 'status' $$;
create or replace function pg_temp.ok(who text, tid uuid) returns text language sql as $$
  select pg_temp.as_user(who);
  select public.market_ok_appointment(tid) -> 'appointment' ->> 'ok' $$;
create or replace function pg_temp.reserve(who text, tid uuid) returns text language sql as $$
  select pg_temp.as_user(who);
  select public.market_reserve(tid) ->> 'listing_state' $$;
create or replace function pg_temp.done(who text, lid uuid, tid uuid) returns text language sql as $$
  select pg_temp.as_user(who);
  select public.market_complete(lid, tid) -> 'listing' ->> 'done' $$;
create or replace function pg_temp.review(who text, tid uuid, good boolean, note text) returns text language sql as $$
  select pg_temp.as_user(who);
  select public.market_review(tid, good, note) ->> 'my_review' $$;

set role authenticated;

-- S1: listing only.
select pg_temp.listing(:'ann', 'sell', 'Snow shovel', 'Ergonomic snow shovel, used one winter.', 1500) as s1 \gset

-- S2: chatting (price talk in messages).
select pg_temp.listing(:'ann', 'sell', 'Kids hockey skates', 'Size 3 youth skates, sharpened last month.', 4000) as l2 \gset
select pg_temp.start(:'ben', :'l2', 'Hi! Are these still available?') as t2 \gset
select pg_temp.say(:'ben', :'t2', '💵 Offer: $30 — does this work?');
select pg_temp.say(:'ann', :'t2', 'Could you do $35?');

-- S3: Ben suggests a time at the safe spot; it waits for Ann.
select pg_temp.listing(:'ann', 'sell', 'Cast-iron skillet', '12-inch skillet, seasoned and ready.', 2500) as l3 \gset
select pg_temp.start(:'ben', :'l3', 'Is the skillet still for sale?') as t3 \gset
select pg_temp.say(:'ann', :'t3', 'Yes it is!');
select pg_temp.appt(:'ben', :'t3', 'safe_spot', :'spot', :'tomorrow');

-- S4: Ann suggests her front door; it waits for Ben.
select pg_temp.listing(:'ann', 'sell', 'Set of 4 Brass Storm Lanterns', 'Work great, a bit of patina.', 3000, 'either') as l4 \gset
select pg_temp.start(:'ben', :'l4', 'Hi! Are these still available?') as t4 \gset
select pg_temp.say(:'ben', :'t4', '💵 Offer: $25 — does this work?');
select pg_temp.say(:'ann', :'t4', 'Sounds good — I accept your offer!');
select pg_temp.appt(:'ann', :'t4', 'porch', null, :'tomorrow');

-- S5: front door OK'd, not reserved yet (Ann is asked to reserve).
select pg_temp.listing(:'ann', 'sell', 'Oak bookshelf', 'Five shelves, 180 cm tall. You carry it.', 6000, 'porch') as l5 \gset
select pg_temp.start(:'ben', :'l5', 'I would love the bookshelf.') as t5 \gset
select pg_temp.appt(:'ann', :'t5', 'porch', null, :'tomorrow');
select pg_temp.ok(:'ben', :'t5');

-- S6: reserved front-door pickup, address saved to reveal 1 hour before.
select pg_temp.listing(:'ann', 'sell', 'Rocking chair', 'Solid wood rocking chair with cushion.', 8000, 'porch') as l6 \gset
select pg_temp.start(:'ben', :'l6', 'Is the rocking chair available?') as t6 \gset
select pg_temp.appt(:'ann', :'t6', 'porch', null, :'later');
select pg_temp.ok(:'ben', :'t6');
select pg_temp.reserve(:'ann', :'t6');
select pg_temp.as_user(:'ann');
select public.market_share_pickup_address(:'t6', '14 Mahogany Way SE — blue porch bin; cash under the mat', '1h_before') ->> 'pickup_reveal_mode' as s6_mode;

-- S7: reserved safe-spot meeting (moved to 2 hours ago below).
select pg_temp.listing(:'ann', 'sell', 'Desk lamp', 'LED desk lamp with dimmer.', 1200) as l7 \gset
select pg_temp.start(:'ben', :'l7', 'Can I get the lamp?') as t7 \gset
select pg_temp.appt(:'ann', :'t7', 'safe_spot', :'spot', :'tomorrow');
select pg_temp.ok(:'ben', :'t7');
select pg_temp.reserve(:'ann', :'t7');

-- S8: sold to Ben today; nobody reviewed yet.
select pg_temp.listing(:'ann', 'sell', 'Winter tires (set of 4)', '205/55R16 on rims, two seasons left.', 30000) as l8 \gset
select pg_temp.start(:'ben', :'l8', 'Do the tires fit a Civic?') as t8 \gset
select pg_temp.say(:'ann', :'t8', 'They do — come by the police station tomorrow?');
select pg_temp.done(:'ann', :'l8', :'t8');

-- S9: sold to Cy; both reviewed (Cy left a 👍 note for Ann).
select pg_temp.listing(:'ann', 'sell', 'Board games bundle', 'Catan, Ticket to Ride and Carcassonne.', 5000) as l9 \gset
select pg_temp.start(:'cy', :'l9', 'Still have the games?') as t9 \gset
select pg_temp.done(:'ann', :'l9', :'t9');
select pg_temp.review(:'ann', :'t9', true, '');
select pg_temp.review(:'cy', :'t9', true, 'Friendly and right on time');

-- S10: Ben chats first, then Ann reserves it for Cy.
select pg_temp.listing(:'ann', 'sell', 'Garden tools', 'Rake, spade and pruning shears.', 2000) as l10 \gset
select pg_temp.start(:'ben', :'l10', 'Are the garden tools still available?') as t10 \gset
select pg_temp.start(:'cy', :'l10', 'I can pick up the tools today!') as t10c \gset
select pg_temp.reserve(:'ann', :'t10c') as s10_state;

-- S11: Ben sells to Ann: reserved, meeting moved to 2 hours ago below.
select pg_temp.listing(:'ben', 'sell', 'Coffee table', 'Round pine coffee table, 90 cm.', 4500) as l11 \gset
select pg_temp.start(:'ann', :'l11', 'Hi Ben, is the coffee table available?') as t11 \gset
select pg_temp.say(:'ben', :'t11', 'Yes! Happy to sell it to you.');
select pg_temp.appt(:'ann', :'t11', 'safe_spot', :'spot', :'tomorrow');
select pg_temp.ok(:'ben', :'t11');
select pg_temp.reserve(:'ben', :'t11');

-- S12: Ben gives away a bird feeder at his front door; Ann picked it up.
select pg_temp.listing(:'ben', 'free', 'Bird feeder', 'Cedar feeder, hangs from a branch.', null, 'porch') as l12 \gset
select pg_temp.start(:'ann', :'l12', 'Could I have the bird feeder?') as t12 \gset
select pg_temp.appt(:'ben', :'t12', 'porch', null, :'tomorrow');
select pg_temp.ok(:'ann', :'t12');
select pg_temp.reserve(:'ben', :'t12');
select pg_temp.as_user(:'ben');
select public.market_share_pickup_address(:'t12', '8 Auburn Bay Ave SE — feeder on the porch bench', 'now') ->> 'can_share_address' as s12_shared;
select pg_temp.as_user(:'ann');
select public.market_picked_up(:'t12') ->> 'picked_up' as s12_picked;

-- S13: Ben is looking for a crib; Ann has one (she is the giver in her chat).
select pg_temp.listing(:'ben', 'looking', 'Looking for a crib', 'For our new baby — anything clean and sturdy.', null) as l13 \gset
select pg_temp.start(:'ann', :'l13', 'I have a white crib with mattress, happy to pass it on.') as t13 \gset
select pg_temp.say(:'ben', :'t13', 'That would be perfect, thank you!');

-- S14: Ben reserved snow tubes for Cy (moved to 8 days ago below, no time set).
select pg_temp.listing(:'ben', 'sell', 'Snow tubes', 'Two inflatable snow tubes, no leaks.', 2000) as l14 \gset
select pg_temp.start(:'cy', :'l14', 'Can I have the tubes for the weekend?') as t14 \gset
select pg_temp.reserve(:'ben', :'t14');

reset role;

-- Time travel: meetings that already happened, a week-old reservation.
update market.trades set meet_at = now() - interval '2 hours' where id in (:'t7', :'t11');
update market.listings set reserved_at = now() - interval '8 days' where id = :'l14';

select l.title, l.status, l.handover, coalesce(u.display_name, '?') as partner, t.status as chat,
       case when l.done_trade_id = t.id then 'done with'
            when l.reserved_trade_id = t.id then 'reserved for'
            else '' end as state,
       case when t.appt_ok_at is not null then 'ok' when t.appt_proposed_at is not null then 'proposed' else '' end as appointment,
       (select count(*) from market.reviews r where r.trade_id = t.id) as reviews
from market.listings l
left join market.trades t on t.listing_id = l.id
left join accounts.profiles u on u.user_id = case when t.owner_id = l.seller_id then t.other_id else t.owner_id end
where l.seller_id in (:'ann', :'ben')
order by l.created_at, t.created_at;
