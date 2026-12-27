-- Module: market — the house market record (requirement v2.28 §9, §13.3; PLAN M14E): my own record for
-- Home → Market, another resident's house section (anon vs signed in, blocked viewer, 90-day boundary, no
-- prices / partners / times / 😕 in the payload), 👍 notes that look private stay private, note reports and
-- the operator queue, and trade_json.recent_done for Chats.
begin;
select plan(58);

delete from market.note_reports; delete from market.reports; delete from market.watchers; delete from market.no_shows;
delete from market.reviews; delete from market.trades; delete from market.listings; delete from market.adults;
delete from verification.checks; delete from verification.attempts; delete from verification.verified;
delete from eras.seen; delete from eras.museum; delete from eras.reached;
delete from social.blocks; delete from social.items; delete from social.badges; delete from materials.entries; delete from talk.activity;
delete from houses.houses; delete from accounts.profiles;
update eras.settings set market_override = true;

insert into auth.users (id, aud, role, email, created_at, updated_at) values
  ('a0000000-0000-4000-8000-0000000000a1', 'authenticated', 'authenticated', 'ann@h.local', now() - interval '30 days', now()),
  ('b0000000-0000-4000-8000-0000000000b1', 'authenticated', 'authenticated', 'ben@h.local', now() - interval '30 days', now()),
  ('c0000000-0000-4000-8000-0000000000c1', 'authenticated', 'authenticated', 'cy@h.local', now() - interval '30 days', now()),
  ('d0000000-0000-4000-8000-0000000000d1', 'authenticated', 'authenticated', 'dee@h.local', now() - interval '30 days', now()),
  ('e0000000-0000-4000-8000-0000000000e1', 'authenticated', 'authenticated', 'eve@h.local', now() - interval '30 days', now());
insert into accounts.profiles (user_id, display_name, community_code) values
  ('a0000000-0000-4000-8000-0000000000a1', 'Ann', 'MAH'),
  ('b0000000-0000-4000-8000-0000000000b1', 'Ben', 'AUB'),
  ('c0000000-0000-4000-8000-0000000000c1', 'Cy', 'MAH'),
  ('d0000000-0000-4000-8000-0000000000d1', 'Dee', 'MAH'),
  ('e0000000-0000-4000-8000-0000000000e1', 'Eve', 'MAH');
insert into verification.verified (user_id, community_code, calgary_day)
select user_id, community_code, common.calgary_day(now()) from accounts.profiles;
insert into market.adults (user_id, wording_version) select user_id, 'v1' from accounts.profiles;

create temp table ids (k text primary key, v uuid);
grant all on ids to authenticated, anon;
create or replace function pg_temp.v(k text) returns uuid language sql as $$ select v from ids where k = $1 $$;
create or replace function pg_temp.as_user(u text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true)
$$;
grant execute on function pg_temp.v(text) to authenticated, anon;
create or replace function pg_temp.ann() returns uuid language sql as $$ select 'a0000000-0000-4000-8000-0000000000a1'::uuid $$;
insert into ids select 'house', (houses.ensure(pg_temp.ann())).id;

-- privacy filter
select ok(market.looks_private('email me at ann.l@example.com'), 'an email looks private');
select ok(market.looks_private('call 403-555-1234'), 'a phone number looks private');
select ok(market.looks_private('text me (403) 555 1234'), 'a phone number with spaces and brackets too');
select ok(market.looks_private('pick up at 12 Mahogany Way SE'), 'a street address looks private');
select ok(market.looks_private('T3M 1A1'), 'a postal code looks private');
select ok(not market.looks_private('Quick and kind, a 2 way trade went great'), 'ordinary text is fine');
select ok(not market.looks_private('Paid $20, 5 stars, would trade again in 2027'), 'prices, stars and years are fine');

-- A helper: Ann posts, a buyer chats, Ann reserves and marks it done.
create or replace function pg_temp.sold(k text, title text, buyer uuid) returns void language plpgsql as $$
declare l uuid; t uuid;
begin
  perform pg_temp.as_user('a0000000-0000-4000-8000-0000000000a1');
  l := ((public.market_create_listing(gen_random_uuid(), 'sell', title, 'In good shape, see photos', 2500)) -> 'listing' ->> 'id')::uuid;
  perform pg_temp.as_user(buyer::text);
  t := ((public.market_start_trade(gen_random_uuid(), l, 'Hi, is it still available?')) ->> 'id')::uuid;
  perform pg_temp.as_user('a0000000-0000-4000-8000-0000000000a1');
  perform public.market_reserve(t);
  perform public.market_complete(l, t);
  insert into ids values (k, l), ('t_' || k, t);
end
$$;

set local role authenticated;
select pg_temp.sold('lamp', 'Brass lamp', 'b0000000-0000-4000-8000-0000000000b1');
select pg_temp.sold('chair', 'Rocking chair', 'c0000000-0000-4000-8000-0000000000c1');
select pg_temp.sold('kettle', 'Electric kettle', 'd0000000-0000-4000-8000-0000000000d1');
select pg_temp.sold('desk', 'Old desk', 'd0000000-0000-4000-8000-0000000000d1');
select pg_temp.sold('stool', 'Bar stool', 'c0000000-0000-4000-8000-0000000000c1');
select pg_temp.as_user('a0000000-0000-4000-8000-0000000000a1');
select public.market_create_listing(gen_random_uuid(), 'sell', 'Wool rug', 'Two by three metres', 4000);

select is((public.market_my_record_listings('active') -> 0 ->> 'title'), 'Wool rug', 'Active: the open listing');
select is((public.market_my_record() -> 'counts'), '{"active": 1, "done": 5, "others": 0, "notes": 0}'::jsonb, 'my record counts active and done listings');
select is(jsonb_array_length(public.market_my_record_listings('done', 0, 2)), 2, 'Done listings come 2 at a time when asked');
select is(jsonb_array_length(public.market_my_record_listings('done', 4, 2)), 1, 'and the last page has the rest');
select throws_ok($$ select public.market_my_record_listings('sold') $$, '22023', 'unknown state', 'only active or done');
select is((select x ->> 'done_with' from jsonb_array_elements(public.market_my_record_listings('done')) x where x ->> 'title' = 'Brass lamp'),
  'Ben', 'and a done listing names who it went to (my own record only)');

-- reviews: Ben 👍 with a note, Cy 👍 with a phone number (stays private), Dee 😕 with a note (operator only)
select pg_temp.as_user('b0000000-0000-4000-8000-0000000000b1');
select public.market_review(pg_temp.v('t_lamp'), true, 'Friendly and on time');
select pg_temp.as_user('c0000000-0000-4000-8000-0000000000c1');
select public.market_review(pg_temp.v('t_chair'), true, 'Lovely chair, call me 403-555-1234 for more');
select public.market_review(pg_temp.v('t_stool'), true, 'Easy pickup');
select pg_temp.as_user('d0000000-0000-4000-8000-0000000000d1');
select public.market_review(pg_temp.v('t_kettle'), false, 'Kettle leaked badly');
select pg_temp.as_user('a0000000-0000-4000-8000-0000000000a1');
select public.market_review(pg_temp.v('t_lamp'), true, 'Great buyer');
select public.market_review(pg_temp.v('t_chair'), true, '');
select public.market_review(pg_temp.v('t_stool'), true, '');
reset role;
select is((select note_public from market.reviews where trade_id = pg_temp.v('t_chair') and author_id <> pg_temp.ann()), false,
  'a 👍 note with a phone number stays private');
select is((select note_public from market.reviews where trade_id = pg_temp.v('t_lamp') and author_id <> pg_temp.ann()), true,
  'an ordinary 👍 note is public');
-- Desk done 91 days ago, stool 89 days ago (the 90-day boundary).
update market.listings set done_at = now() - interval '91 days', done_day = common.calgary_day(now() - interval '91 days') where id = pg_temp.v('desk');
update market.listings set done_at = now() - interval '89 days', done_day = common.calgary_day(now() - interval '89 days') where id = pg_temp.v('stool');

-- anon
set local role anon;
select set_config('request.jwt.claims', '{"role": "anon"}', true);
create temp table r_anon as select public.market_house_record(pg_temp.v('house')) as r;
reset role;
select is((select r ->> 'members_only' from r_anon)::boolean, true, 'a visitor is told history is for members');
select is((select jsonb_array_length(r -> 'listings') from r_anon), 1, 'a visitor sees the open listing (Browse visibility)');
select is((select r -> 'listings' -> 0 ->> 'title' from r_anon), 'Wool rug', 'the wool rug');
select is((select (r ->> 'listings_count')::int from r_anon), 1, 'with the count for See all');
select is((select r -> 'recent' from r_anon), '[]'::jsonb, 'no trade history for visitors');
select is((select r -> 'notes' from r_anon), '[]'::jsonb, 'no notes for visitors');
set local role anon;
select is(public.market_house_notes(pg_temp.v('house')), '[]'::jsonb, 'See all notes gives visitors nothing either');
select is(public.market_house_listings(pg_temp.v('house')) -> 0 ->> 'title', 'Wool rug', 'See all listings works for visitors (Browse visibility)');
reset role;
select isnt((select r -> 'trust' from r_anon), null, 'the trust summary is shown');

-- a signed-in neighbour (Eve, before any block)
set local role authenticated;
select pg_temp.as_user('e0000000-0000-4000-8000-0000000000e1');
create temp table r_eve as select public.market_house_record(pg_temp.v('house')) as r;
reset role;
select is((select r ->> 'mine' from r_eve)::boolean, false, 'not my house');
select is((select (r ->> 'recent_count')::int from r_eve), 4, 'completed in the last 90 days: the 89-day stool in, the 91-day desk out');
select is((select jsonb_array_length(r -> 'recent') from r_eve), 3, 'only the latest 3 are listed');
select is((select array_agg(distinct k order by k) from r_eve, jsonb_array_elements(r -> 'recent') x, jsonb_object_keys(x) k),
  array['kind', 'month', 'title'], 'history rows carry only title, kind and month');
select is((select jsonb_array_length(r -> 'notes') from r_eve), 2, 'two public 👍 notes (Ben''s and Cy''s easy pickup)');
select is((select (r ->> 'notes_count')::int from r_eve), 2, 'with their count');
set local role authenticated;
select pg_temp.as_user('e0000000-0000-4000-8000-0000000000e1');
select isnt(public.market_house_notes(pg_temp.v('house'), 1, 1) -> 0 ->> 'id', public.market_house_notes(pg_temp.v('house'), 0, 1) -> 0 ->> 'id',
  'See all notes pages through them');
reset role;
select is((select array_agg(distinct k order by k) from r_eve, jsonb_array_elements(r -> 'notes') x, jsonb_object_keys(x) k),
  array['can_report', 'community_name', 'id', 'month', 'note'], 'notes carry no author name');
select ok((select bool_and(x ->> 'note' <> 'Great buyer') from r_eve, jsonb_array_elements(r -> 'notes') x), 'only notes about Ann');
select is((select r -> 'trust' ->> 'neighbours' from r_eve)::int, 2, 'trust counts 👍 from different neighbours (Ben, Cy once each)');
select ok((select r::text from r_eve) !~ '403-555', 'the private-looking note is never returned');
select ok((select r::text from r_eve) !~ 'leaked', 'a 😕 note is never returned');
select ok((select (r -> 'recent')::text || (r -> 'notes')::text from r_eve) !~ '(price|\$)', 'no prices in the history or notes (open listings show theirs, as on Browse)');
select ok((select r::text from r_eve) !~ '"(Ben|Cy|Dee)"', 'no partner names on the house');
select ok((select r::text from r_eve) !~ '(no_show|problem|😕)', 'no 😕 or no-show counts');

-- blocked viewer
insert into social.blocks (owner_id, blocked_id) values (pg_temp.ann(), 'e0000000-0000-4000-8000-0000000000e1');
set local role authenticated;
select pg_temp.as_user('e0000000-0000-4000-8000-0000000000e1');
create temp table r_blocked as select public.market_house_record(pg_temp.v('house')) as r;
select pg_temp.as_user('a0000000-0000-4000-8000-0000000000a1');
select is((public.market_house_record(pg_temp.v('house')) ->> 'mine')::boolean, true, 'Ann on her own house: mine');
reset role;
select is((select r ->> 'hidden' from r_blocked)::boolean, true, 'someone Ann blocked sees nothing');
select is((select (r -> 'listings') || (r -> 'recent') || (r -> 'notes') from r_blocked), '[]'::jsonb, 'no listings, history or notes');
select is((select r -> 'trust' from r_blocked), 'null'::jsonb, 'no trust summary either');
set local role authenticated;
select pg_temp.as_user('e0000000-0000-4000-8000-0000000000e1');
select is(public.market_house_listings(pg_temp.v('house')) || public.market_house_notes(pg_temp.v('house')), '[]'::jsonb, 'See all gives a blocked viewer nothing');
reset role;

-- my own record and other trades
set local role authenticated;
select pg_temp.as_user('b0000000-0000-4000-8000-0000000000b1');
select is((public.market_my_record_others() -> 0 -> 'trade' ->> 'listing_title'), 'Brass lamp', 'Ben''s From others: bought the lamp from Ann');
select is((public.market_my_record() -> 'counts' ->> 'active')::int + (public.market_my_record() -> 'counts' ->> 'done')::int, 0, 'Ben listed nothing');
select pg_temp.as_user('a0000000-0000-4000-8000-0000000000a1');
select is(public.market_my_record_others(), '[]'::jsonb, 'Ann''s sales are under her listings only (each trade once)');
select is(jsonb_array_length(public.market_my_record() -> 'notes'), 2, 'Ann sees the 👍 notes she received');
select is(jsonb_array_length(public.market_my_record_notes(0, 1)), 1, 'and pages through them');
reset role;
set local role anon;
select throws_ok($$ select public.market_my_record() $$, '42501', 'permission denied for function market_my_record', 'visitors have no record');
reset role;

-- recent_done keeps a done trade in Chats for 7 days
select is((market.trade_json((select t from market.trades t where t.id = pg_temp.v('t_lamp')), pg_temp.ann()) ->> 'recent_done')::boolean, true, 'a fresh done trade is recent');
select is((market.trade_json((select t from market.trades t where t.id = pg_temp.v('t_stool')), pg_temp.ann()) ->> 'recent_done')::boolean, false, 'not after 7 days');

-- note reports
insert into ids select 'note', id from market.reviews where trade_id = pg_temp.v('t_lamp') and author_id = 'b0000000-0000-4000-8000-0000000000b1';
set local role authenticated;
select pg_temp.as_user('b0000000-0000-4000-8000-0000000000b1');
select throws_ok($$ select public.market_report_note(pg_temp.v('note'), 'spam') $$, '22023', 'you cannot report your own note', 'not my own note');
select pg_temp.as_user('c0000000-0000-4000-8000-0000000000c1');
select public.market_report_note(pg_temp.v('note'), 'spam');
select pg_temp.as_user('d0000000-0000-4000-8000-0000000000d1');
select public.market_report_note(pg_temp.v('note'), 'other');
select pg_temp.as_user('a0000000-0000-4000-8000-0000000000a1');
select is((select count(*)::int from jsonb_array_elements(public.market_house_record(pg_temp.v('house')) -> 'notes') x where x ->> 'id' = pg_temp.v('note')::text),
  1, 'two reports do not hide a note');
select public.market_report_note(pg_temp.v('note'), 'personal_info');
select is((select count(*)::int from jsonb_array_elements(public.market_house_record(pg_temp.v('house')) -> 'notes') x where x ->> 'id' = pg_temp.v('note')::text),
  0, 'three qualified reports hide it');
reset role;
select is((select q ->> 'kind' from jsonb_array_elements(market.note_queue()) q where q ->> 'id' = pg_temp.v('note')::text), 'note', 'it is in the operator queue');
select is(ops.author_of('note', pg_temp.v('note')), 'b0000000-0000-4000-8000-0000000000b1'::uuid, 'the operator can act on its author');
select market.restore_note(pg_temp.v('note'));
select is((select note_hidden_at from market.reviews where id = pg_temp.v('note')), null, 'restore shows it again');

select * from finish();
rollback;
