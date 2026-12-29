-- Module: market — listing photos (requirement v2.34 §13.3): who may add them, how many, whose they
-- are, who sees them, and when they are deleted.
begin;
select plan(36);

delete from market.note_reports; delete from market.reports; delete from market.watchers; delete from market.no_shows;
update market.listings set reserved_trade_id = null, done_trade_id = null;
delete from market.reviews; delete from market.trades; delete from market.listings; delete from market.adults;
delete from market.photos; delete from market.photo_trash; delete from verification.verified;
update eras.settings set market_override = true;

insert into auth.users (id, aud, role, email, created_at, updated_at) values
  ('a1000000-0000-4000-8000-0000000000a1', 'authenticated', 'authenticated', 'ann@ph.local', now() - interval '30 days', now()),
  ('b1000000-0000-4000-8000-0000000000b1', 'authenticated', 'authenticated', 'ben@ph.local', now() - interval '30 days', now()),
  ('c1000000-0000-4000-8000-0000000000c1', 'authenticated', 'authenticated', 'cy@ph.local', now() - interval '30 days', now());
insert into accounts.profiles (user_id, display_name, community_code) values
  ('a1000000-0000-4000-8000-0000000000a1', 'Annph', 'MAH'), ('b1000000-0000-4000-8000-0000000000b1', 'Benph', 'MAH'),
  ('c1000000-0000-4000-8000-0000000000c1', 'Cyph', 'MAH');
insert into verification.verified (user_id, community_code, calgary_day)
select user_id, community_code, common.calgary_day(now()) from accounts.profiles where display_name in ('Annph', 'Benph');
insert into market.adults (user_id, wording_version) select user_id, 'v1' from accounts.profiles where display_name in ('Annph', 'Benph', 'Cyph');

create function pg_temp.as_user(u text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true) $$;
create function pg_temp.ann() returns void language sql as $$ select pg_temp.as_user('a1000000-0000-4000-8000-0000000000a1') $$;
create function pg_temp.ben() returns void language sql as $$ select pg_temp.as_user('b1000000-0000-4000-8000-0000000000b1') $$;
-- n uploaded photos of the signed-in resident.
create function pg_temp.pics(n int) returns uuid[] language plpgsql as $$
declare ids uuid[] := '{}'; p uuid;
begin
  for i in 1..n loop p := public.market_photo_begin(); perform public.market_photo_ready(p); ids := ids || p; end loop;
  return ids;
end $$;
create function pg_temp.post(title text, ids uuid[]) returns uuid language sql as $$
  select (public.market_create_listing(gen_random_uuid(), 'free', title, 'x', null, 'home', true, false, ids) -> 'listing' ->> 'id')::uuid $$;
create temp table v (k text primary key, id uuid, ids uuid[]);

-- Who may add photos
select set_config('request.jwt.claims', '', true);
select throws_ok('select public.market_photo_begin()', '42501', null, 'a visitor cannot add a photo');
select pg_temp.as_user('c1000000-0000-4000-8000-0000000000c1');
select throws_ok('select public.market_photo_begin()', '42501', null, 'an unverified resident cannot add a photo');
select ok(not has_function_privilege('anon', 'public.market_photo_begin()', 'execute'), 'anon has no upload function');
select ok(not has_function_privilege('authenticated', 'public.market_photo_ready(uuid)', 'execute'), 'a resident cannot mark a file as checked');
select ok(not has_function_privilege('authenticated', 'public.market_photo_trash(integer)', 'execute'), 'a resident cannot read the delete queue');
select ok(not has_function_privilege('authenticated', 'public.market_photo_trashed(uuid[])', 'execute'), 'a resident cannot empty the delete queue');

-- Attaching
select pg_temp.ann();
insert into v select 'four', null, pg_temp.pics(4);
update v set id = pg_temp.post('Four photos', array[ids[3], ids[1], ids[2], ids[4]]) where k = 'four';
select is((public.market_listing((select id from v where k = 'four')) -> 'listing' -> 'photos'),
  (select to_jsonb(array[ids[3], ids[1], ids[2], ids[4]]) from v where k = 'four'), 'four photos, in the order given');
select is(jsonb_array_length((select l -> 'photos' from jsonb_array_elements(public.market_listings('calgary')) l where l ->> 'title' = 'Four photos')), 4, 'Browse has them');
insert into v select 'none', pg_temp.post('No photos', '{}'), '{}';
select is((public.market_listing((select id from v where k = 'none')) -> 'listing' -> 'photos'), '[]'::jsonb, 'photos are optional');
select lives_ok($$ select public.market_create_listing(gen_random_uuid(), 'free', 'Older app', 'x') $$, 'a call without photos still works');
select throws_ok($$ select pg_temp.post('Five photos', pg_temp.pics(5)) $$, '22023', 'a listing has at most 4 photos', 'five photos are refused');
select throws_ok($$ select pg_temp.post('Used twice', (select ids[1:1] from v where k = 'four')) $$, '22023', null, 'a photo of another listing cannot be used again');
select throws_ok($$ select pg_temp.post('Same twice', (select array[p[1], p[1]] from pg_temp.pics(1) p)) $$, '22023', null, 'the same photo twice is refused');
select throws_ok($$ select pg_temp.post('Not stored', array[public.market_photo_begin()]) $$, '22023', null, 'a photo that was never stored is refused');
select throws_ok($$ select pg_temp.post('Unknown', array[gen_random_uuid()]) $$, '22023', null, 'an unknown photo is refused');
insert into v select 'loose', null, pg_temp.pics(1);
select pg_temp.ben();
select throws_ok($$ select pg_temp.post('Not mine', (select ids from v where k = 'loose')) $$, '22023', null, 'someone else''s photo is refused');
select is((select count(*)::int from market.listings where title = 'Not mine'), 0, 'and no listing is left behind');

-- Daily limit
insert into market.photos (owner_id) select 'b1000000-0000-4000-8000-0000000000b1' from generate_series(1, 59);
select lives_ok('select public.market_photo_begin()', 'the 60th photo in a day is fine');
select throws_ok('select public.market_photo_begin()', '54000', null, 'the 61st is refused');
update market.photos set created_at = now() - interval '25 hours' where owner_id = 'b1000000-0000-4000-8000-0000000000b1';
select lives_ok('select public.market_photo_begin()', 'and a day later there is room again');

-- Hidden and moderated listings
select pg_temp.ben();
update market.listings set hidden_at = now() where id = (select id from v where k = 'four');
select throws_ok($$ select public.market_listing((select id from v where k = 'four')) $$, 'P0002', null, 'a hidden listing shows nobody else its photos');
select is((select jsonb_array_length(q -> 'photos') from jsonb_array_elements(market.moderation_queue()) q where q ->> 'id' = (select id::text from v where k = 'four')), 4, 'the operator sees them in the queue');

-- Deleting
select market.purge_photos();
select is((select count(*)::int from market.photos where owner_id = 'b1000000-0000-4000-8000-0000000000b1' and created_at < now() - interval '24 hours'), 0, 'photos never posted go after a day');
select ok(exists (select 1 from market.photos where id = (select ids[1] from v where k = 'loose')), 'a photo added today stays');
update market.listings set status = 'closed' where id = (select id from v where k = 'four');
select ok((select closed_at is not null from market.listings where id = (select id from v where k = 'four')), 'closing is dated');
update market.listings set closed_at = now() - interval '31 days' where id = (select id from v where k = 'four');
select market.purge_photos();
select is((select count(*)::int from market.photos where listing_id = (select id from v where k = 'four')), 4, 'a hidden listing keeps its photos for the operator');
update market.listings set hidden_at = null, closed_at = now() - interval '29 days' where id = (select id from v where k = 'four');
select market.purge_photos();
select is((select count(*)::int from market.photos where listing_id = (select id from v where k = 'four')), 4, '29 days after closing they are still there');
update market.listings set closed_at = now() - interval '31 days' where id = (select id from v where k = 'four');
insert into market.reports (listing_id, reporter_id, reason, qualified, calgary_day) select id, 'b1000000-0000-4000-8000-0000000000b1', 'x', true, common.calgary_day(now()) from v where k = 'four';
select market.purge_photos();
select is((select count(*)::int from market.photos where listing_id = (select id from v where k = 'four')), 4, 'a reported listing keeps them');
update market.reports set qualified = false;
delete from market.photo_trash;
select market.purge_photos();
select is((select count(*)::int from market.photos where listing_id = (select id from v where k = 'four')), 0, '31 days after closing they are gone');
select ok((select ids from v where k = 'four') <@ public.market_photo_trash(100), 'and their files are queued for deletion');
select public.market_photo_trashed((select ids[1:1] from v where k = 'four'));
select is(cardinality(public.market_photo_trash(100)), 3, 'a deleted file leaves the queue');

-- Removed by the team; deleted account
select pg_temp.ann();
insert into v select 'bad', null, pg_temp.pics(2);
update v set id = pg_temp.post('Bad photos', ids) where k = 'bad';
select market.remove_listing((select id from v where k = 'bad'));
select ok((select ids from v where k = 'bad') <@ public.market_photo_trash(100), 'removing a listing deletes its photos at once');
insert into v select 'left', null, pg_temp.pics(2);
update v set id = pg_temp.post('Ann leaves', ids) where k = 'left';
select is(jsonb_array_length((select l -> 'photos' from jsonb_array_elements(public.accounts_export() -> 'market_listings') l where l ->> 'title' = 'Ann leaves')), 2, 'the data export names them');
delete from auth.users where id = 'a1000000-0000-4000-8000-0000000000a1';
select ok((select ids from v where k = 'left') <@ public.market_photo_trash(100), 'deleting the account deletes its photos');
select is((select count(*)::int from market.photos where owner_id = 'a1000000-0000-4000-8000-0000000000a1'), 0, 'and no row is left');
-- A listing that opens again is not on the 30-day clock.
update market.listings set status = 'open' where title = 'nothing';
select is((select count(*)::int from market.listings where status = 'open' and closed_at is not null), 0, 'open listings have no closing date');

select * from finish();
rollback;
