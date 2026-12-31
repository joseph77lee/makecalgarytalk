-- Module: talk — editing one's own post or answer (requirement v2.36 §7.2, §12.1).
begin;
select plan(43);

delete from ops.log; delete from ops.operators; delete from accounts.sanctions;
delete from talk.reports; delete from talk.comments; delete from talk.posts;
delete from materials.entries; delete from photos.files; delete from photos.trash; delete from verification.verified;
delete from accounts.profiles where user_id <> talk.crier_id();
insert into auth.users (id, aud, role, email, created_at, updated_at)
select ('a0000000-0000-4000-8000-00000000080' || i)::uuid, 'authenticated', 'authenticated', 'e' || i || '@ed.local', now() - interval '60 days', now() from generate_series(1, 5) i;
insert into accounts.profiles (user_id, display_name, community_code, created_at)
select ('a0000000-0000-4000-8000-00000000080' || i)::uuid, 'Edi' || i, 'MAH', now() - interval '60 days' from generate_series(1, 5) i;
-- 1 = writer, 2, 3, 4 = established reporters, 5 = operator
insert into ops.operators values ('a0000000-0000-4000-8000-000000000805');
insert into materials.entries (user_id, amount, reason, ref, community_code, calgary_day)
select ('a0000000-0000-4000-8000-00000000080' || i)::uuid, 40, 'post', gen_random_uuid(), 'MAH', common.calgary_day(now()) - 2 from generate_series(2, 4) i;

create function pg_temp.me(n int) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', 'a0000000-0000-4000-8000-00000000080' || n, 'role', 'authenticated')::text, true) $$;
create function pg_temp.pics(n int) returns uuid[] language plpgsql as $$
declare ids uuid[] := '{}'; p uuid;
begin
  for i in 1..n loop p := public.talk_photo_begin(); perform public.photos_ready(p); ids := ids || p; end loop;
  return ids;
end $$;
create temp table v (k text primary key, id uuid, ids uuid[]);
create function pg_temp.id(name text) returns uuid language sql as $$ select id from v where k = name $$;
create function pg_temp.seen(name text) returns jsonb language sql as $$ select public.talk_post(pg_temp.id(name)) -> 'post' $$;
create function pg_temp.earned(name text) returns int language sql as $$ select coalesce(sum(amount), 0)::int from materials.entries where ref = pg_temp.id(name) $$;

select pg_temp.me(1);
insert into v select 'a', null, pg_temp.pics(3);
update v set id = (public.talk_create_post(gen_random_uuid(), 'general', 'Skating at the lake on Saturday', ids) -> 'post' ->> 'id')::uuid where k = 'a';
select is(pg_temp.seen('a') ->> 'edited', 'false', 'a new post is not edited');

-- Who and what
select ok(not has_function_privilege('anon', 'public.talk_edit_post(uuid, text, text, uuid[])', 'execute'), 'visitors cannot edit');
select pg_temp.me(2);
select throws_ok($$ select public.talk_edit_post(pg_temp.id('a'), 'general', 'Hijacked') $$, 'P0002', null, 'not someone else''s post');
select pg_temp.me(1);
select throws_ok($$ select public.talk_edit_post(pg_temp.id('a'), 'general', '   ') $$, '22023', null, 'never empty');
select throws_ok($$ select public.talk_edit_post(pg_temp.id('a'), 'general', repeat('x', 2001)) $$, '22023', null, 'at most 2000 characters');
select throws_ok($$ select public.talk_edit_post(pg_temp.id('a'), 'market', 'Skating at the lake on Sunday') $$, '22023', null, 'not into the market');
select throws_ok($$ select public.talk_edit_post(pg_temp.id('a'), null, 'Skating at the lake on Sunday') $$, '22023', null, 'a category is needed');

-- Nothing changed
select is(public.talk_edit_post(pg_temp.id('a'), 'general', ' Skating at the lake on Saturday ', (select ids from v where k = 'a')) -> 'post' ->> 'edited', 'false', 'saving without a change does not mark it');

-- Text and category; photos left alone
select is(public.talk_edit_post(pg_temp.id('a'), 'event', 'Skating at the lake on Sunday!') -> 'post' ->> 'category', 'event', 'text and category change');
select is(pg_temp.seen('a') ->> 'edited', 'true', 'marked edited');
select ok(not (pg_temp.seen('a') ? 'edited_at'), 'without a time');
select is(jsonb_array_length(pg_temp.seen('a') -> 'photos'), 3, 'no photo list: the photos stay');
select is(pg_temp.earned('a'), (select amount from materials.rule('post')), 'editing earns nothing, also as an event');

-- Photos: drop one, reorder, add one
insert into v select 'new', null, pg_temp.pics(1);
select public.talk_edit_post(pg_temp.id('a'), 'event', 'Skating at the lake on Sunday!', (select array[a.ids[3], n.ids[1], a.ids[1]] from v a, v n where a.k = 'a' and n.k = 'new'));
select is(pg_temp.seen('a') -> 'photos', (select to_jsonb(array[a.ids[3], n.ids[1], a.ids[1]]) from v a, v n where a.k = 'a' and n.k = 'new'), 'kept, added and in the new order');
select ok((select ids[2] from v where k = 'a') = any (public.photos_trash(100)), 'the dropped photo is queued for deletion');
select throws_ok($$ select public.talk_edit_post(pg_temp.id('a'), 'event', 'Five', (select ids from v where k = 'new') || pg_temp.pics(4)) $$, '22023', 'a post has at most 4 photos', 'at most 4');
select throws_ok($$ select public.talk_edit_post(pg_temp.id('a'), 'event', 'Dropped one', (select ids[2:2] from v where k = 'a')) $$, '22023', null, 'a deleted photo cannot come back');
select throws_ok($$ select public.talk_edit_post(pg_temp.id('a'), 'event', 'Twice', (select array[ids[1], ids[1]] from v where k = 'new')) $$, '22023', null, 'the same photo twice is refused');
select pg_temp.me(2);
insert into v select 'theirs', null, pg_temp.pics(1);
select pg_temp.me(1);
select throws_ok($$ select public.talk_edit_post(pg_temp.id('a'), 'event', 'Not mine', (select ids from v where k = 'theirs')) $$, '22023', null, 'someone else''s photo is refused');
select is(jsonb_array_length(pg_temp.seen('a') -> 'photos'), 3, 'a refused edit changes nothing');

-- Materials at the 20-character boundary
insert into v select 'm', (public.talk_create_post(gen_random_uuid(), 'general', 'This post earns a little') -> 'post' ->> 'id')::uuid, '{}';
select ok(pg_temp.earned('m') > 0, 'it earned');
select is((public.talk_edit_post(pg_temp.id('m'), 'general', repeat('x', 20)) ->> 'earned')::int, 0, 'exactly 20 characters keep it');
select is((public.talk_edit_post(pg_temp.id('m'), 'general', repeat('x', 19)) ->> 'earned')::int, -(select amount from materials.rule('post')), '19 give it back');
select is((public.talk_edit_post(pg_temp.id('m'), 'general', repeat('x', 40)) ->> 'earned')::int, 0, 'longer again earns nothing');
select is(pg_temp.earned('m'), 0, 'and the ledger agrees');

-- Reports: the text as reported; reporting again after an edit
select pg_temp.me(2);
select public.talk_report(pg_temp.id('a'), 'spam');
select public.talk_report(pg_temp.id('a'), 'hate');
select is((select reason from talk.reports where post_id = pg_temp.id('a')), 'spam', 'one report per version');
select pg_temp.me(5);
select is((select q -> 'reported_text' from jsonb_array_elements(public.ops_queue() -> 'posts') q), 'null'::jsonb, 'unchanged: nothing to compare');
select pg_temp.me(1);
select public.talk_edit_post(pg_temp.id('a'), 'event', 'Nothing to see here, neighbours');
select is((select count(*)::int from talk.reports where post_id = pg_temp.id('a') and qualified), 1, 'an edit keeps the report');
select pg_temp.me(5);
select is((select q ->> 'reported_text' from jsonb_array_elements(public.ops_queue() -> 'posts') q), 'Skating at the lake on Sunday!', 'the operator sees what was reported');
select pg_temp.me(2);
select public.talk_report(pg_temp.id('a'), 'graphic');
select is((select count(*)::int from talk.reports where post_id = pg_temp.id('a')), 1, 'reported again after the edit, still one report per neighbour');
select is(pg_temp.seen('a') ->> 'photos_hidden', 'true', 'and the urgent reason counts');

-- Waiting for the operator: no edits
select pg_temp.me(1);
select throws_ok($$ select public.talk_edit_post(pg_temp.id('a'), 'event', 'Quick change') $$, '22023', null, 'hidden photos: no edit');
select pg_temp.me(5);
select public.ops_moderate('post', pg_temp.id('a'), 'restore');
select pg_temp.me(3);
select public.talk_report(pg_temp.id('a'), 'graphic');
select is(pg_temp.seen('a') ->> 'photos_hidden', 'false', 'restored photos stay after one report');
select pg_temp.me(1);
select public.talk_edit_post(pg_temp.id('a'), 'event', 'Only the words change this time');
select ok((select photos_checked_at is not null from talk.posts where id = pg_temp.id('a')), 'changing words keeps the operator''s check');
select public.talk_edit_post(pg_temp.id('a'), 'event', 'Only the words change this time', (select array[ids[1]] from v where k = 'new'));
select ok((select photos_checked_at is not null from talk.posts where id = pg_temp.id('a')), 'so does removing photos');
select public.talk_edit_post(pg_temp.id('a'), 'event', 'Only the words change this time', (select ids from v where k = 'new') || pg_temp.pics(1));
select pg_temp.me(4);
select public.talk_report(pg_temp.id('a'), 'graphic');
select is(pg_temp.seen('a') ->> 'photos_hidden', 'true', 'new photos: one report hides them again');
update talk.posts set photos_hidden_at = null, hidden_at = now() where id = pg_temp.id('a');
select pg_temp.me(1);
select throws_ok($$ select public.talk_edit_post(pg_temp.id('a'), 'event', 'Quick change') $$, '22023', null, 'a hidden post: no edit');
select lives_ok($$ select public.talk_delete_post(pg_temp.id('a')) $$, 'but it can be deleted');
select throws_ok($$ select public.talk_edit_post(pg_temp.id('a'), 'event', 'Back again') $$, 'P0002', null, 'a deleted post cannot be edited');

-- Answers: only the text
insert into v select 'q', (talk.add_answer('a0000000-0000-4000-8000-000000000801', gen_random_uuid(), 'WELCOME', 'Spot?', 'The lake in the morning, always', 'The lake') -> 'post' ->> 'id')::uuid, '{}';
select is(public.talk_edit_post(pg_temp.id('q'), 'event', 'The lake in the evening, always') -> 'post' ->> 'category', 'general', 'an answer keeps its category');
select is(pg_temp.seen('q') ->> 'body', 'The lake in the evening, always', 'and gets the new text');
select throws_ok($$ select public.talk_edit_post(pg_temp.id('q'), 'general', 'With a photo', pg_temp.pics(1)) $$, '22023', 'an answer has no photos', 'no photos');

-- Suspended
insert into accounts.sanctions (user_id, kind, reason, until_day, calgary_day) values ('a0000000-0000-4000-8000-000000000801', 'suspend', 'x', common.calgary_day(now()) + 3, common.calgary_day(now()));
select throws_ok($$ select public.talk_edit_post(pg_temp.id('m'), 'general', 'Suspended but editing') $$, '42501', null, 'a suspended resident cannot edit');

select * from finish();
rollback;
