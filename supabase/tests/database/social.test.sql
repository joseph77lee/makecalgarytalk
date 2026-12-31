-- Module: social — guestbook rules and Materials, footprints, blocks, favourites, badges, items,
-- gifts, housewarming and wreath, the return summary.
begin;
select plan(49);

delete from social.guestbook; delete from social.visits; delete from social.blocks; delete from social.favourites;
delete from social.items; delete from social.badges; delete from social.seen;
delete from houses.houses; delete from talk.posts; delete from talk.activity; delete from materials.entries; delete from accounts.profiles;

insert into auth.users (id, aud, role, email, created_at, updated_at) values
  ('a0000000-0000-4000-8000-0000000000a1', 'authenticated', 'authenticated', 'ann@s.local', now() - interval '10 days', now()),
  ('b0000000-0000-4000-8000-0000000000b1', 'authenticated', 'authenticated', 'ben@s.local', now() - interval '10 days', now()),
  ('90000000-0000-4000-8000-000000000091', 'authenticated', 'authenticated', 'newt@s.local', now() - interval '1 hour', now());
insert into accounts.profiles (user_id, display_name, community_code) values
  ('a0000000-0000-4000-8000-0000000000a1', 'Ann', 'MAH'),
  ('b0000000-0000-4000-8000-0000000000b1', 'Ben', 'AUB'),
  ('90000000-0000-4000-8000-000000000091', 'Newt', 'MAH');
select set_config('t.ann_house', (houses.ensure('a0000000-0000-4000-8000-0000000000a1')).id::text, true);
select set_config('t.ben_house', (houses.ensure('b0000000-0000-4000-8000-0000000000b1')).id::text, true);

set local role authenticated;
-- Guestbook: not my own; 20+ characters earn 1 for writer and owner; once per writer and house a day
select set_config('request.jwt.claims', '{"sub": "a0000000-0000-4000-8000-0000000000a1", "role": "authenticated"}', true);
select throws_ok(format($$ select public.social_guestbook_write(gen_random_uuid(), %L, 'Hello to myself, long enough') $$, current_setting('t.ann_house')),
  '22023', 'your guestbook is for your visitors', 'I cannot sign my own guestbook');
select is((public.social_guestbook_write('30000000-0000-4000-8000-000000000001', current_setting('t.ben_house')::uuid, 'Welcome to the settlement, Ben!') ->> 'earned'), '1',
  'a 20+ character entry earns the writer 1');
select is((public.social_guestbook_write('30000000-0000-4000-8000-000000000001', current_setting('t.ben_house')::uuid, 'Welcome to the settlement, Ben!') ->> 'earned'), '0',
  'replaying the entry earns nothing');
select is((public.social_guestbook_write(gen_random_uuid(), current_setting('t.ben_house')::uuid, 'Second note to Ben today, long one') ->> 'earned'), '0',
  'a second entry to the same house the same day earns nothing');
select is((public.social_guestbook_write(gen_random_uuid(), current_setting('t.ben_house')::uuid, 'hi') -> 'entry' ->> 'body'), 'hi', 'short entries are allowed');
reset role;
select is(materials.total_of('b0000000-0000-4000-8000-0000000000b1'), 1, 'the owner earned 1 (once)');
select is(houses.level_of('a0000000-0000-4000-8000-0000000000a1'), 2, 'a guestbook entry is Talk: Ann''s tent becomes a cabin');

-- A young account's entry earns the owner nothing
set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "90000000-0000-4000-8000-000000000091", "role": "authenticated"}', true);
select public.social_guestbook_write(gen_random_uuid(), current_setting('t.ben_house')::uuid, 'Hi Ben, from a new neighbour!');
reset role;
select is(materials.total_of('b0000000-0000-4000-8000-0000000000b1'), 1, 'an entry from an account under 24 h earns the owner nothing');

-- Footprints: daily count, never my own house, no names
set local role authenticated;
select public.social_visit(current_setting('t.ben_house')::uuid);
select public.social_visit(current_setting('t.ben_house')::uuid);
select set_config('request.jwt.claims', '{"sub": "a0000000-0000-4000-8000-0000000000a1", "role": "authenticated"}', true);
select public.social_visit(current_setting('t.ben_house')::uuid);
select public.social_visit(current_setting('t.ann_house')::uuid);
select is(public.social_house(current_setting('t.ben_house')::uuid) ->> 'visitors_today', '2', 'two visitors today (each counted once)');
select is(public.social_house(current_setting('t.ann_house')::uuid) ->> 'visitors_today', '0', 'visiting my own house leaves no footprint');
select ok(not (public.social_house(current_setting('t.ben_house')::uuid) ? 'visitors'), 'no list of visitors is exposed');

-- Gifts need a relationship (both signed each other's guestbook)
select is(public.social_house(current_setting('t.ben_house')::uuid) ->> 'can_gift', 'false', 'no gift before Ben signs my guestbook');
select set_config('request.jwt.claims', '{"sub": "b0000000-0000-4000-8000-0000000000b1", "role": "authenticated"}', true);
select public.social_guestbook_write(gen_random_uuid(), current_setting('t.ann_house')::uuid, 'Thanks Ann, see you at the rink!');
select set_config('request.jwt.claims', '{"sub": "a0000000-0000-4000-8000-0000000000a1", "role": "authenticated"}', true);
select is(public.social_house(current_setting('t.ben_house')::uuid) ->> 'can_gift', 'true', 'gifts open once both have signed');

-- Badges and items: a first post earns a flower bed
select public.talk_create_post(gen_random_uuid(), 'general', 'My first post in the settlement!');
select is((select count(*)::int from jsonb_array_elements(public.social_mine() -> 'badges') b where b ->> 'badge' = 'first_post'), 1, 'a first post earns a badge');
select set_config('t.item', (select i ->> 'id' from jsonb_array_elements(public.social_mine() -> 'items') i where i ->> 'item' = 'flower_bed'), true);
select ok(current_setting('t.item') <> '', 'the badge brings a decoration item');
select is((select count(*)::int from jsonb_array_elements(public.social_mine() -> 'items')), 1, 'awarding again gives no second item');

-- Yard slots follow the level (Lv2: none)
select throws_ok(format($$ select public.social_place_item(%L, 0) $$, current_setting('t.item')), '42501', 'that yard slot is not open yet', 'no yard slot below Lv4');
reset role;
insert into materials.entries (user_id, amount, reason, ref, community_code, calgary_day)
values ('a0000000-0000-4000-8000-0000000000a1', 200, 'trade', gen_random_uuid(), 'MAH', common.calgary_day(now()) - 1);
set local role authenticated;
select lives_ok(format($$ select public.social_place_item(%L, 0) $$, current_setting('t.item')), 'Lv4 opens one yard slot');
select throws_ok(format($$ select public.social_place_item(%L, 1) $$, current_setting('t.item')), '42501', 'that yard slot is not open yet', 'the second slot needs Lv6');
select is(public.social_house(current_setting('t.ann_house')::uuid) -> 'yard' -> 0 ->> 'item', 'flower_bed', 'the yard shows the item');
select is(public.social_yards() -> 0 -> 'items' -> 0 ->> 'item', 'flower_bed', 'the map sees the yard');

-- Gift the item to Ben
select lives_ok(format($$ select public.social_gift(%L, %L) $$, current_setting('t.item'), current_setting('t.ben_house')), 'a gift to a related neighbour works');
select is((select count(*)::int from jsonb_array_elements(public.social_mine() -> 'items')), 0, 'the gift left my shed and yard');
select set_config('request.jwt.claims', '{"sub": "b0000000-0000-4000-8000-0000000000b1", "role": "authenticated"}', true);
select is((select i ->> 'from' from jsonb_array_elements(public.social_mine() -> 'items') i where i ->> 'item' = 'flower_bed'), 'Ann', 'Ben received it, from Ann');
select set_config('request.jwt.claims', '{"sub": "90000000-0000-4000-8000-000000000091", "role": "authenticated"}', true);
select throws_ok(format($$ select public.social_gift(gen_random_uuid(), %L) $$, current_setting('t.ann_house')),
  '42501', null, 'no gifts without a relationship');

-- Blocks: the owner blocks an author; the author can no longer write there
select set_config('t.newt_entry', (select g ->> 'id' from jsonb_array_elements(public.social_house(current_setting('t.ben_house')::uuid) -> 'guestbook') g where g ->> 'author_name' = 'Newt'), true);
select set_config('request.jwt.claims', '{"sub": "b0000000-0000-4000-8000-0000000000b1", "role": "authenticated"}', true);
select lives_ok(format($$ select public.social_block_author(%L) $$, current_setting('t.newt_entry')), 'the owner blocks an author');
select ok(not exists (select 1 from jsonb_array_elements(public.social_house(current_setting('t.ben_house')::uuid) -> 'guestbook') g where g ->> 'author_name' = 'Newt'),
  'the blocked author''s entries are gone');
select set_config('request.jwt.claims', '{"sub": "90000000-0000-4000-8000-000000000091", "role": "authenticated"}', true);
select throws_ok(format($$ select public.social_guestbook_write(gen_random_uuid(), %L, 'trying again, long enough text') $$, current_setting('t.ben_house')),
  '42501', 'you cannot write in this guestbook', 'a blocked author cannot write');
select set_config('request.jwt.claims', '{"sub": "b0000000-0000-4000-8000-0000000000b1", "role": "authenticated"}', true);
select is(jsonb_array_length(public.social_blocked_list()), 1, 'Ben sees 1 blocked neighbour');
select is(public.social_blocked_list() -> 0 ->> 'name', 'Newt', 'blocked list shows display name');
select ok(not (public.social_blocked_list() -> 0 ->> 'key' ~ '^[0-9a-f-]{36}$'), 'blocked list uses public_key, not user_id');
select set_config('t.newt_key', public.social_blocked_list() -> 0 ->> 'key', true);
select is(public.social_unblock(current_setting('t.newt_key')), true, 'Ben unblocks Newt');
select is(jsonb_array_length(public.social_blocked_list()), 0, 'blocked list is empty after unblock');
select set_config('request.jwt.claims', '{"sub": "90000000-0000-4000-8000-000000000091", "role": "authenticated"}', true);
select lives_ok(format($$ select public.social_guestbook_write(gen_random_uuid(), %L, 'glad we sorted it out!') $$, current_setting('t.ben_house')),
  'unblocked neighbour can write again');

-- Favourites: by public key; posts of favourites
select set_config('request.jwt.claims', '{"sub": "b0000000-0000-4000-8000-0000000000b1", "role": "authenticated"}', true);
select is(public.social_set_favourite(current_setting('t.ann_house')::uuid, true), true, 'Ben favourites Ann');
select is(jsonb_array_length(public.social_my_favourites()), 1, 'one favourite');
select is(public.talk_by_authors(array(select jsonb_array_elements_text(public.social_my_favourites())), 3) -> 0 ->> 'author_name', 'Ann',
  'favourites'' posts can be listed by key');
select ok(not (public.social_my_favourites() ->> 0 ~ '^[0-9a-f-]{36}$'), 'favourites are keys, not user ids');

-- Housewarming and wreath: Ann levelled up today (Lv4) and Ben signed her guestbook today
select set_config('request.jwt.claims', '{"sub": "a0000000-0000-4000-8000-0000000000a1", "role": "authenticated"}', true);
select is(public.houses_mine() ->> 'housewarming', 'true', 'a level-up today shows the housewarming banner');
select is(public.social_house(current_setting('t.ann_house')::uuid) ->> 'wreath', 'true', 'an entry on the housewarming day hangs a wreath');

-- Return summary: nothing on the first visit, a summary after a day away
select is(public.social_return_summary() ->> 'show', 'false', 'no summary on a first visit');
reset role;
update social.seen set last_day = common.calgary_day(now()) - 2 where user_id = 'a0000000-0000-4000-8000-0000000000a1';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "a0000000-0000-4000-8000-0000000000a1", "role": "authenticated"}', true);
select ok((select (r ->> 'show')::boolean and (r ->> 'days_away')::int = 2 and (r ->> 'guestbook')::int = 1 and (r ->> 'visitors')::int = 0
           from (select public.social_return_summary() as r) x), 'after two days away: a summary with the new guestbook entry (no visitors)');
select is(public.social_return_summary() ->> 'show', 'false', 'the summary shows once');
reset role;

-- Comments on my posts since the moment of my last visit (requirement v2.46). Ann was last here two days ago at noon.
delete from talk.comments; delete from social.blocks; delete from social.guestbook; delete from materials.entries;
-- Helpful and guestbook notes: one before she left, one later the same day, one the next day.
insert into materials.entries (user_id, amount, reason, ref, calgary_day, created_at)
select 'a0000000-0000-4000-8000-0000000000a1', 1, 'helpful_received', gen_random_uuid(), common.calgary_day(t), t
from (select common.calgary_day_start(common.calgary_day(now()) - 2) + make_interval(hours => h) as t from unnest(array[11, 13, 30]) h) x;
insert into social.guestbook (house_id, author_id, action_id, body, calgary_day, created_at)
select current_setting('t.ann_house')::uuid, 'b0000000-0000-4000-8000-0000000000b1', gen_random_uuid(), 'Hello', common.calgary_day(t), t
from (select common.calgary_day_start(common.calgary_day(now()) - 2) + make_interval(hours => h) as t from unnest(array[11, 13, 30]) h) x;
insert into talk.posts (id, author_id, action_id, category, community_code, body, calgary_day, removed_at) values
  ('c0000000-0000-4000-8000-0000000000c1', 'a0000000-0000-4000-8000-0000000000a1', gen_random_uuid(), 'question', 'MAH', 'Is the rink open?', common.calgary_day(now()) - 2, null),
  ('c0000000-0000-4000-8000-0000000000c2', 'a0000000-0000-4000-8000-0000000000a1', gen_random_uuid(), 'general', 'MAH', 'Removed', common.calgary_day(now()) - 2, now()),
  ('c0000000-0000-4000-8000-0000000000c3', 'b0000000-0000-4000-8000-0000000000b1', gen_random_uuid(), 'general', 'AUB', 'Not hers', common.calgary_day(now()) - 2, null);
create function pg_temp.visited() returns void language sql as $$
  update social.seen set last_day = common.calgary_day(now()) - 2, last_at = common.calgary_day_start(common.calgary_day(now()) - 2) + interval '12 hours'
  where user_id = 'a0000000-0000-4000-8000-0000000000a1' $$;
create function pg_temp.said(post text, who uuid, hours integer, gone boolean default false) returns void language sql as $$
  insert into talk.comments (post_id, author_id, action_id, body, calgary_day, created_at, removed_at)
  select post::uuid, who, gen_random_uuid(), 'Yes', common.calgary_day(t), t, case when gone then now() end
  from (select common.calgary_day_start(common.calgary_day(now()) - 2) + make_interval(hours => hours) as t) x $$;
select pg_temp.said('c0000000-0000-4000-8000-0000000000c1', 'b0000000-0000-4000-8000-0000000000b1', 11);       -- before she left
select pg_temp.said('c0000000-0000-4000-8000-0000000000c1', 'b0000000-0000-4000-8000-0000000000b1', 13);       -- the same day, after
select pg_temp.said('c0000000-0000-4000-8000-0000000000c1', 'b0000000-0000-4000-8000-0000000000b1', 30);       -- the next day
select pg_temp.said('c0000000-0000-4000-8000-0000000000c1', '90000000-0000-4000-8000-000000000091', 30);       -- another neighbour
select pg_temp.said('c0000000-0000-4000-8000-0000000000c1', 'b0000000-0000-4000-8000-0000000000b1', 31, true); -- removed
select pg_temp.said('c0000000-0000-4000-8000-0000000000c1', 'a0000000-0000-4000-8000-0000000000a1', 30);       -- her own
select pg_temp.said('c0000000-0000-4000-8000-0000000000c2', 'b0000000-0000-4000-8000-0000000000b1', 30);       -- on a removed post
select pg_temp.said('c0000000-0000-4000-8000-0000000000c3', '90000000-0000-4000-8000-000000000091', 30);       -- on Ben's post
select pg_temp.visited();
set local role authenticated;
select set_config('t.summary', public.social_return_summary()::text, true);
select is((current_setting('t.summary')::jsonb ->> 'comments')::int, 3, 'comments since she left count, also the same day; not removed ones, her own or on other posts');
select is((current_setting('t.summary')::jsonb ->> 'helpful_received')::int, 2, 'Helpful since she left, also the same day');
select is((current_setting('t.summary')::jsonb ->> 'guestbook')::int, 2, 'and guestbook notes');
reset role;
select pg_temp.visited();
insert into social.blocks (owner_id, blocked_id) values ('a0000000-0000-4000-8000-0000000000a1', 'b0000000-0000-4000-8000-0000000000b1');
set local role authenticated;
select is((public.social_return_summary() ->> 'comments')::int, 1, 'nor those of a neighbour she blocked');
reset role;
delete from social.blocks;
update social.seen set last_day = common.calgary_day(now()) - 2, last_at = null where user_id = 'a0000000-0000-4000-8000-0000000000a1';
set local role authenticated;
select is((public.social_return_summary() ->> 'comments')::int, 2, 'a visit from before this change counts from the next day');
reset role;
select is((select last_at from social.seen where user_id = 'a0000000-0000-4000-8000-0000000000a1'), now(), 'the moment of this visit is kept for the next one');

select * from finish();
rollback;
