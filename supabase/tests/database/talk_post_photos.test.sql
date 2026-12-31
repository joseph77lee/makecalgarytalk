-- Module: talk — photos on posts, urgent photo reports, the operator's choices and deleting one's
-- own post (requirement v2.35 §7.2, §12.1, §18).
begin;
select plan(56);

delete from ops.log; delete from ops.operators; delete from accounts.sanctions;
delete from talk.comment_reports; delete from talk.reports; delete from talk.comments; delete from talk.posts;
delete from materials.entries; delete from talk.activity; delete from photos.files; delete from photos.trash;
delete from verification.verified;
delete from accounts.profiles where user_id <> talk.crier_id();

-- 1 = writer, 2 = new resident (joined today), 3-5 = established reporters, 6 = operator, 7 = suspended
insert into auth.users (id, aud, role, email, created_at, updated_at)
select ('a0000000-0000-4000-8000-00000000070' || i)::uuid, 'authenticated', 'authenticated', 'p' || i || '@pp.local',
       now() - case when i = 2 then interval '1 minute' else interval '60 days' end, now()
from generate_series(1, 7) i;
insert into accounts.profiles (user_id, display_name, community_code, created_at)
select ('a0000000-0000-4000-8000-00000000070' || i)::uuid, 'Pho' || i, 'MAH',
       now() - case when i = 2 then interval '1 minute' else interval '60 days' end from generate_series(1, 7) i;
insert into ops.operators values ('a0000000-0000-4000-8000-000000000706');
insert into materials.entries (user_id, amount, reason, ref, community_code, calgary_day)
select ('a0000000-0000-4000-8000-00000000070' || i)::uuid, 40, 'post', gen_random_uuid(), 'MAH', common.calgary_day(now()) - 2 from generate_series(3, 5) i;
insert into accounts.sanctions (user_id, kind, reason, until_day, calgary_day)
values ('a0000000-0000-4000-8000-000000000707', 'suspend', 'x', common.calgary_day(now()) + 3, common.calgary_day(now()));

create function pg_temp.me(n int) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', 'a0000000-0000-4000-8000-00000000070' || n, 'role', 'authenticated')::text, true) $$;
create function pg_temp.pics(n int) returns uuid[] language plpgsql as $$
declare ids uuid[] := '{}'; p uuid;
begin
  for i in 1..n loop p := public.talk_photo_begin(); perform public.photos_ready(p); ids := ids || p; end loop;
  return ids;
end $$;
create function pg_temp.post(t text, ids uuid[]) returns uuid language sql as $$
  select (public.talk_create_post(gen_random_uuid(), 'general', t, ids) -> 'post' ->> 'id')::uuid $$;
create function pg_temp.seen(p uuid) returns jsonb language sql as $$ select public.talk_post(p) -> 'post' $$;
create function pg_temp.total(n int) returns int language sql as $$ select materials.total_of(('a0000000-0000-4000-8000-00000000070' || n)::uuid) $$;
create temp table v (k text primary key, id uuid, ids uuid[]);

-- Who may upload
select set_config('request.jwt.claims', '', true);
select throws_ok('select public.talk_photo_begin()', '42501', null, 'a visitor cannot add a photo');
select ok(not has_function_privilege('anon', 'public.talk_photo_begin()', 'execute'), 'anon has no upload function');
select ok(not has_function_privilege('anon', 'public.talk_delete_post(uuid)', 'execute'), 'anon has no delete function');
select ok(not has_function_privilege('anon', 'public.talk_create_post(uuid, text, text, uuid[])', 'execute'), 'anon cannot post');
select ok(not has_function_privilege('authenticated', 'public.photos_ready(uuid)', 'execute'), 'a resident cannot mark a file as checked');
select ok(not has_function_privilege('authenticated', 'public.photos_trash(integer)', 'execute'), 'nor read the delete queue');
select ok(not has_function_privilege('authenticated', 'public.photos_trashed(uuid[])', 'execute'), 'nor empty it');
select pg_temp.me(7);
select throws_ok('select public.talk_photo_begin()', '42501', null, 'a suspended resident cannot add a photo');
select pg_temp.me(2);
select lives_ok('select public.talk_photo_begin()', 'a resident who joined today can');

-- Attaching
select pg_temp.me(1);
insert into v select 'four', null, pg_temp.pics(4);
update v set id = pg_temp.post('Skating party at the lake on Saturday', array[ids[2], ids[1], ids[3], ids[4]]) where k = 'four';
select is(pg_temp.seen((select id from v where k = 'four')) -> 'photos', (select to_jsonb(array[ids[2], ids[1], ids[3], ids[4]]) from v where k = 'four'), 'four photos, in the order given');
select is(pg_temp.total(1), (select amount from materials.rule('post')), 'photos earn nothing extra');
select throws_ok($$ select pg_temp.post('Five', pg_temp.pics(5)) $$, '22023', 'a post has at most 4 photos', 'five are refused');
select throws_ok($$ select pg_temp.post('  ', pg_temp.pics(1)) $$, '22023', null, 'photos without text are refused');
select throws_ok($$ select pg_temp.post('Again', (select ids[1:1] from v where k = 'four')) $$, '22023', null, 'a used photo cannot be used again');
select throws_ok($$ select pg_temp.post('Not stored', array[public.talk_photo_begin()]) $$, '22023', null, 'a photo never stored is refused');
select lives_ok($$ select public.talk_create_post(gen_random_uuid(), 'general', 'No photos') $$, 'photos are optional');
insert into v select 'loose', null, pg_temp.pics(1);
select pg_temp.me(3);
select throws_ok($$ select pg_temp.post('Not mine', (select ids from v where k = 'loose')) $$, '22023', null, 'someone else''s photo is refused');
select set_config('request.jwt.claims', '', true);
select is(jsonb_array_length(pg_temp.seen((select id from v where k = 'four')) -> 'photos'), 4, 'visitors see the photos');
select is(pg_temp.seen((select id from v where k = 'four')) ->> 'photos_hidden', 'false', 'not hidden, also for a visitor');

-- One shared daily limit
select pg_temp.me(4);
insert into photos.files (owner_id) select 'a0000000-0000-4000-8000-000000000704' from generate_series(1, 59);
select lives_ok('select public.talk_photo_begin()', 'the 60th photo in a day is fine');
select throws_ok('select public.talk_photo_begin()', '54000', null, 'the 61st is refused');

-- Reports: other reasons do not touch the photos
select pg_temp.me(3);
select public.talk_report((select id from v where k = 'four'), 'spam');
select is(pg_temp.seen((select id from v where k = 'four')) ->> 'photos_hidden', 'false', 'one spam report hides nothing');
select throws_ok($$ select public.talk_report((select id from v where k = 'four'), 'ugly') $$, '22023', 'unknown report reason', 'known reasons only');
-- A suspended account's urgent report does not hide them
select pg_temp.me(7);
select public.talk_report((select id from v where k = 'four'), 'graphic');
select is(pg_temp.seen((select id from v where k = 'four')) ->> 'photos_hidden', 'false', 'a suspended resident cannot hide photos');
-- One urgent report from a brand new resident does
select pg_temp.me(2);
select public.talk_report((select id from v where k = 'four'), 'graphic');
select is(pg_temp.seen((select id from v where k = 'four')) ->> 'photos_hidden', 'true', 'one "nudity or violence" report hides the photos');
select is(pg_temp.seen((select id from v where k = 'four')) -> 'photos', '[]'::jsonb, 'others get no photo ids');
select is(pg_temp.seen((select id from v where k = 'four')) ->> 'hidden', 'false', 'the text stays');
select set_config('request.jwt.claims', '', true);
select is((select p -> 'photos' from jsonb_array_elements(public.talk_board()) p where p ->> 'id' = (select id::text from v where k = 'four')), '[]'::jsonb, 'nor on the board, for visitors');
select pg_temp.me(1);
select is(jsonb_array_length(pg_temp.seen((select id from v where k = 'four')) -> 'photos'), 4, 'the author still sees them');

-- The operator
select pg_temp.me(3);
select throws_ok($$ select public.ops_moderate('post', (select id from v where k = 'four'), 'remove_photos') $$, '42501', null, 'operators only');
select pg_temp.me(6);
select is((select jsonb_array_length(q -> 'photos') from jsonb_array_elements(public.ops_queue() -> 'posts') q where q ->> 'id' = (select id::text from v where k = 'four')), 4, 'the queue shows the hidden photos');
select is((select q ->> 'photos_hidden' from jsonb_array_elements(public.ops_queue() -> 'posts') q where q ->> 'id' = (select id::text from v where k = 'four')), 'true', 'and says they are hidden');
select throws_ok($$ select public.ops_moderate('comment', gen_random_uuid(), 'remove_photos') $$, '22023', null, 'only posts have photos to remove');
select is(jsonb_array_length(public.ops_moderate('post', (select id from v where k = 'four'), 'restore') -> 'posts'), 0, 'restored: out of the queue');
select pg_temp.me(5);
select is(jsonb_array_length(pg_temp.seen((select id from v where k = 'four')) -> 'photos'), 4, 'and back for everyone');
select public.talk_report((select id from v where k = 'four'), 'personal_info');
select is(pg_temp.seen((select id from v where k = 'four')) ->> 'photos_hidden', 'false', 'one report does not hide restored photos again');

-- Personal information; a post without photos; three reports
select pg_temp.me(1);
insert into v select 'plate', null, pg_temp.pics(2);
update v set id = pg_temp.post('Whose car is this on our street?', ids) where k = 'plate';
insert into v select 'text', pg_temp.post('Only words in this one, thanks', '{}'), '{}';
insert into v select 'spam', null, pg_temp.pics(1);
update v set id = pg_temp.post('Buy my things now please everyone', ids) where k = 'spam';
select pg_temp.me(2);
select public.talk_report((select id from v where k = 'plate'), 'personal_info');
select public.talk_report((select id from v where k = 'text'), 'personal_info');
select is(pg_temp.seen((select id from v where k = 'plate')) ->> 'photos_hidden', 'true', 'one "personal information" report hides the photos');
select is(pg_temp.seen((select id from v where k = 'text')) ->> 'photos_hidden', 'false', 'a post without photos has nothing to hide');
select pg_temp.me(3); select public.talk_report((select id from v where k = 'spam'), 'spam');
select pg_temp.me(4); select public.talk_report((select id from v where k = 'spam'), 'spam');
select ok((select hidden_at is null from talk.posts where id = (select id from v where k = 'spam')), 'two qualified reports: still shown');
select pg_temp.me(5); select public.talk_report((select id from v where k = 'spam'), 'other');
select throws_ok($$ select pg_temp.seen((select id from v where k = 'spam')) $$, 'P0002', null, 'three hide the whole post, as before');
select pg_temp.me(6);
select public.ops_moderate('post', (select id from v where k = 'plate'), 'remove_photos');
select is(pg_temp.seen((select id from v where k = 'plate')) ->> 'body', 'Whose car is this on our street?', 'removing the photos keeps the text');
select is((select count(*)::int from photos.files where item_id = (select id from v where k = 'plate')), 0, 'the photos are gone');
select ok((select ids from v where k = 'plate') <@ public.photos_trash(100), 'and their files are queued for deletion');

-- Deleting my own post
select pg_temp.me(3);
select public.talk_add_comment(gen_random_uuid(), (select id from v where k = 'four'), 'See you there, neighbour!');
select throws_ok($$ select public.talk_delete_post((select id from v where k = 'four')) $$, 'P0002', null, 'not someone else''s post');
select pg_temp.me(1);
select is(public.talk_delete_post((select id from v where k = 'four')), '{"deleted": true}'::jsonb, 'my own post');
select lives_ok($$ select public.talk_delete_post((select id from v where k = 'four')) $$, 'twice is fine');
select throws_ok($$ select pg_temp.seen((select id from v where k = 'four')) $$, 'P0002', null, 'gone, also for me');
select ok((select ids from v where k = 'four') <@ public.photos_trash(100), 'its photos are queued for deletion at once');
select is((select coalesce(sum(amount), 0)::int from materials.entries where ref = (select id from v where k = 'four')), 0, 'the Materials it earned are taken back, once');
select ok((select talk.last_talk_day('a0000000-0000-4000-8000-000000000703') is not null), 'the commenter keeps their activity');
-- An answer gives its Materials back too
insert into v select 'answer', (talk.add_answer('a0000000-0000-4000-8000-000000000701', gen_random_uuid(), 'WELCOME', 'Spot?', 'The lake in the morning, always', null) -> 'post' ->> 'id')::uuid, '{}';
select public.talk_delete_post((select id from v where k = 'answer'));
select is((select sum(amount)::int from materials.entries where ref = (select id from v where k = 'answer')), 0, 'an answer gives back what it earned');
-- Erased after 30 days, with the comments
update talk.posts set deleted_by_author_at = now() - interval '29 days' where id = (select id from v where k = 'four');
select talk.purge_deleted_posts();
select is((select count(*)::int from talk.posts where id = (select id from v where k = 'four')), 1, 'kept for 29 days');
update talk.posts set deleted_by_author_at = now() - interval '31 days' where id = (select id from v where k = 'four');
select talk.purge_deleted_posts();
select is((select count(*)::int from talk.posts where id = (select id from v where k = 'four')) + (select count(*)::int from talk.comments where post_id = (select id from v where k = 'four')), 0, 'erased after 30');

-- Unused photos, export, account deletion
update photos.files set created_at = now() - interval '25 hours' where id = (select ids[1] from v where k = 'loose');
select photos.purge_unused();
select is((select count(*)::int from photos.files where id = (select ids[1] from v where k = 'loose')), 0, 'photos never posted go after a day');
insert into v select 'left', null, pg_temp.pics(2);
update v set id = pg_temp.post('One last post before I go', ids) where k = 'left';
select is(jsonb_array_length((select p -> 'photos' from jsonb_array_elements(public.accounts_export() -> 'posts') p where p ->> 'body' = 'One last post before I go')), 2, 'the data export names them');
delete from auth.users where id = 'a0000000-0000-4000-8000-000000000701';
select ok((select ids from v where k = 'left') <@ public.photos_trash(100), 'deleting the account deletes the photos');

select * from finish();
rollback;
