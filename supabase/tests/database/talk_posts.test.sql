-- Module: talk — writing posts into the one stream and reading boards (requirement.md v2.1 §7).
begin;
select plan(45);

delete from talk.posts;
delete from talk.notices;
delete from materials.entries;
delete from accounts.profiles;
update communities.communities set independent_since = null;

insert into auth.users (id, aud, role, email, created_at, updated_at) values
  ('a0000000-0000-4000-8000-0000000000a1', 'authenticated', 'authenticated', 'ann@test.local', now() - interval '30 days', now()),
  ('b0000000-0000-4000-8000-0000000000b1', 'authenticated', 'authenticated', 'ben@test.local', now() - interval '30 days', now()),
  ('90000000-0000-4000-8000-000000000091', 'authenticated', 'authenticated', 'noname@test.local', now(), now());
insert into accounts.profiles (user_id, display_name, community_code) values
  ('a0000000-0000-4000-8000-0000000000a1', 'Ann', 'MAH'),
  ('b0000000-0000-4000-8000-0000000000b1', 'Ben', 'AUB'),
  ('90000000-0000-4000-8000-000000000091', null, null);

set local role authenticated;

-- Writers need a name and a community
select set_config('request.jwt.claims', '{"sub": "90000000-0000-4000-8000-000000000091", "role": "authenticated"}', true);
select throws_ok($$ select public.talk_create_post(gen_random_uuid(), 'general', 'hello neighbours, long enough') $$,
  '22023', 'choose your name first', 'a post needs a display name');

select set_config('request.jwt.claims', '{"sub": "a0000000-0000-4000-8000-0000000000a1", "role": "authenticated"}', true);

-- Earning at the 20-character boundary
select is((public.talk_create_post(gen_random_uuid(), 'general', repeat('a', 19))) ->> 'earned', '0', '19 characters earn nothing');
select is((public.talk_create_post(gen_random_uuid(), 'general', '  ' || repeat('b', 20) || '  ')) ->> 'earned', '3', '20 characters (after trimming) earn 3');
select is((public.talk_create_post('10000000-0000-4000-8000-000000000001', 'question', repeat('c', 30))) ->> 'earned', '3', 'a question earns like a general post');

-- Idempotent action IDs
select is((public.talk_create_post('10000000-0000-4000-8000-000000000001', 'question', repeat('c', 30))) ->> 'earned', '0', 'replaying an action ID earns nothing');
reset role;
select is((select count(*)::int from talk.posts where action_id = '10000000-0000-4000-8000-000000000001'), 1, 'replaying an action ID creates no second post');
set local role authenticated;

select is((public.talk_create_post(gen_random_uuid(), 'general', repeat('d', 30))) ->> 'earned', '3', 'third earning post earns 3');
select is((public.talk_create_post(gen_random_uuid(), 'general', repeat('e', 30))) ->> 'earned', '0', 'fourth earning post of the day earns nothing (cap 3)');
select is((public.talk_create_post(gen_random_uuid(), 'event', repeat('f', 30))) ->> 'earned', '5', 'an event earns 5');
select is((public.talk_create_post(gen_random_uuid(), 'event', repeat('g', 30))) ->> 'earned', '0', 'a second event earns nothing (cap 1)');

-- Categories and length
select throws_ok($$ select public.talk_create_post(gen_random_uuid(), 'market', 'selling a sofa, good shape') $$,
  '22023', 'the market opens when the railway arrives', 'market posts wait for the marketplace');
select throws_ok($$ select public.talk_create_post(gen_random_uuid(), 'news', 'roses are red, violets blue') $$,
  '22023', 'unknown category', 'unknown categories are refused');
select throws_ok($$ select public.talk_create_post(gen_random_uuid(), null, 'no category at all here') $$,
  '22023', 'unknown category', 'a missing category is refused');
select throws_ok($$ select public.talk_create_post(gen_random_uuid(), 'general', '   ') $$,
  '22023', null, 'a blank post is refused');
select throws_ok($$ select public.talk_create_post(gen_random_uuid(), 'general', repeat('x', 2001)) $$,
  '22023', null, '2001 characters are refused');
select lives_ok($$ select public.talk_create_post(gen_random_uuid(), 'general', repeat('x', 2000)) $$,
  '2000 characters are accepted');
-- No house-level limit for city-wide posts (Ann has only 14 Materials)
select is((public.talk_create_post(gen_random_uuid(), 'general', 'A question for all of Calgary') -> 'post' ->> 'category'), 'general',
  'anyone can post to the whole city (no house-level limit)');

-- Posts per day (20)
select lives_ok($$ select public.talk_create_post(gen_random_uuid(), 'general', 'filler post ' || g) from generate_series(1, 11) g $$,
  'posting up to 20 posts in a day works');
select throws_ok($$ select public.talk_create_post(gen_random_uuid(), 'general', 'one too many posts today') $$,
  '54000', 'that is enough posts for today', 'the 21st post of the day is refused');

-- Boards
select set_config('request.jwt.claims', '{"sub": "b0000000-0000-4000-8000-0000000000b1", "role": "authenticated"}', true);
select set_config('t.ben_safety', public.talk_create_post(gen_random_uuid(), 'safety', 'Black ice on 52 St SE bridge — 100% slippery tonight!') -> 'post' ->> 'id', true);
select is((public.talk_board(null, 'safety', null, 50) -> 0 ->> 'id'), current_setting('t.ben_safety'), 'safety posts can be created and filtered');
select is(jsonb_array_length(public.talk_board(null, null, null, 50, 'BRIDGE')), 1, 'board search matches body text case-insensitively');
select is(jsonb_array_length(public.talk_board(null, null, null, 50, '100%')), 1, 'board search treats % literally');
select is(jsonb_array_length(public.talk_board(null, 'question', null, 50, 'bridge')), 0, 'board search combines with category filter');
select is(jsonb_array_length(public.talk_board('MAH', null, null, 50, 'bridge')), 0, 'board search combines with community filter');
select is(jsonb_array_length(public.talk_board('AUB', 'safety', null, 50, 'black ice')), 1, 'board search combines community, category, and text');
select set_config('t.ben_post', public.talk_create_post(gen_random_uuid(), 'question', 'Ben from Auburn Bay asks: best pizza?') -> 'post' ->> 'id', true);

select is(jsonb_array_length(public.talk_board(null, null, null, 50)), 22, 'Fort Calgary shows every post of the stream');
select is(jsonb_array_length(public.talk_board('MAH', null, null, 50)), 20, 'a community window shows only that community''s posts');
select is(public.talk_board('AUB') -> 0 ->> 'id', current_setting('t.ben_post'), 'Auburn Bay''s window shows Ben''s post');
select is(jsonb_array_length(public.talk_board(null, 'question', null, 50)), 2, 'the category chip filters (two questions)');
select is(jsonb_array_length(public.talk_board('MAH', 'event', null, 50)), 2, 'community and category combine');
select throws_ok($$ select public.talk_board(null, 'news') $$, '22023', 'unknown category', 'an unknown category filter is refused');
select throws_ok($$ select public.talk_board('XXX') $$, '22023', 'unknown community', 'an unknown community is refused');
select is(public.talk_board() -> 0 ->> 'id', current_setting('t.ben_post'), 'boards are newest first');
select is(jsonb_array_length(public.talk_board(null, null, null, 2)), 2, 'page size is respected');
select is((public.talk_board(null, null, current_setting('t.ben_post')::uuid, 1) -> 0 ->> 'id'), current_setting('t.ben_safety'),
  'the cursor continues after the last post of the previous page');

-- Public data: days only, never clock times
select is(
  (select array_agg(k order by k) from jsonb_object_keys(public.talk_board() -> 0) k),
  array['author_key', 'author_name', 'body', 'category', 'comment_count', 'community_code', 'community_name', 'crier', 'day', 'days_ago', 'edited',
        'helpful_count', 'hidden', 'i_folded', 'i_helpful', 'i_reported', 'id', 'mine', 'photos', 'photos_hidden', 'place_name', 'popular', 'question', 'source_url'],
  'a post exposes its day but no timestamps'
);
select is(public.talk_board() -> 0 ->> 'days_ago', '0', 'days_ago is 0 for today''s posts');

-- Group posts (an [Update]) stay out of the main stream
reset role;
update talk.posts set group_id = gen_random_uuid() where id = current_setting('t.ben_post')::uuid;
set local role authenticated;
select ok(
  not exists (select 1 from jsonb_array_elements(public.talk_board(null, null, null, 50)) e where e ->> 'id' = current_setting('t.ben_post')),
  'a post written in a group building is not in the main stream'
);
reset role;
update talk.posts set group_id = null where id = current_setting('t.ben_post')::uuid;

-- Hidden and removed posts
update talk.posts set hidden_at = now() where id = current_setting('t.ben_post')::uuid;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "a0000000-0000-4000-8000-0000000000a1", "role": "authenticated"}', true);
select ok(
  not exists (select 1 from jsonb_array_elements(public.talk_board(null, null, null, 50)) e where e ->> 'id' = current_setting('t.ben_post')),
  'a hidden post is not shown to others'
);
select set_config('request.jwt.claims', '{"sub": "b0000000-0000-4000-8000-0000000000b1", "role": "authenticated"}', true);
select is(
  (select e ->> 'hidden' from jsonb_array_elements(public.talk_board(null, null, null, 50)) e where e ->> 'id' = current_setting('t.ben_post')),
  'true', 'the author still sees their hidden post, marked hidden'
);
reset role;
select talk.remove_post(current_setting('t.ben_post')::uuid);
set local role authenticated;
select ok(
  not exists (select 1 from jsonb_array_elements(public.talk_board(null, null, null, 50)) e where e ->> 'id' = current_setting('t.ben_post')),
  'a removed post is not shown even to its author'
);
reset role;

-- Notices: operator only
select talk.post_notice('Welcome to MakeCalgaryTalk! Be kind.');
set local role anon;
select set_config('request.jwt.claims', '{"role": "anon"}', true);
select is(public.talk_notices() -> 0 ->> 'body', 'Welcome to MakeCalgaryTalk! Be kind.', 'anyone can read notices');
select throws_ok($$ select talk.post_notice('I am not the operator') $$, '42501', null, 'visitors cannot post notices');

-- Anonymous visitors can read boards, with booleans (never null)
select ok(jsonb_array_length(public.talk_board()) > 0, 'anon can read the Fort Calgary board');
select is_empty(
  $$ select e from jsonb_array_elements(public.talk_board(null, null, null, 50)) e
     where jsonb_typeof(e -> 'mine') <> 'boolean' or jsonb_typeof(e -> 'i_helpful') <> 'boolean' $$,
  'anon gets booleans (false), never null, for mine and i_helpful'
);
reset role;

select * from finish();
rollback;
