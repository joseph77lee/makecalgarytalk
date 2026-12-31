-- Modules: talk, social, market, accounts — the optional explanation of a report (requirement v2.37 §12.1).
begin;
select plan(29);

delete from ops.log; delete from ops.operators; delete from accounts.sanctions;
delete from market.trades; delete from market.listings; delete from social.guestbook;
delete from talk.reports; delete from talk.comments; delete from talk.posts; delete from materials.entries;
delete from accounts.profiles where user_id <> talk.crier_id();
insert into auth.users (id, aud, role, email, created_at, updated_at)
select ('a0000000-0000-4000-8000-00000000090' || i)::uuid, 'authenticated', 'authenticated', 'd' || i || '@rd.local', now() - interval '60 days', now() from generate_series(1, 4) i;
insert into accounts.profiles (user_id, display_name, community_code, created_at)
select ('a0000000-0000-4000-8000-00000000090' || i)::uuid, 'Rep' || i, 'MAH', now() - interval '60 days' from generate_series(1, 4) i;
-- 1 = author, 2 and 3 = established reporters, 4 = operator
insert into ops.operators values ('a0000000-0000-4000-8000-000000000904');
insert into materials.entries (user_id, amount, reason, ref, community_code, calgary_day)
select ('a0000000-0000-4000-8000-00000000090' || i)::uuid, 40, 'post', gen_random_uuid(), 'MAH', common.calgary_day(now()) - 2 from generate_series(2, 3) i;
create function pg_temp.me(n int) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', 'a0000000-0000-4000-8000-00000000090' || n, 'role', 'authenticated')::text, true) $$;

create temp table v (k text primary key, id uuid);
create function pg_temp.id(name text) returns uuid language sql as $$ select id from v where k = name $$;
select pg_temp.me(1);
insert into v select 'post', (public.talk_create_post(gen_random_uuid(), 'general', 'Skating at the lake on Saturday') -> 'post' ->> 'id')::uuid;
insert into v values ('comment', gen_random_uuid()), ('entry', gen_random_uuid()), ('listing', gen_random_uuid()), ('sold', gen_random_uuid()), ('trade', gen_random_uuid()), ('note', gen_random_uuid());
insert into talk.comments (id, post_id, author_id, action_id, body, calgary_day)
values (pg_temp.id('comment'), pg_temp.id('post'), 'a0000000-0000-4000-8000-000000000901', gen_random_uuid(), 'A comment', common.calgary_day(now()));
insert into social.guestbook (id, house_id, author_id, action_id, body, calgary_day)
values (pg_temp.id('entry'), gen_random_uuid(), 'a0000000-0000-4000-8000-000000000901', gen_random_uuid(), 'An entry', common.calgary_day(now()));
insert into market.listings (id, seller_id, action_id, kind, title, body, community_code, calgary_day)
select pg_temp.id(k), 'a0000000-0000-4000-8000-000000000901', gen_random_uuid(), 'free', 'Boxes', '', 'MAH', common.calgary_day(now()) from unnest(array['listing', 'sold']) k;

select pg_temp.me(2);
-- Without details, as before
select lives_ok($$ select public.talk_report_comment(pg_temp.id('comment'), 'spam') $$, 'details are optional');
select is((select details from talk.comment_reports where comment_id = pg_temp.id('comment')), null, 'and stay empty');
-- Limits
select throws_ok($$ select public.talk_report(pg_temp.id('post'), 'spam', repeat('x', 301)) $$, '22023', 'the explanation is too long', '301 characters are refused');
select is((select count(*)::int from talk.reports), 0, 'and nothing is reported');
select throws_ok($$ select public.talk_report(pg_temp.id('post'), null, 'No reason chosen') $$, null, null, 'a reason is still needed');
select lives_ok($$ select public.talk_report(pg_temp.id('post'), 'spam', repeat('x', 300)) $$, 'exactly 300 are fine');
-- Kept as written, trimmed; blanks are nothing
select pg_temp.me(3);
select public.talk_report(pg_temp.id('post'), 'hate', E'  Names my street\n and my kids ');
select is((select details from talk.reports where reporter_id = 'a0000000-0000-4000-8000-000000000903'), E'Names my street\n and my kids', 'trimmed');
select public.talk_report_comment(pg_temp.id('comment'), 'other', '   ');
select is((select details from talk.comment_reports where reporter_id = 'a0000000-0000-4000-8000-000000000903'), null, 'only spaces is no explanation');
-- The other three
select public.social_report_entry(pg_temp.id('entry'), 'hate', 'Rude to my guests');
select is((select details from social.guestbook_reports), 'Rude to my guests', 'guestbook entry');
select public.market_report(pg_temp.id('listing'), 'Scam or spam', 'Asks for a deposit');
select is((select details from market.reports), 'Asks for a deposit', 'listing');
select throws_ok($$ select public.social_report_entry(pg_temp.id('entry'), 'hate', repeat('x', 301)) $$, '22023', null, 'entry: too long');
select throws_ok($$ select public.market_report(pg_temp.id('listing'), 'Scam or spam', repeat('x', 301)) $$, '22023', null, 'listing: too long');
select throws_ok($$ select public.talk_report_comment(pg_temp.id('comment'), 'spam', repeat('x', 301)) $$, '22023', null, 'comment: too long');
select throws_ok($$ select public.market_report_note(gen_random_uuid(), 'spam', repeat('x', 301)) $$, '22023', null, '👍 note: too long');

-- An edit lets the same neighbour report again, with new details
update talk.posts set edited_at = clock_timestamp(), body = 'Changed after the reports came in' where id = pg_temp.id('post');
select public.talk_report(pg_temp.id('post'), 'hate', 'Still names my street');
select is((select details from talk.reports where reporter_id = 'a0000000-0000-4000-8000-000000000903'), 'Still names my street', 'the new details replace the old');

-- The operator reads them, without the reporter
select pg_temp.me(4);
create temp table q as select public.ops_queue() as j;
select ok((select j -> 'posts' -> 0 -> 'details' @> '[{"reason": "hate", "text": "Still names my street"}]' from q), 'posts: reason and text');
select is((select jsonb_array_length(j -> 'posts' -> 0 -> 'details') from q), 2, 'both reporters');
select is((select j -> 'comments' -> 0 -> 'details' from q), '[]'::jsonb, 'comments: none given');
select is((select j -> 'entries' -> 0 -> 'details' -> 0 ->> 'text' from q), 'Rude to my guests', 'entries');
select is((select j -> 'listings' -> 0 -> 'details' -> 0 ->> 'text' from q), 'Asks for a deposit', 'listings');
select is((select array_agg(k order by k) from q, jsonb_object_keys(j -> 'posts' -> 0 -> 'details' -> 0) k), array['reason', 'text'], 'nothing about who reported');
select ok(not (select j::text from q) ~ 'a0000000-0000-4000-8000-00000000090[23]', 'no reporter id anywhere in the queue');

-- The author and others never see them
select pg_temp.me(1);
select ok(public.talk_post(pg_temp.id('post'))::text !~ 'names my street', 'the author does not see the details');
select throws_ok($$ select public.ops_queue() $$, '42501', null, 'nor the queue');

-- Grants, export, account deletion
select ok(not has_function_privilege('anon', 'public.talk_report(uuid, text, text)', 'execute') and not has_function_privilege('anon', 'public.talk_report_comment(uuid, text, text)', 'execute')
  and not has_function_privilege('anon', 'public.social_report_entry(uuid, text, text)', 'execute') and not has_function_privilege('anon', 'public.market_report(uuid, text, text)', 'execute')
  and not has_function_privilege('anon', 'public.market_report_note(uuid, text, text)', 'execute'), 'visitors cannot report');
select ok(has_function_privilege('authenticated', 'public.market_report_note(uuid, text, text)', 'execute') and has_function_privilege('authenticated', 'public.talk_report(uuid, text, text)', 'execute'), 'residents can');
select is((select count(*)::int from pg_proc where proname in ('talk_report', 'talk_report_comment', 'social_report_entry', 'market_report', 'market_report_note')), 5, 'no old versions left');
select pg_temp.me(3);
select ok(public.accounts_export() -> 'reports_sent' @> '[{"details": "Asks for a deposit"}, {"details": "Rude to my guests"}]', 'my reports are in my data download');
delete from auth.users where id = 'a0000000-0000-4000-8000-000000000903';
select is((select count(*)::int from talk.reports where details = 'Still names my street'), 0, 'gone with the reporter''s account');

select * from finish();
rollback;
