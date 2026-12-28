-- LOCAL DEVELOPMENT ONLY (never production): a lived-in market for playtesting houses and Home → Market.
-- Five neighbours trade with each other over the last five months, with real items, prices, chats and
-- 👍 notes, plus a handful of open listings and chats in progress today.
--   Ann  (?devuser=1, Mahogany)     Ben (?devuser=2, Auburn Bay)
--   Cy   (Auburn Bay, no login)     Dana (Mahogany, no login)     Eli (Seton, no login)
-- Every step runs through the public market RPCs as that user (so rows look exactly like real play);
-- a finished trade is then moved back in time as a whole (listing, chat, messages, reviews).
-- Safe to re-run: it first deletes ALL market data (every user) and queued market emails.
-- Run (after `supabase db reset` or any time):
--   docker exec -i supabase_db_makecalgarytalk psql -U postgres -v ON_ERROR_STOP=1 -q < supabase/dev/dev-seed-market-history.sql

\set ann 'd0000000-0000-4000-8000-00000000de01'
\set ben 'd0000000-0000-4000-8000-00000000de02'
\set cy 'c0000000-0000-4000-8000-00000000c7a1'
\set dana 'c0000000-0000-4000-8000-00000000da4a'
\set eli 'c0000000-0000-4000-8000-0000000000e1'

-- Clean slate: the whole market.
delete from notify.outbox where kind like 'trade%' or kind like 'market%' or kind like 'listing%';
delete from market.note_reports; delete from market.reports; delete from market.watchers; delete from market.no_shows;
update market.listings set reserved_trade_id = null, done_trade_id = null;
delete from market.messages; delete from market.reviews; delete from market.trades; delete from market.listings;

-- Market open; three helper neighbours (no password, so no login) with old accounts and houses.
update eras.settings set market_override = true;
insert into auth.users (id, aud, role, email, created_at, updated_at) values
  (:'cy', 'authenticated', 'authenticated', 'cy@playtest.local', now() - interval '210 days', now()),
  (:'dana', 'authenticated', 'authenticated', 'dana@playtest.local', now() - interval '240 days', now()),
  (:'eli', 'authenticated', 'authenticated', 'eli@playtest.local', now() - interval '190 days', now())
on conflict (id) do nothing;
update auth.users set created_at = now() - interval '210 days' where id = :'cy' and created_at > now() - interval '210 days';
insert into accounts.profiles (user_id, display_name, community_code) values
  (:'cy', 'Cy', 'AUB'), (:'dana', 'Dana', 'MAH'), (:'eli', 'Eli', 'SET')
on conflict (user_id) do nothing;
insert into houses.houses (user_id, colour) values (:'cy', 'teal'), (:'dana', 'plum'), (:'eli', 'ochre')
on conflict (user_id) do nothing;
insert into verification.verified (user_id, community_code, calgary_day) values
  (:'ann', 'MAH', common.calgary_day(now())), (:'ben', 'AUB', common.calgary_day(now())),
  (:'cy', 'AUB', common.calgary_day(now())), (:'dana', 'MAH', common.calgary_day(now())),
  (:'eli', 'SET', common.calgary_day(now()))
on conflict do nothing;
insert into market.adults (user_id, wording_version) values
  (:'ann', 'v1'), (:'ben', 'v1'), (:'cy', 'v1'), (:'dana', 'v1'), (:'eli', 'v1')
on conflict do nothing;

create or replace function pg_temp.as_user(u uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, false) $$;

create or replace function pg_temp.listing(seller uuid, kind text, title text, body text, cents integer,
    handover text default 'either', etransfer boolean default false) returns uuid language plpgsql as $$
begin
  perform pg_temp.as_user(seller);
  return (public.market_create_listing(gen_random_uuid(), kind, title, body, cents, handover, true, etransfer) -> 'listing' ->> 'id')::uuid;
end $$;

-- Opens a chat: msgs[1] is the asker's first message, then the two sides take turns.
create or replace function pg_temp.chat(asker uuid, lid uuid, msgs text[]) returns uuid language plpgsql as $$
declare tid uuid; owner uuid; i int;
begin
  perform pg_temp.as_user(asker);
  tid := (public.market_start_trade(gen_random_uuid(), lid, msgs[1]) ->> 'id')::uuid;
  select seller_id into owner from market.listings where id = lid;
  for i in 2 .. coalesce(array_length(msgs, 1), 1) loop
    perform pg_temp.as_user(case when i % 2 = 0 then owner else asker end);
    perform public.market_send_message(gen_random_uuid(), tid, msgs[i]);
  end loop;
  return tid;
end $$;

-- Moves a listing and everything on it back by `ago` (listing posted `listed` earlier still).
create or replace function pg_temp.back(lid uuid, ago interval, listed interval default interval '2 days') returns void language plpgsql as $$
begin
  update market.messages m set created_at = m.created_at - ago, calgary_day = common.calgary_day(m.created_at - ago)
   where m.trade_id in (select id from market.trades where listing_id = lid);
  update market.reviews r set created_at = r.created_at - ago, calgary_day = common.calgary_day(r.created_at - ago)
   where r.trade_id in (select id from market.trades where listing_id = lid);
  update market.trades t set
      created_at = t.created_at - ago, calgary_day = common.calgary_day(t.created_at - ago),
      completed_day = case when t.completed_day is null then null else common.calgary_day(coalesce(t.picked_up_at, t.created_at) - ago) end,
      ended_at = t.ended_at - ago, owner_read_at = t.owner_read_at - ago, other_read_at = t.other_read_at - ago,
      appt_proposed_at = t.appt_proposed_at - ago, appt_ok_at = t.appt_ok_at - ago, released_at = t.released_at - ago,
      picked_up_at = t.picked_up_at - ago, pickup_note_at = t.pickup_note_at - ago, not_me_at = t.not_me_at - ago
   where t.listing_id = lid;
  update market.listings l set
      created_at = l.created_at - ago - listed, calgary_day = common.calgary_day(l.created_at - ago - listed),
      reserved_at = l.reserved_at - ago, reserve_checked_at = l.reserve_checked_at - ago,
      done_at = l.done_at - ago, done_day = case when l.done_at is null then null else common.calgary_day(l.done_at - ago) end
   where l.id = lid;
  delete from notify.outbox where ref = lid or ref in (select id from market.trades where listing_id = lid);
end $$;

-- A whole finished trade `days` ago: listed, chatted, reserved, done, reviewed by each side
-- (null = no review yet; '' = 👍 without a note; a note starting with '-' = 😕 with that note).
create or replace function pg_temp.past(days int, seller uuid, buyer uuid, kind text, title text, body text,
    cents integer, msgs text[], buyer_review text, seller_review text,
    handover text default 'either', etransfer boolean default false) returns void language plpgsql as $$
declare lid uuid; tid uuid;
begin
  lid := pg_temp.listing(seller, kind, title, body, cents, handover, etransfer);
  tid := pg_temp.chat(buyer, lid, msgs);
  perform pg_temp.as_user(seller);
  perform public.market_reserve(tid);
  perform public.market_complete(lid, tid);
  if buyer_review is not null then
    perform pg_temp.as_user(buyer);
    perform public.market_review(tid, left(buyer_review, 1) <> '-', ltrim(buyer_review, '-'));
  end if;
  if seller_review is not null then
    perform pg_temp.as_user(seller);
    perform public.market_review(tid, left(seller_review, 1) <> '-', ltrim(seller_review, '-'));
  end if;
  perform pg_temp.back(lid, make_interval(days => days, hours => (days * 7) % 9),
                       make_interval(days => 1 + days % 4));
end $$;

-- ===== Finished trades, oldest first (about five months) =====
select pg_temp.past(150, :'dana', :'ann', 'sell', 'Kids snow pants (size 6)', 'Columbia snow pants, no rips. Outgrown after one winter.', 2000,
  array['Hi! Are the snow pants still available?', 'Yes they are!', 'Great, could I grab them this evening?', 'Sure, anytime after 6.'],
  'Super easy pickup, thank you!', 'Quick and friendly');
select pg_temp.past(146, :'ann', :'ben', 'sell', 'Weber kettle grill', '22-inch charcoal grill with cover. Grates cleaned.', 8000,
  array['Is the grill still for sale?', 'It is!', '💵 Offer: $70 — does this work?', 'Sounds good — I accept your offer!', 'Perfect, I can pick it up Saturday morning.'],
  'Grill was spotless, exactly as described', '');
select pg_temp.past(141, :'eli', :'cy', 'free', 'Moving boxes', 'About 25 boxes, mixed sizes, plus packing paper.', null,
  array['Could I have the boxes? Moving next week.', 'Absolutely, they are by the garage.', 'Thank you so much!'],
  'Saved me a trip to the store', '', 'home');
select pg_temp.past(137, :'ann', :'dana', 'sell', 'Baby bouncer', 'Fisher-Price bouncer, vibrates, washed cover.', 2500,
  array['Hi Ann, is the bouncer available?', 'Yes! It works great.', 'Could I come by tomorrow at 10?', 'See you then.'],
  'Lovely neighbour, bouncer works perfectly', 'Right on time');
select pg_temp.past(132, :'ben', :'eli', 'sell', 'Cross-country skis', 'Fischer skis 190 cm with poles and size 44 boots.', 12000,
  array['Do the boots fit a size 10?', 'They are 44, roughly a 10.', '💵 Offer: $100 — does this work?', 'Could you do $110?', 'Deal, $110 works.'],
  'Skis in great shape, fair price', '');
select pg_temp.past(128, :'cy', :'ann', 'sell', 'Stand mixer', 'KitchenAid tilt-head mixer, red, with three attachments.', 18000,
  array['Is the mixer still available?', 'Yes, barely used.', 'Can I see it working when I pick it up?', 'Of course, I will plug it in for you.'],
  'Mixer works like new', 'Easy to deal with', 'either', true);
select pg_temp.past(124, :'dana', :'ben', 'free', 'Toddler books bundle', 'About 30 board books. Some chewed corners.', null,
  array['Could I have the books for my nephew?', 'Of course! They are on the porch.'],
  'Kids love them, thank you', '', 'home');
select pg_temp.past(119, :'ann', :'eli', 'sell', 'Office chair', 'Ergonomic mesh chair, adjustable arms. Some wear on the seat.', 6000,
  array['Is the chair adjustable for tall people?', 'Yes, the seat goes quite high.', 'Great, can I pick it up Thursday?', 'Thursday works.'],
  '', 'Friendly and on time');
select pg_temp.past(115, :'ben', :'cy', 'sell', 'PS4 controller', 'Official controller, new battery last year.', 2500,
  array['Does it hold a charge well?', 'Lasts a full evening.', 'I will take it.'],
  '-Stick drifts a little, not mentioned', 'Nice to meet');
select pg_temp.past(110, :'eli', :'ann', 'sell', 'Indoor bike trainer', 'Wheel-on trainer, quiet, fits most road bikes.', 9000,
  array['Would it fit a 700c hybrid?', 'Yes, it fits 700c.', '💵 Offer: $80 — does this work?', 'Sounds good — I accept your offer!'],
  'Great for the winter, thanks', '');
select pg_temp.past(106, :'ann', :'cy', 'free', 'Garden pots', 'Six clay pots, various sizes.', null,
  array['Could I have the pots?', 'Sure! Come by anytime.'],
  'Thanks, these will get used', '', 'home');
select pg_temp.past(101, :'dana', :'eli', 'sell', 'Crib mattress', 'Firm crib mattress, waterproof cover, smoke-free home.', 4000,
  array['Is the mattress still available?', 'Yes!', 'Can I come tonight?', 'Tonight is fine.'],
  'Clean and as described', 'Pleasant, quick pickup');
select pg_temp.past(97, :'ben', :'ann', 'sell', 'Air fryer', 'Ninja 4 qt air fryer, works great.', 4500,
  array['Hi Ben, still have the air fryer?', 'I do.', 'Could you hold it until Sunday?', 'No problem, Sunday it is.'],
  'Works great, thank you', 'Easy trade');
select pg_temp.past(92, :'cy', :'dana', 'sell', 'Kids balance bike', 'Strider balance bike, blue.', 5000,
  array['Is the balance bike for a 2 year old?', 'Works from about 18 months.', 'Perfect, I will take it.'],
  'My daughter loves it', '');
select pg_temp.past(88, :'ann', :'ben', 'sell', 'Snowblower', 'Single-stage electric snowblower. Clears the driveway fine.', 15000,
  array['Is the snowblower still available?', 'Yes!', '💵 Offer: $130 — does this work?', 'Could we meet at $140?', 'Okay, $140.'],
  'Saved my back this winter', 'Great to deal with');
select pg_temp.past(84, :'eli', :'ben', 'free', 'Old monitor', '24-inch monitor, HDMI. A dead pixel near the corner.', null,
  array['Could I have the monitor?', 'Yes, it is yours.'],
  '', '', 'home');
select pg_temp.past(79, :'ann', :'dana', 'sell', 'Winter boots (women''s 8)', 'Sorel boots, worn one season.', 6000,
  array['Are the boots still for sale?', 'Yes!', 'Can I try them on at pickup?', 'Sure, no pressure.'],
  'Boots fit perfectly, thanks Ann', 'Always a pleasure');
select pg_temp.past(75, :'ben', :'dana', 'sell', 'High chair', 'IKEA high chair with tray, cleaned.', 1500,
  array['Is the high chair available?', 'Yes, come by anytime.'],
  'Clean and easy', '');
select pg_temp.past(71, :'cy', :'eli', 'sell', 'Camping tent (4 person)', 'Coleman tent, all poles and pegs, no leaks.', 7000,
  array['Any holes in the tent?', 'None, used three summers.', 'Great, I will take it.'],
  'Tent was in great shape', 'Fast and friendly');
select pg_temp.past(66, :'ann', :'cy', 'sell', 'Board games bundle', 'Catan, Ticket to Ride and Carcassonne. All pieces counted.', 5000,
  array['Still have the games?', 'Yes, all pieces are there.', 'Could I grab them tomorrow?', 'Tomorrow works.'],
  'All pieces there, as promised', 'Lovely chat at the door');
select pg_temp.past(62, :'dana', :'ann', 'free', 'Maternity clothes', 'A bag of maternity clothes, sizes S–M.', null,
  array['My sister would love these, could I have them?', 'Of course!'],
  'So kind, thank you', '', 'home');
select pg_temp.past(58, :'eli', :'cy', 'sell', 'Bike rack (hitch)', 'Two-bike hitch rack, 2-inch receiver.', 11000,
  array['Does it fit a 2-inch hitch?', 'Yes, 2-inch.', '💵 Offer: $90 — does this work?', 'Could you do $100?', 'Deal.'],
  'Fits my hitch perfectly', '', 'either', true);
select pg_temp.past(54, :'ben', :'ann', 'sell', 'Coffee table', 'Round pine coffee table, 90 cm.', 4500,
  array['Hi Ben, is the coffee table available?', 'Yes! Happy to sell it to you.', 'Could I pick it up Saturday?', 'Saturday is good.'],
  'Table is lovely, thanks', 'Smooth pickup');
select pg_temp.past(49, :'ann', :'eli', 'sell', 'Dining chairs (set of 4)', 'Solid wood chairs, one has a small scratch.', 12000,
  array['Are the chairs sturdy?', 'Very, no wobble.', 'Can I bring my van Sunday?', 'Sunday afternoon works.'],
  'Chairs are solid, great value', 'Friendly');
select pg_temp.past(44, :'cy', :'ben', 'sell', 'Hockey skates (men''s 10)', 'Bauer skates, sharpened last month.', 6000,
  array['Are the skates still for sale?', 'They are.', 'I will take them tonight.'],
  '', 'Good trade');
select pg_temp.past(40, :'dana', :'cy', 'sell', 'Rocking chair', 'Solid wood rocking chair with cushion.', 8000,
  array['Is the rocking chair available?', 'Yes!', 'Could I come by at 5?', 'See you at 5.'],
  'Beautiful chair, thank you', 'Very pleasant');
select pg_temp.past(35, :'ann', :'ben', 'free', 'Halloween decorations', 'Box of decorations: lights, skeleton, pumpkins.', null,
  array['Kids would love these, still available?', 'Yes, they are yours!'],
  'Thank you, the kids are thrilled', '', 'home');
select pg_temp.past(31, :'eli', :'dana', 'sell', 'Kids ski helmet', 'Size S helmet, no impacts.', 3000,
  array['Is the helmet still available?', 'Yes.', 'Great, I will pick it up tomorrow.'],
  'Helmet like new', '');
select pg_temp.past(26, :'ann', :'cy', 'sell', 'Microwave', 'Panasonic microwave, 1.2 cu ft, works perfectly.', 4000,
  array['Is the microwave still for sale?', 'It is.', 'Could I grab it after work?', 'After work is fine.'],
  'Works perfectly, thanks Ann', 'Quick and easy');
select pg_temp.past(22, :'ben', :'eli', 'sell', 'Winter tires (set of 4)', '205/55R16 on rims, two seasons left.', 30000,
  array['Do the tires fit a Civic?', 'They do — meet at the Seton library tomorrow?', 'Perfect, see you there.'],
  'Tires as described, fair price', 'Easy meet-up', 'meet', true);
select pg_temp.past(18, :'cy', :'ann', 'free', 'Houseplant (monstera)', 'Big monstera, needs a bigger pot.', null,
  array['Could I give the monstera a new home?', 'Please do!'],
  'Gorgeous plant, thank you', '', 'home');
select pg_temp.past(14, :'dana', :'ben', 'sell', 'Kids bike (20-inch)', 'Trek kids bike, new tubes.', 9000,
  array['Is the bike still available?', 'Yes!', '💵 Offer: $80 — does this work?', 'Sounds good — I accept your offer!'],
  'Bike is great, thanks Dana', 'Friendly');
select pg_temp.past(10, :'ann', :'dana', 'sell', 'Christmas tree (7 ft)', 'Artificial pre-lit tree, all lights work.', 7000,
  array['Is the tree still for sale?', 'Yes, all the lights work.', 'Can I pick it up Friday evening?', 'Friday works.'],
  'Tree looks amazing, thank you', 'Always great');
select pg_temp.past(6, :'eli', :'ben', 'sell', 'Shovel and ice chopper', 'Steel shovel plus ice chopper.', 2500,
  array['Are these still available?', 'Yes.', 'I will grab them tomorrow.'],
  'Just what I needed', null);
-- Done 3 days ago, nobody has reviewed yet: Ann sees "How did it go?".
select pg_temp.past(3, :'eli', :'ann', 'sell', 'Winter jacket (women''s M)', 'Arc''teryx down jacket, small repair on the cuff.', 15000,
  array['Is the jacket still available?', 'It is!', '💵 Offer: $130 — does this work?', 'Sounds good — I accept your offer!'],
  null, null);
select pg_temp.past(2, :'ann', :'ben', 'sell', 'Kitchen stools (pair)', 'Two counter-height stools, 65 cm seat.', 5000,
  array['Are the stools still for sale?', 'Yes!', 'Could I pick them up tonight?', 'Tonight is fine.'],
  null, null);

-- ===== Open listings today =====
select pg_temp.listing(:'ann', 'sell', 'Patio heater', 'Propane patio heater, tank not included.', 12000) as heater \gset
select pg_temp.listing(:'ann', 'sell', 'Kids bike (16-inch)', 'Training wheels included, pink.', 6000, 'home') as kidbike \gset
select pg_temp.listing(:'ann', 'free', 'Moving boxes (about 20)', 'Mixed sizes, flattened.', null, 'home') as boxes \gset
select pg_temp.listing(:'ben', 'sell', 'Instant Pot (6 qt)', 'Duo model, all parts, barely used.', 5500) as ipot \gset
select pg_temp.listing(:'ben', 'sell', 'Hockey bag and stick', 'Wheeled bag and a senior stick, left-handed.', 4000) as hbag \gset
select pg_temp.listing(:'cy', 'sell', 'Snowboard boots (size 9)', 'Burton boots, two seasons.', 7000) as boots \gset
select pg_temp.listing(:'cy', 'free', 'Houseplant cuttings', 'Pothos and spider plant cuttings, rooted.', null, 'home') as cuttings \gset
select pg_temp.listing(:'dana', 'sell', 'Stroller (UPPAbaby Vista)', 'With bassinet and rain cover. Smoke-free home.', 35000, 'either', true) as stroller \gset
select pg_temp.listing(:'dana', 'looking', 'Looking for a toddler sled', 'Plastic sled with a back rest, for a 2 year old.', null) as sled \gset
select pg_temp.listing(:'eli', 'sell', 'Road bike (54 cm)', 'Aluminum frame, Shimano 105, new chain.', 45000, 'either', true) as roadbike \gset
select pg_temp.listing(:'eli', 'swap', 'Jigsaw puzzles to swap', 'Three 1000-piece puzzles, all pieces. Swap for others.', null) as puzzles \gset

-- ===== Chats in progress today =====
-- Ben bargains for Ann's patio heater.
select pg_temp.chat(:'ben', :'heater', array['Hi Ann, is the heater still available?', 'Yes it is!', '💵 Offer: $100 — does this work?']) as t_heater \gset
-- Cy asks about the heater too.
select pg_temp.chat(:'cy', :'heater', array['Does the heater come with a cover?']) as t_heater2 \gset
-- Ann reserved the kids bike for Eli 26 hours ago: Ann sees "Did you sell it to Eli?".
select pg_temp.chat(:'eli', :'kidbike', array['Is the bike still available? For my daughter.', 'Yes! Want to come by tomorrow?', 'Tomorrow after school works.']) as t_kidbike \gset
select pg_temp.as_user(:'ann');
select public.market_reserve(:'t_kidbike') is not null as reserved_kidbike;
-- Dana reserved her stroller for Ann and sent her address: Ann sees 🏠 See address.
select pg_temp.chat(:'ann', :'stroller', array['Hi Dana! Is the stroller still available?', 'It is! Reserved it for you.', 'Thank you! I can come Saturday morning.']) as t_stroller \gset
select pg_temp.as_user(:'dana');
select public.market_reserve(:'t_stroller') is not null as reserved_stroller;
select public.market_share_pickup_address(:'t_stroller', 'Side door, ring the bell') is not null as address_stroller;
-- Ben reserved the Instant Pot for Cy.
select pg_temp.chat(:'cy', :'ipot', array['Is the Instant Pot still for sale?', 'Yes, reserved for you!']) as t_ipot \gset
select pg_temp.as_user(:'ben');
select public.market_reserve(:'t_ipot') is not null as reserved_ipot;
-- Ann has a sled for Dana's "looking" post.
select pg_temp.chat(:'ann', :'sled', array['I have a red toddler sled with a back rest, happy to pass it on.', 'That would be perfect, thank you!']) as t_sled \gset
-- Ann asks Eli about the road bike.
select pg_temp.chat(:'ann', :'roadbike', array['Hi Eli, would the 54 cm fit someone 5''8"?', 'Should be just right. Want to test ride it?']) as t_roadbike \gset

select pg_temp.as_user(null);
update market.listings set reserved_at = now() - interval '26 hours' where id = :'kidbike';
update market.trades set created_at = now() - interval '28 hours', calgary_day = common.calgary_day(now() - interval '28 hours')
 where id = :'t_kidbike';
update market.messages set created_at = created_at - interval '28 hours', calgary_day = common.calgary_day(created_at - interval '28 hours')
 where trade_id = :'t_kidbike';
update market.listings set created_at = now() - interval '3 days', calgary_day = common.calgary_day(now() - interval '3 days')
 where id in (:'kidbike', :'stroller', :'roadbike');
delete from notify.outbox where kind like 'trade%' and send_after < now() + interval '1 hour';

-- Summary: done trades per person and 👍 notes received.
select p.display_name as who,
       (select count(*) from market.listings l where l.seller_id = p.user_id and l.done_trade_id is not null) as sold_or_gave,
       (select count(*) from market.trades t join market.listings l on l.done_trade_id = t.id where t.other_id = p.user_id) as got,
       (select count(*) from market.listings l where l.seller_id = p.user_id and l.status = 'open' and l.done_trade_id is null) as open_now,
       (select count(*) from market.reviews r where r.subject_id = p.user_id and r.good and r.note <> '') as notes
from accounts.profiles p where p.user_id in (:'ann', :'ben', :'cy', :'dana', :'eli')
order by p.display_name;
