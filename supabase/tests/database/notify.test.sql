-- Module: notify — email notifications (requirement §14): a guestbook entry queues an email for the
-- house owner (not for their own entries); an agreed trade queues reminders the day before and one
-- hour before for both sides (only those still ahead) and two after-meeting check-ins (v2.13); an answer
-- stops that resident's check-ins; cancelling drops them; turning a kind off drops queued ones and stops
-- new ones (trade reminders include check-ins); at most 3 sent a Calgary day; the sender is
-- service-role only; failures retry, then give up; stale reminders and check-ins are skipped.
begin;
select plan(31);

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

-- Trade reminders
insert into market.listings (id, seller_id, action_id, kind, title, body, community_code, calgary_day)
values ('e0000000-0000-4000-8000-0000000002e1', 'a0000000-0000-4000-8000-0000000002a1', gen_random_uuid(), 'free', 'Moving boxes', '', 'MAH', common.calgary_day(now())),
       ('e0000000-0000-4000-8000-0000000002e2', 'a0000000-0000-4000-8000-0000000002a1', gen_random_uuid(), 'free', 'Garden pots', '', 'MAH', common.calgary_day(now()));
insert into market.trades (id, listing_id, owner_id, other_id, action_id, spot_id, meet_at, calgary_day) values
  ('f0000000-0000-4000-8000-0000000002f1', 'e0000000-0000-4000-8000-0000000002e1', 'a0000000-0000-4000-8000-0000000002a1', 'b0000000-0000-4000-8000-0000000002b1',
   gen_random_uuid(), 'cps-d8-midnapore', now() + interval '2 days', common.calgary_day(now())),
  ('f0000000-0000-4000-8000-0000000002f2', 'e0000000-0000-4000-8000-0000000002e2', 'a0000000-0000-4000-8000-0000000002a1', 'b0000000-0000-4000-8000-0000000002b1',
   gen_random_uuid(), 'cps-d8-midnapore', now() + interval '3 hours', common.calgary_day(now()));
select is((select count(*)::int from notify.outbox where kind = 'trade_reminder'), 0, 'nothing before the trade is confirmed');
update market.trades set status = 'confirmed' where id = 'f0000000-0000-4000-8000-0000000002f1';
select is((select count(*)::int from notify.outbox where ref = 'f0000000-0000-4000-8000-0000000002f1'), 0, 'nothing until the card is agreed');
update market.trades set deal_proposed_at = now(), deal_agreed_at = now() where id = 'f0000000-0000-4000-8000-0000000002f1';
select is((select count(*)::int from notify.outbox where kind = 'trade_reminder' and ref = 'f0000000-0000-4000-8000-0000000002f1'), 4, 'two reminders for each side');
select is((select min(send_after) from notify.outbox where kind = 'trade_reminder' and ref = 'f0000000-0000-4000-8000-0000000002f1'), now() + interval '1 day', 'the day before');
select is((select max(send_after) from notify.outbox where kind = 'trade_reminder' and ref = 'f0000000-0000-4000-8000-0000000002f1'), now() + interval '2 days' - interval '1 hour', 'and one hour before');
select ok((select bool_and(body like '%Calgary time%' and body like '%CPS District 8%') from notify.outbox where kind = 'trade_reminder' and ref = 'f0000000-0000-4000-8000-0000000002f1'),
  'with the Calgary time and the safe spot');
select is((select count(*)::int from notify.outbox where kind = 'trade_checkin' and ref = 'f0000000-0000-4000-8000-0000000002f1'), 4, 'and two after-meeting check-ins for each side');
update market.trades set status = 'confirmed', deal_proposed_at = now(), deal_agreed_at = now() where id = 'f0000000-0000-4000-8000-0000000002f2';
select is((select count(*)::int from notify.outbox where kind = 'trade_reminder' and ref = 'f0000000-0000-4000-8000-0000000002f2'), 2, 'a trade in 3 hours gets only the one-hour reminders');
update market.trades set status = 'cancelled', ended_at = now(), cancelled_by = 'a0000000-0000-4000-8000-0000000002a1' where id = 'f0000000-0000-4000-8000-0000000002f2';
select is((select count(*)::int from notify.outbox where ref = 'f0000000-0000-4000-8000-0000000002f2' and kind in ('trade_reminder', 'trade_checkin') and status = 'pending'),
  0, 'cancelling drops its reminders and check-ins');
select is((select string_agg(user_id::text, ',') from notify.outbox where ref = 'f0000000-0000-4000-8000-0000000002f2' and kind = 'trade_cancelled' and status = 'pending'),
  'b0000000-0000-4000-8000-0000000002b1', 'the other side gets one cancel email at once');
select ok((select bool_and(subject like '%Garden pots%' and body like '%do not need to go%') from notify.outbox where kind = 'trade_cancelled'),
  'naming the item and saying they do not need to go');
-- Answering the after-meeting question stops that resident's check-ins only.
insert into market.reviews (trade_id, author_id, subject_id, good, calgary_day)
values ('f0000000-0000-4000-8000-0000000002f1', 'a0000000-0000-4000-8000-0000000002a1', 'b0000000-0000-4000-8000-0000000002b1', true, common.calgary_day(now()));
select is((select string_agg(user_id::text || ':' || status, ',' order by user_id) from notify.outbox
           where kind = 'trade_checkin' and ref = 'f0000000-0000-4000-8000-0000000002f1' and status = 'pending'),
  'b0000000-0000-4000-8000-0000000002b1:pending,b0000000-0000-4000-8000-0000000002b1:pending', 'an answer stops that resident''s check-ins');
delete from market.reviews;

-- Settings
set local role authenticated;
select pg_temp.as_user('b0000000-0000-4000-8000-0000000002b1');
select is(public.notify_prefs(), '{"guestbook": true, "trade_reminder": true, "daily_cap": 3}'::jsonb, 'everything is on by default');
select is((public.notify_set('trade_reminder', false) ->> 'trade_reminder')::boolean, false, 'Ben turns trade reminders off');
select throws_ok($$ select public.notify_set('newsletter', true) $$, '22023', 'unknown notification', 'only known kinds');
select throws_ok($$ select public.notify_claim() $$, '42501', null, 'residents cannot run the sender');
reset role;
select is((select count(*)::int from notify.outbox where user_id = 'b0000000-0000-4000-8000-0000000002b1' and status = 'pending'), 0, 'his queued reminders and check-ins are dropped');
select is(notify.enabled('b0000000-0000-4000-8000-0000000002b1', 'trade_checkin'), false, 'check-ins follow the trade reminders setting');
set local role anon;
select set_config('request.jwt.claims', '{"role": "anon"}', true);
select throws_ok($$ select public.notify_prefs() $$, '42501', null, 'anon has no settings');
reset role;

-- The sender: only what is due, at most 3 a Calgary day
-- Make everything due (still distinct times, a few minutes back).
update notify.outbox set send_after = now() - interval '1 minute' - (send_after - now()) / 1000 where status = 'pending';
insert into notify.outbox (user_id, kind, ref, send_after, subject, body)
select 'a0000000-0000-4000-8000-0000000002a1', 'guestbook', gen_random_uuid(), now() - interval '1 minute', 'Extra ' || i, 'x' from generate_series(1, 3) i;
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

select * from finish();
rollback;
