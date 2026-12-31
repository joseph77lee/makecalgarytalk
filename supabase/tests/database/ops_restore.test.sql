-- Modules: ops with talk, social, market — Restore for all five kinds, through the calls the dashboard makes
-- (requirement §12.1, §13.3, §20.1): hidden by 3 reports, back for everyone, old reports no longer count,
-- 3 new ones hide it again, and what was removed or deleted never comes back.
begin;
select plan(81);

update eras.settings set market_override = true;
delete from ops.log; delete from ops.operators; delete from accounts.sanctions; delete from verification.verified;
delete from market.trades; delete from market.listings; delete from social.guestbook;
delete from talk.reports; delete from talk.comments; delete from talk.posts; delete from materials.entries; delete from photos.files;
delete from accounts.profiles where user_id <> talk.crier_id();
create function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('a0000000-0000-4000-8000-0000000008' || lpad(n::text, 2, '0'))::uuid $$;
insert into auth.users (id, aud, role, email, created_at, updated_at)
select pg_temp.u(i), 'authenticated', 'authenticated', 'r' || i || '@rs.local', now() - interval '60 days', now() from generate_series(1, 11) i;
insert into accounts.profiles (user_id, display_name, community_code, created_at)
select pg_temp.u(i), 'Res' || i, 'MAH', now() - interval '60 days' from generate_series(1, 11) i;
-- 1 = author, 2 3 5 = first reporters, 8 9 10 = later reporters (all qualified), 4 = operator, 6 = a neighbour, 11 = house owner
insert into ops.operators values (pg_temp.u(4));
insert into materials.entries (user_id, amount, reason, ref, community_code, calgary_day)
select pg_temp.u(i), 40, 'post', gen_random_uuid(), 'MAH', common.calgary_day(now()) - 2 from unnest(array[2, 3, 5, 8, 9, 10]) i;
insert into houses.houses (id, user_id) values (gen_random_uuid(), pg_temp.u(11)) on conflict do nothing;
create function pg_temp.me(n int) returns void language sql as $$
  select set_config('request.jwt.claims', case when n = 0 then '' else json_build_object('sub', pg_temp.u(n), 'role', 'authenticated')::text end, true) $$;
create temp table v (k text primary key, id uuid default gen_random_uuid());
create function pg_temp.id(name text) returns uuid language sql as $$ select id from v where k = name $$;
create function pg_temp.house() returns uuid language sql as $$ select id from houses.houses where user_id = pg_temp.u(11) $$;

-- What user n (0 = visitor) gets of an item from the calls the app makes; null when it is not there.
create function pg_temp.seen(kind text, n int) returns jsonb language plpgsql as $$
begin
  perform pg_temp.me(n);
  case kind
    when 'post' then return (select x from jsonb_array_elements(public.talk_board()) x where x ->> 'id' = pg_temp.id('post')::text);
    when 'comment' then return (select x from jsonb_array_elements(public.talk_post(pg_temp.id('host')) -> 'comments') x where x ->> 'id' = pg_temp.id('comment')::text);
    when 'entry' then return (select x from jsonb_array_elements(public.social_house(pg_temp.house()) -> 'guestbook') x where x ->> 'id' = pg_temp.id('entry')::text);
    when 'listing' then return (select x from jsonb_array_elements(public.market_listings('calgary')) x where x ->> 'id' = pg_temp.id('listing')::text);
    else return (select x from jsonb_array_elements(public.market_house_record(pg_temp.house()) -> 'notes') x where x ->> 'id' = pg_temp.id('note')::text);
  end case;
end $$;
create function pg_temp.report(kind text, n int) returns void language plpgsql as $$
begin
  perform pg_temp.me(n);
  case kind
    when 'post' then perform public.talk_report(pg_temp.id(kind), 'spam');
    when 'comment' then perform public.talk_report_comment(pg_temp.id(kind), 'spam');
    when 'entry' then perform public.social_report_entry(pg_temp.id(kind), 'spam');
    when 'listing' then perform public.market_report(pg_temp.id(kind), 'spam');
    else perform public.market_report_note(pg_temp.id(kind), 'spam');
  end case;
end $$;
create function pg_temp.act(kind text, action text) returns void language plpgsql as $$
begin perform pg_temp.me(4); perform public.ops_moderate(kind, pg_temp.id(kind), action, ''); end $$;
create function pg_temp.queued(kind text) returns boolean language plpgsql as $$
begin perform pg_temp.me(4); return public.ops_queue()::text like '%' || pg_temp.id(kind)::text || '%'; end $$;

insert into v (k) values ('comment'), ('entry'), ('listing'), ('note'), ('sold'), ('trade');
select pg_temp.me(1);
insert into v select 'post', (public.talk_create_post(gen_random_uuid(), 'general', 'A post for the restore check') -> 'post' ->> 'id')::uuid;
insert into v select 'host', (public.talk_create_post(gen_random_uuid(), 'general', 'The post that has the comment') -> 'post' ->> 'id')::uuid;
insert into talk.comments (id, post_id, author_id, action_id, body, calgary_day) values (pg_temp.id('comment'), pg_temp.id('host'), pg_temp.u(1), gen_random_uuid(), 'A comment', common.calgary_day(now()));
insert into social.guestbook (id, house_id, author_id, action_id, body, calgary_day) values (pg_temp.id('entry'), pg_temp.house(), pg_temp.u(1), gen_random_uuid(), 'An entry', common.calgary_day(now()));
insert into market.listings (id, seller_id, action_id, kind, title, body, community_code, calgary_day)
select pg_temp.id(k), pg_temp.u(who), gen_random_uuid(), 'free', k, '', 'MAH', common.calgary_day(now()) from (values ('listing', 1), ('sold', 11)) t (k, who);
insert into market.trades (id, listing_id, owner_id, other_id, action_id, status, calgary_day)
values (pg_temp.id('trade'), pg_temp.id('sold'), pg_temp.u(11), pg_temp.u(1), gen_random_uuid(), 'completed', common.calgary_day(now()));
insert into market.reviews (id, trade_id, author_id, subject_id, good, note, note_public, calgary_day)
values (pg_temp.id('note'), pg_temp.id('trade'), pg_temp.u(1), pg_temp.u(11), true, 'Friendly and on time', true, common.calgary_day(now()));
-- A note shows once the trade is done and both sides have answered
insert into market.reviews (trade_id, author_id, subject_id, good, note, calgary_day) values (pg_temp.id('trade'), pg_temp.u(11), pg_temp.u(1), true, '', common.calgary_day(now()));
update market.listings set status = 'closed', closed_at = now(), done_at = now(), done_day = common.calgary_day(now()), done_trade_id = pg_temp.id('trade') where id = pg_temp.id('sold');

create temp table kinds (k text, o int);
insert into kinds values ('post', 1), ('comment', 2), ('entry', 3), ('listing', 4), ('note', 5);
create function pg_temp.scenario(k text) returns setof text language plpgsql as $$
declare anon_sees boolean := k <> 'note'; -- 👍 notes are for signed-in residents
begin
  return next ok(pg_temp.seen(k, 6) is not null, k || ': a neighbour sees it at first');
  perform pg_temp.report(k, 2), pg_temp.report(k, 3);
  return next ok(pg_temp.seen(k, 6) is not null, k || ': two reports hide nothing');
  perform pg_temp.report(k, 5);
  return next ok(pg_temp.seen(k, 6) is null and pg_temp.seen(k, 0) is null, k || ': the third hides it from neighbours and visitors');
  return next ok(pg_temp.queued(k), k || ': it waits for the operator');
  return next throws_ok(format('select pg_temp.me(6); select public.ops_moderate(%L, %L, ''restore'')', k, pg_temp.id(k)), '42501', null, k || ': a neighbour cannot restore it');
  perform pg_temp.act(k, 'restore');
  return next ok(not pg_temp.queued(k), k || ': restored, out of the queue');
  return next is(array[pg_temp.seen(k, 6) is not null, pg_temp.seen(k, 0) is not null, pg_temp.seen(k, 1) is not null, pg_temp.seen(k, 2) is not null],
                 array[true, anon_sees, true, true], k || ': back for neighbours, visitors, its author and its reporters');
  return next is(pg_temp.seen(k, 6) ->> 'i_reported', 'false', k || ': nobody else is told it was reported');
  perform pg_temp.report(k, 2), pg_temp.report(k, 8), pg_temp.report(k, 9);
  return next ok(pg_temp.seen(k, 6) is not null, k || ': an old reporter and two new ones do not hide it');
  perform pg_temp.report(k, 10);
  return next ok(pg_temp.seen(k, 6) is null, k || ': three new reports hide it again');
  perform pg_temp.act(k, 'restore');
  return next ok(pg_temp.seen(k, 6) is not null, k || ': and it can be restored again');
  perform pg_temp.act(k, 'remove');
  return next ok(pg_temp.seen(k, 6) is null and not pg_temp.queued(k), k || ': removed for everyone and out of the queue');
  return next throws_ok(format('select pg_temp.act(%L, ''restore'')', k), 'P0002', null, k || ': what was removed cannot be restored');
end $$;
select pg_temp.scenario(k) from kinds order by o;

-- Every operator action of the five scenarios is in the log: 2 restores and 1 removal each
select is((select count(*)::int from ops.log where action like '%.restore'), 10, 'restores are logged');
select is((select count(*)::int from ops.log where action like '%.remove'), 5, 'removals too');

-- Photos: hidden by one urgent report, back for everyone after Restore
select pg_temp.me(1);
update v set id = (public.talk_create_post(gen_random_uuid(), 'general', 'A post with photos here') -> 'post' ->> 'id')::uuid where k = 'post';
insert into photos.files (owner_id, item_kind, item_id, position) select pg_temp.u(1), 'post', pg_temp.id('post'), i from generate_series(1, 2) i;
select pg_temp.me(2);
select public.talk_report(pg_temp.id('post'), 'graphic');
select is(jsonb_array_length(pg_temp.seen('post', 6) -> 'photos'), 0, 'photos hidden after one urgent report');
select pg_temp.act('post', 'restore');
select is(jsonb_array_length(pg_temp.seen('post', 0) -> 'photos'), 2, 'back for visitors');
select is(jsonb_array_length(pg_temp.seen('post', 2) -> 'photos'), 2, 'and for the reporter, when they open it');

-- The reporter's own view: folded until Restore, then as for everyone; the report itself is remembered
create function pg_temp.fold(n int) returns text language sql as $$
  select (x ->> 'i_reported') || '/' || (x ->> 'i_folded') from pg_temp.seen('post', n) x $$;
select is(pg_temp.fold(2), 'true/false', 'restored: the reporter sees it open, the button still reads Reported');
select is(pg_temp.fold(3), 'false/false', 'a neighbour who did not report it');
select is(pg_temp.fold(0), 'false/false', 'visitors get false, never null');
select pg_temp.report('post', 2);
select is(pg_temp.fold(2), 'true/false', 'reporting the same text again changes nothing');
select pg_temp.report('post', 3);
select is(pg_temp.fold(3), 'true/true', 'a report sent after Restore folds it for that reporter');
select is(pg_temp.fold(2), 'true/false', 'and not for the earlier one');
update talk.posts set edited_at = clock_timestamp() where id = pg_temp.id('post');
select is(pg_temp.fold(3), 'false/false', 'an edit unfolds it');
select pg_temp.report('post', 2);
select is(pg_temp.fold(2), 'true/true', 'reporting the edited text folds it again');
select pg_temp.act('post', 'restore');
select is(pg_temp.fold(2), 'true/false', 'a second Restore opens it again');
select pg_temp.report('post', 8);
select pg_temp.act('post', 'remove_photos');
select is(pg_temp.fold(8), 'true/true', 'Remove photos is not Restore: it stays folded');
select is((select x ->> 'i_folded' from jsonb_array_elements(public.talk_by_authors(array[common.public_key(pg_temp.u(1))], 5)) x where x ->> 'id' = pg_temp.id('post')::text), 'true', 'a house reads the same as the board');
select * from finish();
rollback;
