-- Module: notify — email notifications (requirement §14): a guestbook entry queues an email for the
-- house owner (not for their own entries); a reservation that ends emails the other side once (v2.23: no
-- pickup times, reminders or check-ins); a block sends nothing; a deleted chat sends nothing; turning a kind off drops queued ones
-- and stops new ones; at most 3 sent a Calgary day; the sender is service-role only; failures retry, then
-- give up; stale reminders and legacy check-ins are skipped.
begin;
select plan(41);

delete from notify.outbox; delete from notify.prefs;
delete from market.reviews; delete from market.trades; delete from market.listings;
delete from social.guestbook;
delete from accounts.sanctions;
delete from materials.entries; delete from talk.activity;
delete from accounts.profiles where user_id <> talk.crier_id();

insert into auth.users (id, aud, role, email, created_at, updated_at) values
  ('a0000000-0000-4000-8000-0000000002a1', 'authenticated', 'authenticated', 'ann@n.local', now() - interval '20 days', now()),
  ('b0000000-0000-4000-8000-0000000002b1', 'authenticated', 'authenticated', 'ben@n.local', now() - interval '20 days', now());
insert into accounts.profiles (user_id, display_name, community_code) values
  ('a0000000-0000-4000-8000-0000000002a1', 'Ann', 'MAH'),
  ('b0000000-0000-4000-8000-0000000002b1', 'Ben', 'AUB');
insert into houses.houses (user_id) values ('a0000000-0000-4000-8000-0000000002a1'), ('b0000000-0000-4000-8000-0000000002b1') on conflict do nothing;

create or replace function pg_temp.as_user(u text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true)
$$;

-- Guestbook
insert into social.guestbook (house_id, author_id, action_id, body, calgary_day)
values (houses.house_of('a0000000-0000-4000-8000-0000000002a1'), 'b0000000-0000-4000-8000-0000000002b1', gen_random_uuid(), 'Lovely garden, see you at the rink!', common.calgary_day(now()));
select is((select count(*)::int from notify.outbox where user_id = 'a0000000-0000-4000-8000-0000000002a1' and kind = 'guestbook'), 1, 'Ann gets an email about Ben''s entry');
select is((select subject from notify.outbox where kind = 'guestbook'), 'Ben wrote in your guestbook', 'with who wrote');
insert into social.guestbook (house_id, author_id, action_id, body, calgary_day)
values (houses.house_of('a0000000-0000-4000-8000-0000000002a1'), 'a0000000-0000-4000-8000-0000000002a1', gen_random_uuid(), 'Note to self', common.calgary_day(now()));
select is((select count(*)::int from notify.outbox where kind = 'guestbook'), 1, 'not for her own entry');

-- Trade emails (v2.23): no pickup times or reminders; one email when a reservation ends, to the other side.
insert into market.listings (id, seller_id, action_id, kind, title, body, community_code, calgary_day)
values ('e0000000-0000-4000-8000-0000000002e1', 'a0000000-0000-4000-8000-0000000002a1', gen_random_uuid(), 'free', 'Moving boxes', '', 'MAH', common.calgary_day(now())),
       ('e0000000-0000-4000-8000-0000000002e2', 'a0000000-0000-4000-8000-0000000002a1', gen_random_uuid(), 'free', 'Garden pots', '', 'MAH', common.calgary_day(now()));
insert into market.trades (id, listing_id, owner_id, other_id, action_id, calgary_day) values
  ('f0000000-0000-4000-8000-0000000002f1', 'e0000000-0000-4000-8000-0000000002e1', 'a0000000-0000-4000-8000-0000000002a1', 'b0000000-0000-4000-8000-0000000002b1',
   gen_random_uuid(), common.calgary_day(now())),
  ('f0000000-0000-4000-8000-0000000002f2', 'e0000000-0000-4000-8000-0000000002e2', 'a0000000-0000-4000-8000-0000000002a1', 'b0000000-0000-4000-8000-0000000002b1',
   gen_random_uuid(), common.calgary_day(now()));
select is((select count(*)::int from notify.outbox where kind like 'trade%'), 0, 'nothing for new chats');
-- Ann (the giver) opens a reservation again.
update market.trades set released_by = 'a0000000-0000-4000-8000-0000000002a1', released_at = clock_timestamp() where id = 'f0000000-0000-4000-8000-0000000002f1';
select is((select count(*)::int from notify.outbox where kind = 'trade_cancelled' and ref = 'f0000000-0000-4000-8000-0000000002f1'
           and user_id = 'b0000000-0000-4000-8000-0000000002b1'), 1, 'the receiver gets one email when the reservation ends');
select ok((select body from notify.outbox where kind = 'trade_cancelled' and ref = 'f0000000-0000-4000-8000-0000000002f1' limit 1)
  like 'Ann cancelled the reservation.%no longer reserved for you, so you do not need to go%', 'saying who cancelled and that they need not go');
select is((select count(*)::int from notify.outbox where kind = 'trade_cancelled' and user_id = 'a0000000-0000-4000-8000-0000000002a1'), 0, 'not the one who cancelled');
-- Ann ends a reserved chat.
update market.trades set status = 'cancelled', end_reason = 'ended', ended_by = 'a0000000-0000-4000-8000-0000000002a1', ended_at = now(),
       released_by = 'a0000000-0000-4000-8000-0000000002a1', released_at = clock_timestamp()
 where id = 'f0000000-0000-4000-8000-0000000002f2';
select ok((select subject like '%Garden pots%' and body like 'Ann ended the chat.%' from notify.outbox where kind = 'trade_cancelled' and ref = 'f0000000-0000-4000-8000-0000000002f2'),
  'naming the item and who ended it');
-- A block ends a chat silently.
update market.trades set status = 'cancelled', end_reason = 'blocked', ended_at = now(), released_at = clock_timestamp()
 where id = 'f0000000-0000-4000-8000-0000000002f1';
select is((select count(*)::int from notify.outbox where kind = 'trade_cancelled' and ref = 'f0000000-0000-4000-8000-0000000002f1'), 1, 'a block sends nothing more');
select is((select count(*)::int from notify.outbox where kind in ('trade_reminder', 'trade_checkin')), 0, 'and there are never reminders or check-ins');

-- Settings
select is((select count(*)::int from notify.outbox where user_id = 'b0000000-0000-4000-8000-0000000002b1' and kind = 'trade_cancelled' and status = 'pending'), 2,
  'test setup: Ben has two trade emails queued');
set local role authenticated;
select pg_temp.as_user('b0000000-0000-4000-8000-0000000002b1');
select is(public.notify_prefs(), '{"guestbook": true, "trade_reminder": true, "daily_cap": 3}'::jsonb, 'everything is on by default');
select is((public.notify_set('trade_reminder', false) ->> 'trade_reminder')::boolean, false, 'Ben turns trade reminders off');
select throws_ok($$ select public.notify_set('newsletter', true) $$, '22023', 'unknown notification', 'only known kinds');
select throws_ok($$ select public.notify_claim() $$, '42501', null, 'residents cannot run the sender');
reset role;
select is((select count(*)::int from notify.outbox where user_id = 'b0000000-0000-4000-8000-0000000002b1' and status = 'pending'), 0, 'his queued reminders and cancel emails are dropped');
-- A chat deleted with its listing (the owner deleted their account) sends nothing it had queued.
delete from market.listings where id = 'e0000000-0000-4000-8000-0000000002e1';
select is((select count(*)::int from notify.outbox where ref = 'f0000000-0000-4000-8000-0000000002f1' and status = 'pending'), 0,
  'a deleted chat''s reminders are skipped');
select is(notify.enabled('b0000000-0000-4000-8000-0000000002b1', 'trade_checkin'), false, 'check-ins follow the trade reminders setting');
set local role anon;
select set_config('request.jwt.claims', '{"role": "anon"}', true);
select throws_ok($$ select public.notify_prefs() $$, '42501', null, 'anon has no settings');
reset role;

-- The sender: only what is due, at most 3 a Calgary day
-- Make everything due (still distinct times, a few minutes back).
update notify.outbox set send_after = now() - interval '1 minute' - (send_after - now()) / 1000 where status = 'pending';
insert into notify.outbox (user_id, kind, ref, send_after, subject, body)
select 'a0000000-0000-4000-8000-0000000002a1', 'guestbook', gen_random_uuid(), now() - interval '1 minute', 'Extra ' || i, 'x' from generate_series(1, 5) i;
set local role service_role;
create temporary table claimed on commit drop as select public.notify_claim(20) as j;
reset role;
select is((select jsonb_array_length(j) from claimed), 3, 'three emails go out for Ann today');
select is((select count(*)::int from notify.outbox where user_id = 'a0000000-0000-4000-8000-0000000002a1' and reason = 'daily cap'), 3, 'the rest wait no more: daily cap');
select ok((select bool_and(x ->> 'to' = 'ann@n.local') from claimed, jsonb_array_elements(j) x), 'to her sign-in email');
-- A failure retries later, then gives up after 3 attempts
set local role service_role;
select public.notify_done(((select j -> 0 ->> 'id' from claimed))::uuid, true);
select public.notify_done(((select j -> 1 ->> 'id' from claimed))::uuid, false, 'smtp down');
reset role;
select is((select status from notify.outbox where id = ((select j -> 0 ->> 'id' from claimed))::uuid), 'sent', 'sent');
select is((select status from notify.outbox where id = ((select j -> 1 ->> 'id' from claimed))::uuid), 'pending', 'a failure goes back to the queue');
select ok((select send_after > now() from notify.outbox where id = ((select j -> 1 ->> 'id' from claimed))::uuid), 'for a later try');
update notify.outbox set attempts = 3, status = 'sending' where id = ((select j -> 1 ->> 'id' from claimed))::uuid;
set local role service_role;
select public.notify_done(((select j -> 1 ->> 'id' from claimed))::uuid, false, 'smtp down');
reset role;
select is((select status from notify.outbox where id = ((select j -> 1 ->> 'id' from claimed))::uuid), 'failed', 'given up after 3 attempts');
-- A reminder that is hours late is skipped
insert into notify.outbox (user_id, kind, ref, send_after, subject, body)
values ('b0000000-0000-4000-8000-0000000002b1', 'trade_reminder', gen_random_uuid(), now() - interval '5 hours', 'Old', 'x');
update notify.prefs set enabled = true;
set local role service_role;
select public.notify_claim(20);
reset role;
select is((select reason from notify.outbox where subject = 'Old'), 'too late', 'a stale reminder is not sent');
insert into notify.outbox (user_id, kind, ref, send_after, subject, body)
values ('a0000000-0000-4000-8000-0000000002a1', 'trade_checkin', gen_random_uuid(), now() - interval '13 hours', 'Old check-in', 'x');
set local role service_role;
select public.notify_claim(20);
reset role;
select is((select reason from notify.outbox where subject = 'Old check-in'), 'too late', 'a check-in more than 12 hours late is not sent');

-- Unsubscribe links (requirement v2.45): no sign-in, only the token
select is((select count(distinct x ->> 'unsubscribe_token')::int from claimed, jsonb_array_elements(j) x), 1, 'every email to Ann carries the same token');
select is((select x ->> 'unsubscribe_token' from claimed, jsonb_array_elements(j) x limit 1),
  (select token::text from notify.unsubscribe where user_id = 'a0000000-0000-4000-8000-0000000002a1'), 'her own');
select isnt(notify.unsubscribe_token('a0000000-0000-4000-8000-0000000002a1'), notify.unsubscribe_token('b0000000-0000-4000-8000-0000000002b1'), 'Ben has another one');
select is(notify.pref_kind('trade_cancelled'), 'trade_reminder', 'a cancel email links to the trade setting');
select set_config('t.ann', notify.unsubscribe_token('a0000000-0000-4000-8000-0000000002a1')::text, true);
delete from notify.prefs; delete from notify.outbox;
insert into notify.outbox (user_id, kind, ref, send_after, subject, body) values
  ('a0000000-0000-4000-8000-0000000002a1', 'guestbook', gen_random_uuid(), now(), 'Queued note', 'x'),
  ('a0000000-0000-4000-8000-0000000002a1', 'trade_cancelled', gen_random_uuid(), now(), 'Queued trade', 'x');
set local role anon;
select set_config('request.jwt.claims', '{"role": "anon"}', true);
select is(public.notify_unsubscribe_info(current_setting('t.ann')::uuid), '{"guestbook": true, "trade_reminder": true}'::jsonb, 'signed out, the link shows what is on');
select is(public.notify_unsubscribe(gen_random_uuid()), null, 'an unknown link does nothing');
select throws_ok($$ select public.notify_unsubscribe(current_setting('t.ann')::uuid, 'newsletter') $$, '22023', 'unknown notification', 'only known kinds');
select throws_ok($$ select notify.set_enabled('b0000000-0000-4000-8000-0000000002b1', 'guestbook', false) $$, '42501', null, 'nobody turns emails off by user id');
select is(public.notify_unsubscribe(current_setting('t.ann')::uuid, 'guestbook'), '{"guestbook": false, "trade_reminder": true}'::jsonb, 'one kind goes off');
reset role;
select is((select array_agg(subject || ' ' || status order by subject) from notify.outbox), array['Queued note skipped', 'Queued trade pending'], 'and only its queued emails are dropped');
set local role anon;
select is(public.notify_unsubscribe(current_setting('t.ann')::uuid), '{"guestbook": false, "trade_reminder": false}'::jsonb, 'then all of them');
reset role;
select is((select count(*)::int from notify.outbox where status = 'pending'), 0, 'nothing is left to send');
select is((select count(*)::int from notify.prefs where user_id = 'b0000000-0000-4000-8000-0000000002b1'), 0, 'Ben''s settings are untouched');

select * from finish();
rollback;
