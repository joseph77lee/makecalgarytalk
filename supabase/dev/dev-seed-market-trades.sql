-- LOCAL DEVELOPMENT ONLY (never production): market trade-chat playtest data (requirement v2.16: the giver sends the first card).
-- Opens the market, verifies the two dev users (Ann = ?devuser=1, Mahogany; Ben = ?devuser=2, Auburn Bay)
-- plus a non-login helper "Cy", and puts one listing at every trade step so each card of the trade chat can
-- be opened directly. Safe to re-run: it first deletes all market data of these three users (listings,
-- trades, messages, answers, no-shows, disputes, reminders and check-ins).
-- Run (after `supabase db reset` or any time):
--   docker exec -i supabase_db_makecalgarytalk psql -U postgres -v ON_ERROR_STOP=1 < supabase/dev/dev-seed-market-trades.sql
--
-- Listings (seller Ann unless noted) and where they start, viewed from Market → My trades:
--   S1  Snow shovel           no trade yet                    → Ben runs the whole flow from Browse
--   S2  Kids hockey skates    chatting                        → Ann sends the card; Ben can ask for one
--   S3  Cast-iron skillet     Ben's changed card waits for Ann → Ann: Accept / Change…
--   S4  Brass storm lanterns  Ann's porch card waits for Ben  → Ben: Accept / Change…
--   S5  Oak bookshelf         agreed, porch, no address yet   → Ann shares the address; Ben waits
--   S6  Rocking chair         agreed, address saved (1h)      → Ben sees the locked address
--   S7  Desk lamp             meeting 2 hours ago             → both see "How did the trade go?"
--   S8  Winter tires          Ann answered 👍 (closed)        → Ben: "Ann confirmed" + Didn't meet; Ann: Undo
--   S9  Board games bundle    Ann and Cy both confirmed       → Ann sees "Both confirmed" and Cy's rating
--   S10 Garden tools          agreed with Cy                  → Ben sees "Pending with another neighbour"
--   S11 Coffee table (Ben)    Ben's card waits for Ann        → Ann accepts as the buyer
--   S12 Bird feeder (Ben)     closed after 48 hours           → Ben: "did it happen?" + relist; Ann: same question
-- Ann and Ben have no credited trade yet, so their first both-confirmed trade earns +10 each; the next one
-- within 30 days shows the pair limit.

\set ann 'd0000000-0000-4000-8000-00000000de01'
\set ben 'd0000000-0000-4000-8000-00000000de02'
\set cy 'c0000000-0000-4000-8000-00000000c7a1'

-- Clean slate for the three users.
create temp table pt_trades as
  select t.id from market.trades t join market.listings l on l.id = t.listing_id
  where l.seller_id in (:'ann', :'ben', :'cy') or t.other_id in (:'ann', :'ben', :'cy');
delete from notify.outbox where kind in ('trade_reminder', 'trade_checkin') and ref in (select id from pt_trades);
delete from materials.entries where reason = 'trade' and ref in (select id from pt_trades);
delete from market.messages where trade_id in (select id from pt_trades);
delete from market.reviews where trade_id in (select id from pt_trades);
delete from market.no_shows where trade_id in (select id from pt_trades);
delete from market.disputes where trade_id in (select id from pt_trades);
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
create or replace function pg_temp.listing(seller text, kind text, title text, body text, cents integer) returns uuid language sql as $$
  select pg_temp.as_user(seller);
  select (public.market_create_listing(gen_random_uuid(), kind, title, body, cents) -> 'listing' ->> 'id')::uuid $$;
create or replace function pg_temp.start(buyer text, lid uuid, msg text) returns uuid language sql as $$
  select pg_temp.as_user(buyer);
  select (public.market_start_trade(gen_random_uuid(), lid, msg) ->> 'id')::uuid $$;
create or replace function pg_temp.say(who text, tid uuid, msg text) returns void language sql as $$
  select pg_temp.as_user(who);
  select public.market_send_message(gen_random_uuid(), tid, msg);
  select null::void $$;
create or replace function pg_temp.card(who text, tid uuid, cents integer, kind text, spot text, meet text) returns text language sql as $$
  select pg_temp.as_user(who);
  select public.market_propose_deal(tid, cents, kind, spot, meet::timestamp) ->> 'stage' $$;
create or replace function pg_temp.accept(who text, tid uuid) returns text language sql as $$
  select pg_temp.as_user(who);
  select public.market_accept_deal(tid) ->> 'stage' $$;
create or replace function pg_temp.answer(who text, tid uuid, a text, note text) returns text language sql as $$
  select pg_temp.as_user(who);
  select public.market_answer(tid, a, note) ->> 'status' $$;

set role authenticated;

-- S1: listing only.
select pg_temp.listing(:'ann', 'sell', 'Snow shovel', 'Ergonomic snow shovel, used one winter.', 1500) as s1 \gset

-- S2: chatting (price talk in messages).
select pg_temp.listing(:'ann', 'sell', 'Kids hockey skates', 'Size 3 youth skates, sharpened last month.', 4000) as l2 \gset
select pg_temp.start(:'ben', :'l2', 'Hi! Are these still available?') as t2 \gset
select pg_temp.say(:'ben', :'t2', '💵 Offer: $30 — does this work?');
select pg_temp.say(:'ann', :'t2', 'Could you do $35?');

-- S3: Ann's card ($25), then Ben's changed card ($22 at the safe spot tomorrow) waits for Ann.
select pg_temp.listing(:'ann', 'sell', 'Cast-iron skillet', '12-inch skillet, seasoned and ready.', 2500) as l3 \gset
select pg_temp.start(:'ben', :'l3', 'Is the skillet still for sale?') as t3 \gset
select pg_temp.say(:'ann', :'t3', 'Yes it is!');
select pg_temp.card(:'ann', :'t3', 2500, 'safe_spot', :'spot', :'tomorrow');
select pg_temp.card(:'ben', :'t3', 2200, 'safe_spot', :'spot', :'tomorrow') as s3_stage;

-- S4: Ann's porch card ($25 tomorrow) waits for Ben.
select pg_temp.listing(:'ann', 'sell', 'Set of 4 Brass Storm Lanterns', 'Work great, a bit of patina.', 3000) as l4 \gset
select pg_temp.start(:'ben', :'l4', 'Hi! Are these still available?') as t4 \gset
select pg_temp.say(:'ben', :'t4', '💵 Offer: $25 — does this work?');
select pg_temp.say(:'ann', :'t4', 'Sounds good — I accept your offer!');
select pg_temp.card(:'ann', :'t4', 2500, 'porch', null, :'tomorrow') as s4_stage;

-- S5: agreed porch pickup tomorrow 2 PM, no address yet.
select pg_temp.listing(:'ann', 'sell', 'Oak bookshelf', 'Five shelves, 180 cm tall. You carry it.', 6000) as l5 \gset
select pg_temp.start(:'ben', :'l5', 'I would love the bookshelf.') as t5 \gset
select pg_temp.card(:'ann', :'t5', 6000, 'porch', null, :'tomorrow');
select pg_temp.accept(:'ben', :'t5') as s5_stage;

-- S6: agreed porch pickup, address saved to reveal 1 hour before.
select pg_temp.listing(:'ann', 'sell', 'Rocking chair', 'Solid wood rocking chair with cushion.', 8000) as l6 \gset
select pg_temp.start(:'ben', :'l6', 'Is the rocking chair available?') as t6 \gset
select pg_temp.card(:'ann', :'t6', 7500, 'porch', null, :'later');
select pg_temp.accept(:'ben', :'t6');
select pg_temp.as_user(:'ann');
select public.market_share_pickup_address(:'t6', '14 Mahogany Way SE — blue porch bin', '1h_before') ->> 'pickup_reveal_mode' as s6_mode;

-- S7: agreed safe-spot meeting (moved to 2 hours ago below).
select pg_temp.listing(:'ann', 'sell', 'Desk lamp', 'LED desk lamp with dimmer.', 1200) as l7 \gset
select pg_temp.start(:'ben', :'l7', 'Can I get the lamp?') as t7 \gset
select pg_temp.card(:'ann', :'t7', 1200, 'safe_spot', :'spot', :'tomorrow');
select pg_temp.accept(:'ben', :'t7');

-- S8: agreed safe-spot meeting (moved to 3 hours ago below, then Ann answers).
select pg_temp.listing(:'ann', 'sell', 'Winter tires (set of 4)', '205/55R16 on rims, two seasons left.', 30000) as l8 \gset
select pg_temp.start(:'ben', :'l8', 'Do the tires fit a Civic?') as t8 \gset
select pg_temp.card(:'ann', :'t8', 28000, 'safe_spot', :'spot', :'tomorrow');
select pg_temp.accept(:'ben', :'t8');

-- S9: Ann and Cy (moved to yesterday below, then both answer).
select pg_temp.listing(:'ann', 'sell', 'Board games bundle', 'Catan, Ticket to Ride and Carcassonne.', 5000) as l9 \gset
select pg_temp.start(:'cy', :'l9', 'Still have the games?') as t9 \gset
select pg_temp.card(:'ann', :'t9', 5000, 'safe_spot', :'spot', :'tomorrow');
select pg_temp.accept(:'cy', :'t9');

-- S10: Ben chats first, then Ann and Cy agree, so the listing is pending for Ben.
select pg_temp.listing(:'ann', 'sell', 'Garden tools', 'Rake, spade and pruning shears.', 2000) as l10 \gset
select pg_temp.start(:'ben', :'l10', 'Are the garden tools still available?') as t10 \gset
select pg_temp.start(:'cy', :'l10', 'I can pick up the tools today!') as t10c \gset
select pg_temp.card(:'ann', :'t10c', 2000, 'safe_spot', :'spot', :'tomorrow');
select pg_temp.accept(:'cy', :'t10c') as s10_stage;

-- S11: Ben sells, Ann buys; Ben's card waits for Ann.
select pg_temp.listing(:'ben', 'sell', 'Coffee table', 'Round pine coffee table, 90 cm.', 4500) as l11 \gset
select pg_temp.start(:'ann', :'l11', 'Hi Ben, is the coffee table available?') as t11 \gset
select pg_temp.say(:'ben', :'t11', 'Yes! Happy to sell it to you.');
select pg_temp.card(:'ben', :'t11', 4500, 'safe_spot', :'spot', :'tomorrow') as s11_stage;

-- S12: Ben gives away a bird feeder, agreed with Ann (moved to 50 hours ago and closed by time below).
select pg_temp.listing(:'ben', 'free', 'Bird feeder', 'Cedar feeder, hangs from a branch.', null) as l12 \gset
select pg_temp.start(:'ann', :'l12', 'Could I have the bird feeder?') as t12 \gset
select pg_temp.card(:'ben', :'t12', null, 'safe_spot', :'spot', :'tomorrow');
select pg_temp.accept(:'ann', :'t12');

reset role;

-- Time travel: meetings that already happened.
update market.trades set meet_at = now() - interval '2 hours' where id = :'t7';
update market.trades set meet_at = now() - interval '3 hours' where id = :'t8';
update market.trades set meet_at = now() - interval '26 hours' where id = :'t9';
update market.trades set meet_at = now() - interval '50 hours' where id = :'t12';
select market.auto_close_trades() as s12_closed_by_time;

set role authenticated;
select pg_temp.answer(:'ann', :'t8', 'good', '') as s8_status;
select pg_temp.answer(:'ann', :'t9', 'good', '') as s9_first;
select pg_temp.answer(:'cy', :'t9', 'good', 'Friendly and right on time') as s9_status;
reset role;

select l.title, t.status, coalesce(u.display_name, '?') as buyer,
       case when t.status = 'completed' then 'closed'
            when t.deal_agreed_at is not null and t.meet_at <= now() then 'check_in'
            when t.deal_agreed_at is not null then 'agreed'
            when t.deal_proposed_at is not null then 'card'
            else t.status end as stage,
       (select count(*) from market.reviews r where r.trade_id = t.id) as answers,
       t.credited_at is not null as credited
from market.listings l
left join market.trades t on t.listing_id = l.id
left join accounts.profiles u on u.user_id = t.other_id
where l.seller_id in (:'ann', :'ben')
order by l.created_at, t.created_at;
