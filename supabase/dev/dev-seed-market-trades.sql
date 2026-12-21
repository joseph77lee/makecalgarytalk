-- LOCAL DEVELOPMENT ONLY (never production): market trade-chat playtest data.
-- Opens the market, verifies the two dev users (Ann = ?devuser=1, Mahogany; Ben = ?devuser=2, Auburn Bay)
-- plus a non-login helper buyer "Cy", and puts one listing at every trade stage so each step of the
-- single-window trade chat can be opened directly. Safe to re-run: it first deletes all market data of
-- these three users (listings, trades, messages, reviews, no-shows, reminders).
-- Run (after `supabase db reset` or any time):
--   docker exec -i supabase_db_makecalgarytalk psql -U postgres -v ON_ERROR_STOP=1 < supabase/dev/dev-seed-market-trades.sql
--
-- Listings (seller Ann unless noted) and where they start, viewed from Market → My trades:
--   S1  Snow shovel           no trade yet            → Ben runs the whole flow from Browse
--   S2  Kids hockey skates    chatting                → Ann sees "Confirm deal"
--   S3  Cast-iron skillet     deal requested          → Ben sees "Accept deal"
--   S4  Brass storm lanterns  deal accepted           → Ann sees the place/time form
--   S5  Oak bookshelf         porch pickup proposed   → Ben sees "Confirm pickup" / "Change time"
--   S6  Winter tires          pickup confirmed        → Ann sees the porch address form
--   S7  Rocking chair         address saved (1h)      → Ben sees the locked address card
--   S8  Desk lamp             meeting 2 hours ago     → both see "Did the trade happen?" / no-show
--   S9  Board games bundle    completed               → both see "Good trade" / "Not good"
--   S10 Garden tools          pending with Cy         → Ben sees "Pending with another neighbour"
--   S11 Coffee table (Ben)    deal requested by Ben   → Ann sees "Accept deal" as the buyer

\set ann 'd0000000-0000-4000-8000-00000000de01'
\set ben 'd0000000-0000-4000-8000-00000000de02'
\set cy 'c0000000-0000-4000-8000-00000000c7a1'

-- Clean slate for the three users.
create temp table pt_trades as
  select t.id from market.trades t join market.listings l on l.id = t.listing_id
  where l.seller_id in (:'ann', :'ben', :'cy') or t.other_id in (:'ann', :'ben', :'cy');
delete from notify.outbox where kind = 'trade_reminder' and ref in (select id from pt_trades);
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

create or replace function pg_temp.as_user(u text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, false) $$;
create or replace function pg_temp.listing(seller text, title text, body text, cents integer) returns uuid language sql as $$
  select pg_temp.as_user(seller);
  select (public.market_create_listing(gen_random_uuid(), 'sell', title, body, cents) -> 'listing' ->> 'id')::uuid $$;
create or replace function pg_temp.start(buyer text, lid uuid, msg text) returns uuid language sql as $$
  select pg_temp.as_user(buyer);
  select (public.market_start_trade(gen_random_uuid(), lid, msg) ->> 'id')::uuid $$;
create or replace function pg_temp.say(who text, tid uuid, msg text) returns void language sql as $$
  select pg_temp.as_user(who);
  select public.market_send_message(gen_random_uuid(), tid, msg);
  select null::void $$;

set role authenticated;

-- S1: listing only.
select pg_temp.listing(:'ann', 'Snow shovel', 'Ergonomic snow shovel, used one winter.', 1500) as s1 \gset

-- S2: chatting.
select pg_temp.listing(:'ann', 'Kids hockey skates', 'Size 3 youth skates, sharpened last month.', 4000) as l2 \gset
select pg_temp.start(:'ben', :'l2', 'Hi! Are these still available?') as t2 \gset
select pg_temp.say(:'ben', :'t2', '💵 Offer: $30 — does this work?');
select pg_temp.say(:'ann', :'t2', 'Could you do $35?');

-- S3: deal requested.
select pg_temp.listing(:'ann', 'Cast-iron skillet', '12-inch skillet, seasoned and ready.', 2500) as l3 \gset
select pg_temp.start(:'ben', :'l3', 'Is the skillet still for sale?') as t3 \gset
select pg_temp.say(:'ann', :'t3', 'Yes it is!');
select pg_temp.as_user(:'ann');
select public.market_request_deal(:'t3') is not null as s3_requested;

-- S4: deal accepted.
select pg_temp.listing(:'ann', 'Set of 4 Brass Storm Lanterns', 'Work great, a bit of patina.', 3000) as l4 \gset
select pg_temp.start(:'ben', :'l4', 'Hi! Are these still available?') as t4 \gset
select pg_temp.say(:'ben', :'t4', '💵 Offer: $25 — does this work?');
select pg_temp.say(:'ann', :'t4', 'Sounds good — I accept your offer!');
select pg_temp.as_user(:'ann');
select public.market_request_deal(:'t4') is not null;
select pg_temp.as_user(:'ben');
select public.market_accept_deal(:'t4') is not null as s4_accepted;

-- S5: porch pickup proposed for tomorrow 2:00 PM.
select pg_temp.listing(:'ann', 'Oak bookshelf', 'Five shelves, 180 cm tall. You carry it.', 6000) as l5 \gset
select pg_temp.start(:'ben', :'l5', 'I would love the bookshelf.') as t5 \gset
select pg_temp.as_user(:'ann');
select public.market_request_deal(:'t5') is not null;
select pg_temp.as_user(:'ben');
select public.market_accept_deal(:'t5') is not null;
select pg_temp.as_user(:'ann');
select public.market_propose_pickup(:'t5', 'porch', null, :'tomorrow'::timestamp) is not null as s5_proposed;

-- S6: porch pickup confirmed, no address yet.
select pg_temp.listing(:'ann', 'Winter tires (set of 4)', '205/55R16 on rims, two seasons left.', 30000) as l6 \gset
select pg_temp.start(:'ben', :'l6', 'Do the tires fit a Civic?') as t6 \gset
select pg_temp.as_user(:'ann');
select public.market_request_deal(:'t6') is not null;
select pg_temp.as_user(:'ben');
select public.market_accept_deal(:'t6') is not null;
select pg_temp.as_user(:'ann');
select public.market_propose_pickup(:'t6', 'porch', null, :'tomorrow'::timestamp) is not null;
select pg_temp.as_user(:'ben');
select public.market_confirm_pickup(:'t6') is not null as s6_confirmed;

-- S7: porch address saved, revealed 1 hour before pickup.
select pg_temp.listing(:'ann', 'Rocking chair', 'Solid wood rocking chair with cushion.', 8000) as l7 \gset
select pg_temp.start(:'ben', :'l7', 'Is the rocking chair available?') as t7 \gset
select pg_temp.as_user(:'ann');
select public.market_request_deal(:'t7') is not null;
select pg_temp.as_user(:'ben');
select public.market_accept_deal(:'t7') is not null;
select pg_temp.as_user(:'ann');
select public.market_propose_pickup(:'t7', 'porch', null, :'tomorrow'::timestamp) is not null;
select pg_temp.as_user(:'ben');
select public.market_confirm_pickup(:'t7') is not null;
select pg_temp.as_user(:'ann');
select public.market_share_pickup_address(:'t7', '14 Mahogany Way SE — blue porch bin', '1h_before') is not null as s7_address;

-- S8: safe-spot meeting that was 2 hours ago (moved back in time below).
select pg_temp.listing(:'ann', 'Desk lamp', 'LED desk lamp with dimmer.', 1200) as l8 \gset
select pg_temp.start(:'ben', :'l8', 'Can I get the lamp?') as t8 \gset
select pg_temp.as_user(:'ann');
select public.market_request_deal(:'t8') is not null;
select pg_temp.as_user(:'ben');
select public.market_accept_deal(:'t8') is not null;
select pg_temp.as_user(:'ann');
select public.market_propose_pickup(:'t8', 'safe_spot', :'spot', :'tomorrow'::timestamp) is not null;
select pg_temp.as_user(:'ben');
select public.market_confirm_pickup(:'t8') is not null;

-- S9: completed (both marked done), reviews open.
select pg_temp.listing(:'ann', 'Board games bundle', 'Catan, Ticket to Ride and Carcassonne.', 5000) as l9 \gset
select pg_temp.start(:'ben', :'l9', 'Still have the games?') as t9 \gset
select pg_temp.as_user(:'ann');
select public.market_request_deal(:'t9') is not null;
select pg_temp.as_user(:'ben');
select public.market_accept_deal(:'t9') is not null;
select pg_temp.as_user(:'ann');
select public.market_propose_pickup(:'t9', 'safe_spot', :'spot', :'tomorrow'::timestamp) is not null;
select pg_temp.as_user(:'ben');
select public.market_confirm_pickup(:'t9') is not null;
select public.market_done(:'t9') is not null;
select pg_temp.as_user(:'ann');
select public.market_done(:'t9') ->> 'status' as s9_status;

-- S10: Ben chats first, then Cy's deal is confirmed, so the listing is pending for Ben.
select pg_temp.listing(:'ann', 'Garden tools', 'Rake, spade and pruning shears.', 2000) as l10 \gset
select pg_temp.start(:'ben', :'l10', 'Are the garden tools still available?') as t10 \gset
select pg_temp.start(:'cy', :'l10', 'I can pick up the tools today!') as t10c \gset
select pg_temp.as_user(:'ann');
select public.market_request_deal(:'t10c') is not null;
select pg_temp.as_user(:'cy');
select public.market_accept_deal(:'t10c') is not null as s10_pending;

-- S11: Ben sells, Ann buys; Ben has asked to confirm the deal.
select pg_temp.listing(:'ben', 'Coffee table', 'Round pine coffee table, 90 cm.', 4500) as l11 \gset
select pg_temp.start(:'ann', :'l11', 'Hi Ben, is the coffee table available?') as t11 \gset
select pg_temp.say(:'ben', :'t11', 'Yes! Happy to sell it to you.');
select pg_temp.as_user(:'ben');
select public.market_request_deal(:'t11') is not null as s11_requested;

reset role;

-- Time travel for S8: the meeting happened 2 hours ago.
update market.trades set meet_at = now() - interval '2 hours' where id = :'t8';

select l.title, t.status, coalesce(u.display_name, '?') as buyer,
       case when t.status = 'confirmed' and t.pickup_confirmed_at is not null then 'pickup_confirmed'
            when t.pickup_proposed_at is not null then 'pickup_proposed'
            when t.deal_accepted_at is not null then 'deal_accepted'
            when t.deal_requested_at is not null then 'deal_requested'
            else t.status end as stage
from market.listings l
left join market.trades t on t.listing_id = l.id
left join accounts.profiles u on u.user_id = t.other_id
where l.seller_id in (:'ann', :'ben')
order by l.created_at, t.created_at;
