-- Modules: accounts, ops, talk, social, market — the author is told about a removal (requirement v2.39 §12.1).
begin;
select plan(36);

update eras.settings set market_override = true;
delete from ops.log; delete from ops.operators; delete from accounts.sanctions; delete from accounts.removals;
delete from market.trades; delete from market.listings; delete from social.guestbook;
delete from talk.reports; delete from talk.comments; delete from talk.posts; delete from materials.entries; delete from photos.files;
delete from accounts.profiles where user_id <> talk.crier_id();
create function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('a0000000-0000-4000-8000-0000000006' || lpad(n::text, 2, '0'))::uuid $$;
insert into auth.users (id, aud, role, email, created_at, updated_at)
select pg_temp.u(i), 'authenticated', 'authenticated', 'n' || i || '@rn.local', now() - interval '60 days', now() from generate_series(1, 5) i;
insert into accounts.profiles (user_id, display_name, community_code, created_at)
select pg_temp.u(i), 'Rem' || i, 'MAH', now() - interval '60 days' from generate_series(1, 5) i;
-- 1 = author, 2 3 5 = reporters, 4 = operator
insert into ops.operators values (pg_temp.u(4));
create function pg_temp.me(n int) returns void language sql as $$
  select set_config('request.jwt.claims', case when n = 0 then '' else json_build_object('sub', pg_temp.u(n), 'role', 'authenticated')::text end, true) $$;
create temp table v (k text primary key, id uuid);
create function pg_temp.id(name text) returns uuid language sql as $$ select id from v where k = name $$;
create function pg_temp.told() returns jsonb language sql as $$ select public.accounts_standing() -> 'removed' $$;
create function pg_temp.ok() returns void language sql as $$ select public.accounts_ack_notice((pg_temp.told() ->> 'id')::uuid) $$;

select pg_temp.me(1);
insert into v select 'post', (public.talk_create_post(gen_random_uuid(), 'general', repeat('Long words here. ', 12)) -> 'post' ->> 'id')::uuid;
insert into v select 'kept', (public.talk_create_post(gen_random_uuid(), 'general', 'A post nobody minds at all') -> 'post' ->> 'id')::uuid;
insert into v select 'pics', (public.talk_create_post(gen_random_uuid(), 'general', 'Text stays, photos go') -> 'post' ->> 'id')::uuid;
insert into photos.files (owner_id, item_kind, item_id, position) values (pg_temp.u(1), 'post', pg_temp.id('pics'), 1);
insert into v values ('comment', gen_random_uuid()), ('entry', gen_random_uuid()), ('listing', gen_random_uuid()), ('mine', gen_random_uuid());
insert into talk.comments (id, post_id, author_id, action_id, body, calgary_day) values (pg_temp.id('comment'), pg_temp.id('kept'), pg_temp.u(1), gen_random_uuid(), 'A rude comment', common.calgary_day(now()));
insert into social.guestbook (id, house_id, author_id, action_id, body, calgary_day) values (pg_temp.id('entry'), gen_random_uuid(), pg_temp.u(1), gen_random_uuid(), 'A rude note', common.calgary_day(now()));
insert into market.listings (id, seller_id, action_id, kind, title, body, community_code, calgary_day)
values (pg_temp.id('listing'), pg_temp.u(1), gen_random_uuid(), 'free', 'Fireworks', '', 'MAH', common.calgary_day(now()));

select is(pg_temp.told(), 'null'::jsonb, 'nothing to tell yet');
select pg_temp.me(2); select public.talk_report(pg_temp.id('post'), 'hate', 'My secret words');
select pg_temp.me(3); select public.talk_report(pg_temp.id('post'), 'spam');
select pg_temp.me(5); select public.talk_report(pg_temp.id('post'), 'spam');

-- Restore tells nobody
select pg_temp.me(4);
select public.ops_moderate('post', pg_temp.id('kept'), 'restore');
select is((select count(*)::int from accounts.removals), 0, 'restoring tells nobody');
select throws_ok($$ select public.ops_moderate('post', pg_temp.id('post'), 'remove', repeat('x', 301)) $$, '22023', null, 'a reason is at most 300 characters');
select is((select removed_at from talk.posts where id = pg_temp.id('post')), null, 'and then nothing is removed');

-- A post, without the operator's own words
select public.ops_moderate('post', pg_temp.id('post'), 'remove');
select is(pg_temp.told(), 'null'::jsonb, 'the operator is not told');
select pg_temp.me(2);
select is(pg_temp.told(), 'null'::jsonb, 'nor a reporter');
select pg_temp.me(0);
select is(public.accounts_standing() -> 'removed', null, 'nor a visitor');
select pg_temp.me(1);
select is(pg_temp.told() ->> 'what', 'post', 'the author is');
select is(pg_temp.told() ->> 'reason', 'spam', 'with the reason reported most');
select is(char_length(pg_temp.told() ->> 'excerpt'), 80, 'and its first 80 characters');
select is(pg_temp.told() ->> 'note', null, 'no words of the operator');
select ok(pg_temp.told()::text !~ 'secret words|a0000000-0000-4000-8000-00000000060[235]', 'nothing from or about the reporters');
select pg_temp.me(4);
select public.ops_moderate('post', pg_temp.id('post'), 'remove');
select is((select count(*)::int from accounts.removals), 1, 'removing it twice tells once');

-- Only the author can put it away; its words go
select pg_temp.me(2);
select public.accounts_ack_notice((select id from accounts.removals));
select pg_temp.me(1);
select isnt(pg_temp.told(), 'null'::jsonb, 'someone else cannot put it away');
select pg_temp.ok();
select is(pg_temp.told(), 'null'::jsonb, 'read once');
select is((select excerpt || coalesce(note, '') from accounts.removals), '', 'its words are erased');

-- The operator's words, photos only, and the other kinds, oldest first
select pg_temp.me(4);
select public.ops_moderate('post', pg_temp.id('pics'), 'remove_photos', '  A licence plate was visible.  ');
select public.ops_moderate('comment', pg_temp.id('comment'), 'remove');
select public.ops_moderate('entry', pg_temp.id('entry'), 'remove');
select public.ops_moderate('listing', pg_temp.id('listing'), 'remove');
select is((select detail ->> 'note' from ops.log where action = 'post.remove_photos'), 'A licence plate was visible.', 'the log keeps the reason');
select pg_temp.me(1);
select is(pg_temp.told() ->> 'what', 'post_photos', 'only the photos');
select is(pg_temp.told() ->> 'note', 'A licence plate was visible.', 'in the operator''s words, trimmed');
select pg_temp.ok();
select is(pg_temp.told() ->> 'what', 'comment', 'then the comment');
select is(pg_temp.told() ->> 'reason', 'other', 'nobody gave a reason: other');
select pg_temp.ok();
select is(pg_temp.told() ->> 'excerpt', 'A rude note', 'then the guestbook entry');
select pg_temp.ok();
select is(pg_temp.told() ->> 'excerpt', 'Fireworks', 'then the listing, by its title');
select ok(public.accounts_export() -> 'removed_by_operator' @> '[{"what": "listing"}]', 'also in my data download');

-- Together with a warning
select accounts.add_sanction(pg_temp.u(1), 'warn', 'Please be kind', null);
select is(public.accounts_standing() -> 'notice' ->> 'reason', 'Please be kind', 'a warning still shows');
select isnt(pg_temp.told(), 'null'::jsonb, 'and the removal waits behind it');

-- My own deletion is no removal; the Town Crier gets none
select public.talk_delete_post(pg_temp.id('kept'));
select is((select count(*)::int from accounts.removals where item_id = pg_temp.id('kept')), 0, 'deleting my own post tells nothing');
insert into talk.posts (id, author_id, action_id, category, body, community_code, calgary_day) values (pg_temp.id('mine'), talk.crier_id(), gen_random_uuid(), 'general', 'Calgary Today item', 'MAH', common.calgary_day(now()));
select pg_temp.me(4);
select public.ops_moderate('post', pg_temp.id('mine'), 'remove');
select is((select count(*)::int from accounts.removals where user_id = talk.crier_id()), 0, 'none for the Town Crier');

-- Limits: grants, purge, leaving
select ok(not has_function_privilege('anon', 'public.ops_moderate(text, uuid, text, text)', 'execute'), 'visitors cannot moderate');
select ok(has_function_privilege('authenticated', 'public.ops_moderate(text, uuid, text, text)', 'execute'), 'operators sign in as residents');
select pg_temp.me(1);
select throws_ok($$ select public.ops_moderate('post', pg_temp.id('pics'), 'remove', 'me') $$, '42501', null, 'and others are refused');
select ok(not has_table_privilege('authenticated', 'accounts.removals', 'select'), 'the table is not readable');
update accounts.removals set created_at = now() - interval '89 days' where what = 'entry';
update accounts.removals set created_at = now() - interval '91 days' where what = 'comment';
select accounts.purge_removals();
select ok(exists (select 1 from accounts.removals where what = 'entry'), '89 days: kept');
select ok(not exists (select 1 from accounts.removals where what = 'comment'), '91 days: gone');
select is((select count(*)::int from cron.job where jobname = 'accounts-purge-removals'), 1, 'purged every day');
delete from auth.users where id = pg_temp.u(1);
select is((select count(*)::int from accounts.removals), 0, 'gone with the account');

select * from finish();
rollback;
