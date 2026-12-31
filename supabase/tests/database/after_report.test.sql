-- Modules: talk, social, market, ops — what happens after a report (requirement v2.38 §12.1, §13.3).
begin;
select plan(47);

-- The market is open whatever the local switch or era says.
update eras.settings set market_override = true;
delete from ops.log; delete from ops.operators; delete from accounts.sanctions; delete from verification.verified;
delete from market.trades; delete from market.listings; delete from social.guestbook;
delete from talk.reports; delete from talk.comments; delete from talk.posts; delete from materials.entries; delete from photos.files;
delete from accounts.profiles where user_id <> talk.crier_id();
create function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('a0000000-0000-4000-8000-0000000007' || lpad(n::text, 2, '0'))::uuid $$;
insert into auth.users (id, aud, role, email, created_at, updated_at)
select pg_temp.u(i), 'authenticated', 'authenticated', 'q' || i || '@af.local', now() - case when i = 6 then interval '6 days' else interval '60 days' end, now() from generate_series(1, 7) i;
insert into accounts.profiles (user_id, display_name, community_code, created_at)
select pg_temp.u(i), 'Aft' || i, 'MAH', now() - case when i = 6 then interval '6 days' else interval '60 days' end from generate_series(1, 7) i;
-- 1 = author, 2 3 5 = qualified, 4 = operator, 6 = enough Materials but 6 days old, 7 = no Materials
insert into ops.operators values (pg_temp.u(4));
insert into materials.entries (user_id, amount, reason, ref, community_code, calgary_day)
select pg_temp.u(i), 40, 'post', gen_random_uuid(), 'MAH', common.calgary_day(now()) - 2 from unnest(array[2, 3, 5, 6]) i;
create function pg_temp.me(n int) returns void language sql as $$
  select set_config('request.jwt.claims', case when n = 0 then '' else json_build_object('sub', pg_temp.u(n), 'role', 'authenticated')::text end, true) $$;
create temp table v (k text primary key, id uuid);
create function pg_temp.id(name text) returns uuid language sql as $$ select id from v where k = name $$;
create function pg_temp.q(part text, name text) returns jsonb language plpgsql as $$
begin
  perform pg_temp.me(4);
  return (select q from jsonb_array_elements(public.ops_queue() -> part) q where q ->> 'id' = pg_temp.id(name)::text);
end $$;
create function pg_temp.listing(name text, pics int default 0) returns void language plpgsql as $$
begin
  insert into v values (name, gen_random_uuid());
  insert into market.listings (id, seller_id, action_id, kind, title, body, community_code, calgary_day)
  values (pg_temp.id(name), pg_temp.u(1), gen_random_uuid(), 'free', name, '', 'MAH', common.calgary_day(now()));
  insert into photos.files (owner_id, item_kind, item_id, position) select pg_temp.u(1), 'listing', pg_temp.id(name), i from generate_series(1, pics) i;
end $$;
create function pg_temp.l(name text) returns jsonb language sql as $$ select public.market_listing(pg_temp.id(name)) -> 'listing' $$;

select pg_temp.me(1);
insert into v select 'post', (public.talk_create_post(gen_random_uuid(), 'general', 'I live at 12 Some Street, come by') -> 'post' ->> 'id')::uuid;
insert into v select 'spam', (public.talk_create_post(gen_random_uuid(), 'general', 'Buy my newsletter today') -> 'post' ->> 'id')::uuid;
insert into v values ('comment', gen_random_uuid()), ('entry', gen_random_uuid());
insert into talk.comments (id, post_id, author_id, action_id, body, calgary_day) values (pg_temp.id('comment'), pg_temp.id('post'), pg_temp.u(1), gen_random_uuid(), 'A comment', common.calgary_day(now()));
insert into houses.houses (id, user_id) values (gen_random_uuid(), pg_temp.u(2)) on conflict do nothing;
insert into social.guestbook (id, house_id, author_id, action_id, body, calgary_day)
select pg_temp.id('entry'), h.id, pg_temp.u(1), gen_random_uuid(), 'An entry', common.calgary_day(now()) from houses.houses h where h.user_id = pg_temp.u(2);

-- Urgent reports by anyone reach the operator, but hide nothing
select pg_temp.me(7);
select is((public.talk_post(pg_temp.id('post')) -> 'post' ->> 'i_reported')::boolean, false, 'not reported yet');
select public.talk_report(pg_temp.id('post'), 'personal_info');
select is((public.talk_post(pg_temp.id('post')) -> 'post' ->> 'i_reported')::boolean, true, 'I reported it');
select public.talk_report(pg_temp.id('spam'), 'spam');
select public.talk_report_comment(pg_temp.id('comment'), 'hate');
select is((public.talk_post(pg_temp.id('post')) -> 'comments' -> 0 ->> 'i_reported')::boolean, true, 'the comment too');
select public.social_report_entry(pg_temp.id('entry'), 'personal_info');
select is((public.social_house((select house_id from social.guestbook where id = pg_temp.id('entry'))) -> 'guestbook' -> 0 ->> 'i_reported')::boolean, true, 'and the guestbook entry');
select is((pg_temp.q('posts', 'post') ->> 'reports')::int, 0, 'in the queue without counting toward hiding');
select is((pg_temp.q('posts', 'post') ->> 'other_reports')::int, 1, 'counted apart');
select is(pg_temp.q('posts', 'post') ->> 'hidden', 'false', 'still visible');
select ok(pg_temp.q('comments', 'comment') is not null, 'a comment');
select ok(pg_temp.q('entries', 'entry') is not null, 'a guestbook entry');
select is(pg_temp.q('posts', 'spam'), null, 'spam from a new resident is not listed');
select pg_temp.me(0);
select is((public.talk_post(pg_temp.id('post')) -> 'post' ->> 'i_reported')::boolean, false, 'false for visitors, never null');
select pg_temp.me(2);
select is((public.talk_post(pg_temp.id('post')) -> 'post' ->> 'i_reported')::boolean, false, 'someone else''s report is not shown as mine');

-- Settled: it leaves the queue
select pg_temp.me(4);
select public.ops_moderate('post', pg_temp.id('post'), 'restore');
select is(pg_temp.q('posts', 'post'), null, 'Restore settles an urgent report');
select public.ops_moderate('comment', pg_temp.id('comment'), 'restore'), public.ops_moderate('entry', pg_temp.id('entry'), 'restore');
select is(pg_temp.q('comments', 'comment'), null, 'also on a comment that was never hidden');
select is(pg_temp.q('entries', 'entry'), null, 'and a guestbook entry');

-- A suspended resident cannot fill the queue
insert into accounts.sanctions (user_id, kind, reason, until_day, calgary_day) values (pg_temp.u(6), 'suspend', 'x', common.calgary_day(now()) + 3, common.calgary_day(now()));
select pg_temp.me(6);
select public.talk_report(pg_temp.id('spam'), 'hate');
select is((select listed from talk.reports where post_id = pg_temp.id('spam') and reporter_id = pg_temp.u(6)), false, 'not listed while suspended');
delete from accounts.sanctions;

-- Editing lets me report again
update talk.posts set edited_at = clock_timestamp() where id = pg_temp.id('post');
select pg_temp.me(7);
select is((public.talk_post(pg_temp.id('post')) -> 'post' ->> 'i_reported')::boolean, false, 'an edited post can be reported again');

-- Listings: reasons
select pg_temp.listing('a', 2), pg_temp.listing('bare'), pg_temp.listing('b', 1), pg_temp.listing('c', 1), pg_temp.listing('d');
select pg_temp.me(2);
select throws_ok($$ select public.market_report(pg_temp.id('a'), 'I do not like it') $$, '22023', 'unknown reason', 'only the listed reasons');
select throws_ok($$ select public.market_report(pg_temp.id('a'), null) $$, '22023', 'unknown reason', 'a reason is needed');

-- One urgent report: only a qualified one hides the photos
select pg_temp.me(7);
select public.market_report(pg_temp.id('a'), 'graphic');
select is(pg_temp.l('a') ->> 'photos_hidden', 'false', 'a new resident alone does not hide listing photos');
select is((pg_temp.l('a') ->> 'i_reported')::boolean, true, 'but reported it');
select is((pg_temp.q('listings', 'a') ->> 'other_reports')::int, 1, 'and the operator sees it');
select pg_temp.me(6);
select public.market_report(pg_temp.id('a'), 'graphic');
select is(pg_temp.l('a') ->> 'photos_hidden', 'false', 'neither does an account of 6 days');
select pg_temp.me(2);
select public.market_report(pg_temp.id('b'), 'spam');
select is(pg_temp.l('b') ->> 'photos_hidden', 'false', 'nor a qualified report for spam');
select public.market_report(pg_temp.id('bare'), 'personal_info');
select is(pg_temp.l('bare') ->> 'photos_hidden', 'false', 'nothing to hide without photos');
select public.market_report(pg_temp.id('a'), 'graphic');
select is(pg_temp.l('a') ->> 'photos_hidden', 'true', 'one qualified urgent report hides the photos');
select is(pg_temp.l('a') -> 'photos', '[]'::jsonb, 'others get no photo ids');
select is((select l -> 'photos' from jsonb_array_elements(public.market_listings('calgary')) l where l ->> 'title' = 'a'), '[]'::jsonb, 'nor on Browse');
select is(pg_temp.l('a') ->> 'title', 'a', 'the listing itself stays');
select is((select hidden_at from market.listings where id = pg_temp.id('a')), null, 'and is not hidden');
select pg_temp.me(1);
select is(jsonb_array_length(pg_temp.l('a') -> 'photos'), 2, 'the seller still sees them');
select is(pg_temp.q('listings', 'a') ->> 'photos_hidden', 'true', 'the queue says so');
select is(jsonb_array_length(pg_temp.q('listings', 'a') -> 'photos'), 2, 'and shows them to the operator');

-- Kept for the operator after closing
update market.listings set status = 'closed' where id = pg_temp.id('a');
update market.listings set closed_at = now() - interval '31 days' where id = pg_temp.id('a');
select market.purge_photos();
select is((select count(*)::int from photos.files where item_id = pg_temp.id('a')), 2, 'photos under review are not purged');
update market.listings set status = 'open', closed_at = null where id = pg_temp.id('a');

-- Restore, then one report no longer hides them
select pg_temp.me(4);
select public.ops_moderate('listing', pg_temp.id('a'), 'restore');
select is(pg_temp.q('listings', 'a'), null, 'restored: out of the queue');
select pg_temp.me(3);
select is(jsonb_array_length(pg_temp.l('a') -> 'photos'), 2, 'back for everyone');
select public.market_report(pg_temp.id('a'), 'personal_info');
select is(pg_temp.l('a') ->> 'photos_hidden', 'false', 'checked photos stay after one more report');

-- Remove photos
select public.market_report(pg_temp.id('c'), 'personal_info');
select is(pg_temp.l('c') ->> 'photos_hidden', 'true', 'personal information hides them too');
select pg_temp.me(4);
select public.ops_moderate('listing', pg_temp.id('c'), 'remove_photos');
select pg_temp.me(3);
select is(pg_temp.l('c') ->> 'photos_hidden', 'false', 'removed photos leave nothing hidden');
select is((select count(*)::int from photos.files where item_id = pg_temp.id('c')), 0, 'and are gone');
select throws_ok($$ select public.ops_moderate('listing', pg_temp.id('b'), 'remove_photos') $$, '42501', null, 'only for operators');
select ok(not has_function_privilege('authenticated', 'market.remove_photos(uuid)', 'execute') and not has_function_privilege('anon', 'talk.urgent_report(text, uuid)', 'execute'), 'inner functions are not callable');

-- Three qualified reports hide a listing; a 6-day account does not count
select pg_temp.me(6); select public.market_report(pg_temp.id('d'), 'spam');
select pg_temp.me(2); select public.market_report(pg_temp.id('d'), 'spam');
select pg_temp.me(3); select public.market_report(pg_temp.id('d'), 'not_allowed');
select is((select hidden_at from market.listings where id = pg_temp.id('d')), null, 'two qualified and one young account: visible');
select pg_temp.me(5); select public.market_report(pg_temp.id('d'), 'other');
select ok((select hidden_at is not null from market.listings where id = pg_temp.id('d')), 'the third qualified hides it');

-- Daily limit
insert into market.listings (seller_id, action_id, kind, title, body, community_code, calgary_day)
select pg_temp.u(1), gen_random_uuid(), 'free', 'many', '', 'MAH', common.calgary_day(now()) from generate_series(1, 20);
select pg_temp.me(7);
select count(public.market_report(id, 'spam')) from (select id from market.listings where title = 'many' limit 19) x;
select is((select count(*)::int from market.reports where reporter_id = pg_temp.u(7)), 20, 'the 20th report of the day is fine');
select lives_ok($$ select public.market_report(pg_temp.id('a'), 'spam') $$, 'sending an old one again is not a new report');
select throws_ok($$ select public.market_report(pg_temp.id('b'), 'spam') $$, '54000', null, 'the 21st is refused');

select * from finish();
rollback;
