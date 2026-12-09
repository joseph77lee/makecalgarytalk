-- Module: talk — creating posts and reading feeds.
begin;
select plan(36);

delete from talk.posts;
delete from materials.entries;
delete from accounts.profiles;
update communities.communities set independent_since = null;

insert into auth.users (id, aud, role, email, created_at, updated_at) values
  ('a0000000-0000-4000-8000-0000000000a1', 'authenticated', 'authenticated', 'ann@test.local', now() - interval '30 days', now()),
  ('b0000000-0000-4000-8000-0000000000b1', 'authenticated', 'authenticated', 'ben@test.local', now() - interval '30 days', now()),
  ('d0000000-0000-4000-8000-0000000000d1', 'authenticated', 'authenticated', 'far@test.local', now() - interval '30 days', now()),
  ('90000000-0000-4000-8000-000000000091', 'authenticated', 'authenticated', 'noname@test.local', now(), now());
insert into accounts.profiles (user_id, display_name, community_code) values
  ('a0000000-0000-4000-8000-0000000000a1', 'Ann', 'MAH'),
  ('b0000000-0000-4000-8000-0000000000b1', 'Ben', 'AUB'),   -- neighbour of Mahogany
  ('d0000000-0000-4000-8000-0000000000d1', 'Fay', 'BNF'),   -- far away
  ('90000000-0000-4000-8000-000000000091', null, null);

set local role authenticated;

-- Writers need a name and a community
select set_config('request.jwt.claims', '{"sub": "90000000-0000-4000-8000-000000000091", "role": "authenticated"}', true);
select throws_ok($$ select public.talk_create_post(gen_random_uuid(), 'news', 'community', 'hello neighbours, long enough') $$,
  '22023', 'choose your name first', 'a post needs a display name');

select set_config('request.jwt.claims', '{"sub": "a0000000-0000-4000-8000-0000000000a1", "role": "authenticated"}', true);

-- Earning at the 20-character boundary
select is((public.talk_create_post(gen_random_uuid(), 'news', 'community', repeat('a', 19))) ->> 'earned', '0', '19 characters earn nothing');
select is((public.talk_create_post(gen_random_uuid(), 'news', 'community', '  ' || repeat('b', 20) || '  ')) ->> 'earned', '3', '20 characters (after trimming) earn 3');
select is((public.talk_create_post('10000000-0000-4000-8000-000000000001', 'question', 'community', repeat('c', 30))) ->> 'earned', '3', 'a question earns like news');

-- Idempotent action IDs
select is((public.talk_create_post('10000000-0000-4000-8000-000000000001', 'question', 'community', repeat('c', 30))) ->> 'earned', '0', 'replaying an action ID earns nothing');
reset role;
select is((select count(*)::int from talk.posts where action_id = '10000000-0000-4000-8000-000000000001'), 1, 'replaying an action ID creates no second post');
set local role authenticated;

select is((public.talk_create_post(gen_random_uuid(), 'news', 'community', repeat('d', 30))) ->> 'earned', '3', 'third earning post earns 3');
select is((public.talk_create_post(gen_random_uuid(), 'news', 'community', repeat('e', 30))) ->> 'earned', '0', 'fourth earning post of the day earns nothing (cap 3)');
select is((public.talk_create_post(gen_random_uuid(), 'event', 'community', repeat('f', 30))) ->> 'earned', '5', 'an event earns 5');
select is((public.talk_create_post(gen_random_uuid(), 'event', 'community', repeat('g', 30))) ->> 'earned', '0', 'a second event earns nothing (cap 1)');

-- Types, length, Square
select throws_ok($$ select public.talk_create_post(gen_random_uuid(), 'market', 'community', 'selling a sofa, good shape') $$,
  '22023', 'the market opens when the railway arrives', 'market posts wait for the marketplace');
select throws_ok($$ select public.talk_create_post(gen_random_uuid(), 'poem', 'community', 'roses are red, violets blue') $$,
  '22023', 'unknown post type', 'unknown types are refused');
select throws_ok($$ select public.talk_create_post(gen_random_uuid(), 'news', 'community', '   ') $$,
  '22023', null, 'a blank post is refused');
select throws_ok($$ select public.talk_create_post(gen_random_uuid(), 'news', 'community', repeat('x', 2001)) $$,
  '22023', null, '2001 characters are refused');
-- Ann has 3*3+5 = 14 Materials here (below house level 3 = 30)
select throws_ok($$ select public.talk_create_post(gen_random_uuid(), 'news', 'square', 'a city-wide question for all') $$,
  '42501', 'Calgary Square opens at house level 3', 'Square needs house level 3');
reset role;
insert into materials.entries (user_id, amount, reason, ref, community_code, calgary_day)
values ('a0000000-0000-4000-8000-0000000000a1', 16, 'trade', gen_random_uuid(), 'MAH', common.calgary_day(now()) - 1);
set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "a0000000-0000-4000-8000-0000000000a1", "role": "authenticated"}', true);
select is((public.talk_create_post(gen_random_uuid(), 'news', 'square', 'a city-wide question for all') -> 'post' ->> 'destination'), 'square',
  'Square opens at exactly 30 Materials');
select throws_ok($$ select public.talk_create_post(gen_random_uuid(), 'news', 'square', 'another city-wide question') $$,
  '54000', 'one Calgary Square post per day', 'one Square post per Calgary day');

-- Posts per day (20)
select lives_ok($$ select public.talk_create_post(gen_random_uuid(), 'news', 'community', 'filler post ' || g) from generate_series(1, 12) g $$,
  'posting up to 20 posts in a day works');
select throws_ok($$ select public.talk_create_post(gen_random_uuid(), 'news', 'community', 'one too many posts today') $$,
  '54000', 'that is enough posts for today', 'the 21st post of the day is refused');

-- Feeds
select set_config('request.jwt.claims', '{"sub": "b0000000-0000-4000-8000-0000000000b1", "role": "authenticated"}', true);
select set_config('t.ben_post', public.talk_create_post(gen_random_uuid(), 'news', 'community', 'Ben from Auburn Bay says hi') -> 'post' ->> 'id', true);
select set_config('request.jwt.claims', '{"sub": "d0000000-0000-4000-8000-0000000000d1", "role": "authenticated"}', true);
select set_config('t.fay_post', public.talk_create_post(gen_random_uuid(), 'news', 'community', 'Fay from Banff Trail here') -> 'post' ->> 'id', true);

select set_config('request.jwt.claims', '{"sub": "a0000000-0000-4000-8000-0000000000a1", "role": "authenticated"}', true);
select is(jsonb_array_length(public.talk_feed('fort_commons', null, 50)), 21, 'Fort Commons has every community post (none independent yet)');
select is(jsonb_array_length(public.talk_feed('square')), 1, 'Calgary Square has the Square post');
select is(jsonb_array_length(public.talk_feed('mine', null, 50)), 19, 'My community has only Mahogany posts');
select ok(
  (select bool_and(e ->> 'community_code' = 'AUB') and count(*) = 1 from jsonb_array_elements(public.talk_feed('neighbours', null, 50)) e),
  'Neighbouring communities has Auburn Bay but not far-away Banff Trail'
);
select is(public.talk_feed('fort_commons') -> 0 ->> 'id', current_setting('t.fay_post'), 'feeds are newest first');
select is(jsonb_array_length(public.talk_feed('fort_commons', null, 2)), 2, 'page size is respected');
select is(public.talk_feed('fort_commons', (public.talk_feed('fort_commons', null, 1) -> 0 ->> 'id')::uuid, 1) -> 0 ->> 'id',
  current_setting('t.ben_post'), 'the cursor continues after the last post of the previous page');

-- Public data: days only, never clock times
select is(
  (select array_agg(k order by k) from jsonb_object_keys(public.talk_feed('fort_commons') -> 0) k),
  array['author_name', 'body', 'comment_count', 'community_code', 'community_name', 'day', 'days_ago', 'destination',
        'helpful_count', 'hidden', 'i_helpful', 'id', 'mine', 'promoted', 'type'],
  'a post exposes its day but no timestamps'
);
select is(public.talk_feed('fort_commons') -> 0 ->> 'days_ago', '0', 'days_ago is 0 for today''s posts');

-- Independent communities leave Fort Commons
reset role;
update communities.communities set independent_since = current_date where code = 'BNF';
set local role authenticated;
select ok(
  not exists (select 1 from jsonb_array_elements(public.talk_feed('fort_commons', null, 50)) e where e ->> 'community_code' = 'BNF'),
  'posts of an independent community are not in Fort Commons'
);

-- Hidden and removed posts
reset role;
update talk.posts set hidden_at = now() where id = current_setting('t.ben_post')::uuid;
set local role authenticated;
select ok(
  not exists (select 1 from jsonb_array_elements(public.talk_feed('fort_commons', null, 50)) e where e ->> 'id' = current_setting('t.ben_post')),
  'a hidden post is not shown to others'
);
select set_config('request.jwt.claims', '{"sub": "b0000000-0000-4000-8000-0000000000b1", "role": "authenticated"}', true);
select is(
  (select e ->> 'hidden' from jsonb_array_elements(public.talk_feed('fort_commons', null, 50)) e where e ->> 'id' = current_setting('t.ben_post')),
  'true', 'the author still sees their hidden post, marked hidden'
);
reset role;
select talk.remove_post(current_setting('t.ben_post')::uuid);
set local role authenticated;
select ok(
  not exists (select 1 from jsonb_array_elements(public.talk_feed('fort_commons', null, 50)) e where e ->> 'id' = current_setting('t.ben_post')),
  'a removed post is not shown even to its author'
);
reset role;

-- Anonymous visitors can read the open feeds only
set local role anon;
select set_config('request.jwt.claims', '{"role": "anon"}', true);
select ok(jsonb_array_length(public.talk_feed('fort_commons')) > 0, 'anon can read Fort Commons');
select is_empty(
  $$ select e from jsonb_array_elements(public.talk_feed('fort_commons', null, 50)) e
     where jsonb_typeof(e -> 'mine') <> 'boolean' or jsonb_typeof(e -> 'i_helpful') <> 'boolean' $$,
  'anon gets booleans (false), never null, for mine and i_helpful'
);
select is(
  (select jsonb_typeof(c -> 'mine') from jsonb_array_elements(
     public.talk_post((public.talk_feed('fort_commons') -> 0 ->> 'id')::uuid) -> 'comments') c limit 1),
  null, 'post detail works for anon (no comments here)'
);
select throws_ok($$ select public.talk_feed('mine') $$, '42501', null, 'anon has no "My community" feed');
reset role;

select * from finish();
rollback;
