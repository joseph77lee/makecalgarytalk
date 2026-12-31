-- Module: talk — deleting one's own comment; suspended reporters do not count (requirement v2.40 §7.2, §12.1).
begin;
select plan(24);

update eras.settings set market_override = true;
delete from ops.log; delete from ops.operators; delete from accounts.sanctions; delete from verification.verified;
delete from talk.reports; delete from talk.comments; delete from talk.posts; delete from materials.entries;
delete from accounts.profiles where user_id <> talk.crier_id();
create function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('a0000000-0000-4000-8000-00000000100' || n)::uuid $$;
insert into auth.users (id, aud, role, email, created_at, updated_at)
select pg_temp.u(i), 'authenticated', 'authenticated', 'c' || i || '@dc.local', now() - interval '60 days', now() from generate_series(1, 6) i;
insert into accounts.profiles (user_id, display_name, community_code, created_at)
select pg_temp.u(i), 'Com' || i, 'MAH', now() - interval '60 days' from generate_series(1, 6) i;
-- 1 = commenter, 2 = author of the post, 3 4 5 = established, 6 = operator
insert into ops.operators values (pg_temp.u(6));
insert into materials.entries (user_id, amount, reason, ref, community_code, calgary_day)
select pg_temp.u(i), 40, 'post', gen_random_uuid(), 'MAH', common.calgary_day(now()) - 2 from generate_series(3, 5) i;
create function pg_temp.me(n int) returns void language sql as $$
  select set_config('request.jwt.claims', case when n = 0 then '' else json_build_object('sub', pg_temp.u(n), 'role', 'authenticated')::text end, true) $$;
create temp table v (k text primary key, id uuid);
create function pg_temp.id(name text) returns uuid language sql as $$ select id from v where k = name $$;
create function pg_temp.say(name text, body text) returns void language sql as $$
  insert into v select name, (public.talk_add_comment(gen_random_uuid(), pg_temp.id('post'), body) ->> 'comment_id')::uuid $$;
create function pg_temp.shown() returns int language sql as $$ select jsonb_array_length(public.talk_post(pg_temp.id('post')) -> 'comments') $$;

select pg_temp.me(2);
insert into v select 'post', (public.talk_create_post(gen_random_uuid(), 'general', 'Who can lend a snow shovel?') -> 'post' ->> 'id')::uuid;
select pg_temp.me(1);
select pg_temp.say('mine', 'Call me at 403 555 0100 after work'), pg_temp.say('reported', 'I have one, come and get it');

-- Who
select ok(not has_function_privilege('anon', 'public.talk_delete_comment(uuid)', 'execute'), 'visitors cannot delete comments');
select pg_temp.me(2);
select throws_ok($$ select public.talk_delete_comment(pg_temp.id('mine')) $$, 'P0002', 'comment not found', 'not even the author of the post');
select is(pg_temp.shown(), 2, 'both comments are there');

-- Mine
select pg_temp.me(1);
select is(public.talk_delete_comment(pg_temp.id('mine')), '{"deleted": true}'::jsonb, 'my own comment');
select is(pg_temp.shown(), 1, 'gone at once');
select is((public.talk_post(pg_temp.id('post')) -> 'post' ->> 'comment_count')::int, 1, 'also from the count');
select is((select sum(amount)::int from materials.entries where ref = pg_temp.id('mine')), 0, 'its Materials are taken back');
select lives_ok($$ select public.talk_delete_comment(pg_temp.id('mine')) $$, 'twice is fine');
select is((select sum(amount)::int from materials.entries where ref = pg_temp.id('mine')), 0, 'and takes nothing more');
select is(public.accounts_standing() ->> 'removed', null, 'deleting my own comment tells me nothing');
select throws_ok($$ select public.talk_delete_comment(gen_random_uuid()) $$, 'P0002', 'comment not found', 'an unknown comment');

-- A reported comment leaves the queue when its author deletes it, and cannot be restored
select pg_temp.me(3);
select public.talk_report_comment(pg_temp.id('reported'), 'personal_info');
select pg_temp.me(6);
select is(jsonb_array_length(public.ops_queue() -> 'comments'), 1, 'reported: in the queue');
select pg_temp.me(1);
select public.talk_delete_comment(pg_temp.id('reported'));
select pg_temp.me(6);
select is(jsonb_array_length(public.ops_queue() -> 'comments'), 0, 'deleted: out of it');
select throws_ok($$ select public.ops_moderate('comment', pg_temp.id('reported'), 'restore') $$, 'P0002', null, 'and it stays deleted');

-- A suspended resident: can delete, does not count toward hiding
select pg_temp.me(1);
select pg_temp.say('late', 'Too late, sorry neighbours'), pg_temp.say('rude', 'You are all terrible neighbours');
insert into accounts.sanctions (user_id, kind, reason, until_day, calgary_day)
select pg_temp.u(i), 'suspend', 'x', common.calgary_day(now()) + 3, common.calgary_day(now()) from unnest(array[1, 5]) i;
select lives_ok($$ select public.talk_delete_comment(pg_temp.id('late')) $$, 'a suspended resident can delete a comment');
select pg_temp.me(3); select public.talk_report(pg_temp.id('post'), 'spam'), public.talk_report_comment(pg_temp.id('rude'), 'spam');
select pg_temp.me(4); select public.talk_report(pg_temp.id('post'), 'spam'), public.talk_report_comment(pg_temp.id('rude'), 'spam');
select pg_temp.me(5); select public.talk_report(pg_temp.id('post'), 'spam'), public.talk_report_comment(pg_temp.id('rude'), 'spam');
select is((select hidden_at from talk.posts where id = pg_temp.id('post')), null, 'two reports and a suspended one: the post stays');
select is((select hidden_at from talk.comments where id = pg_temp.id('rude')), null, 'and the comment');
insert into verification.verified (user_id, community_code, calgary_day) values (pg_temp.u(5), 'MAH', common.calgary_day(now()));
select is(talk.qualified_reporter(pg_temp.u(5)), false, 'also when verified');
delete from accounts.sanctions where user_id = pg_temp.u(5);
select is(talk.qualified_reporter(pg_temp.u(5)), true, 'counts again after the suspension');

-- Hidden by reports: it waits for the operator
update talk.comments set hidden_at = now(), removed_at = now() where id = pg_temp.id('rude');
select pg_temp.me(1);
select throws_ok($$ select public.talk_delete_comment(pg_temp.id('rude')) $$, 'P0002', null, 'a hidden comment waits for the operator');
select pg_temp.me(6);
select is(jsonb_array_length(public.ops_queue() -> 'comments'), 1, 'and stays in the queue');

-- Erased after 30 days
update talk.comments set deleted_by_author_at = now() - interval '29 days' where id = pg_temp.id('mine');
select talk.purge_deleted_posts();
select is((select count(*)::int from talk.comments where id = pg_temp.id('mine')), 1, 'kept for 29 days');
update talk.comments set deleted_by_author_at = now() - interval '31 days' where id = pg_temp.id('mine');
select talk.purge_deleted_posts();
select is((select count(*)::int from talk.comments where id = pg_temp.id('mine')), 0, 'erased after 30');
select is((select count(*)::int from talk.comments where id = pg_temp.id('rude')), 1, 'others stay');

select * from finish();
rollback;
