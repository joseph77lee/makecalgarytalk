-- Moderation part 2 (requirement v2.7 §12.1): comments and guestbook entries can be reported and
-- are hidden at 3 qualified reports (unqualified reports do not count, own items cannot be
-- reported); the operator restores or removes them (Materials revoked); sanctions in force are
-- listed and can be lifted; a banned resident's house fades over 30 Calgary days and comes back
-- when the ban is lifted; a suspension leaves the house alone.
begin;
select plan(25);

delete from ops.log; delete from ops.operators; delete from accounts.sanctions;
delete from social.guestbook_reports; delete from social.guestbook;
delete from talk.comment_reports; delete from talk.reports; delete from talk.comments; delete from talk.posts;
delete from materials.entries; delete from talk.activity;
delete from accounts.profiles where user_id <> talk.crier_id();

insert into auth.users (id, aud, role, email, created_at, updated_at)
select ('a0000000-0000-4000-8000-00000000030' || i)::uuid, 'authenticated', 'authenticated', 'm' || i || '@m.local', now() - interval '60 days', now()
from generate_series(1, 6) i;
insert into accounts.profiles (user_id, display_name, community_code, created_at)
select ('a0000000-0000-4000-8000-00000000030' || i)::uuid, 'Res' || i, 'MAH', now() - interval '60 days' from generate_series(1, 6) i;
-- 1 = operator; 2 = writer; 3, 4, 5 = established reporters; 6 = new-ish (not established)
insert into ops.operators values ('a0000000-0000-4000-8000-000000000301');
insert into materials.entries (user_id, amount, reason, ref, community_code, calgary_day)
select ('a0000000-0000-4000-8000-00000000030' || i)::uuid, 40, 'post', gen_random_uuid(), 'MAH', common.calgary_day(now()) - 2 from generate_series(3, 5) i;
insert into houses.houses (user_id) select ('a0000000-0000-4000-8000-00000000030' || i)::uuid from generate_series(1, 6) i on conflict do nothing;

create or replace function pg_temp.as_user(n integer) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', 'a0000000-0000-4000-8000-00000000030' || n, 'role', 'authenticated')::text, true)
$$;
create temporary table ids (k text primary key, v uuid) on commit drop;
grant all on ids to authenticated;
insert into ids values ('house3', houses.house_of('a0000000-0000-4000-8000-000000000303'));

-- Res2 comments on a post and writes in Res3's guestbook
set local role authenticated;
select pg_temp.as_user(2);
select public.talk_create_post(gen_random_uuid(), 'general', 'Anyone seen the new library hours?');
reset role;
insert into ids select 'post', id from talk.posts limit 1;
set local role authenticated;
select pg_temp.as_user(2);
select public.talk_add_comment(gen_random_uuid(), (select v from ids where k = 'post'), 'Visit my site for cheap pills and more');
select public.social_guestbook_write(gen_random_uuid(), (select v from ids where k = 'house3'), 'Click my link for free money today');
reset role;
insert into ids select 'comment', id from talk.comments limit 1;
insert into ids select 'entry', id from social.guestbook limit 1;
select is((select coalesce(sum(amount), 0)::int from materials.entries where user_id = 'a0000000-0000-4000-8000-000000000302' and reason = 'comment'), 1, 'the comment earned 1');

-- Reports on the comment
set local role authenticated;
select pg_temp.as_user(2);
select throws_ok($$ select public.talk_report_comment((select v from ids where k = 'comment'), 'spam') $$, '22023', 'you cannot report your own comment', 'not your own');
select pg_temp.as_user(3);
select throws_ok($$ select public.talk_report_comment((select v from ids where k = 'comment'), 'boring') $$, '22023', 'unknown reason', 'known reasons only');
select is((public.talk_report_comment((select v from ids where k = 'comment'), 'spam') ->> 'reported')::boolean, true, 'Res3 reports the comment');
select pg_temp.as_user(6);
select public.talk_report_comment((select v from ids where k = 'comment'), 'spam');
select pg_temp.as_user(4);
select public.talk_report_comment((select v from ids where k = 'comment'), 'spam');
reset role;
select is((select hidden_at from talk.comments where id = (select v from ids where k = 'comment')), null, 'an unqualified report does not count (2 qualified)');
set local role authenticated;
select pg_temp.as_user(5);
select public.talk_report_comment((select v from ids where k = 'comment'), 'spam');
reset role;
select ok((select hidden_at is not null and removed_at is not null from talk.comments where id = (select v from ids where k = 'comment')), 'the third qualified report hides it');
select is((select (talk.post_json(p, null) ->> 'comment_count')::int from talk.posts p where p.id = (select v from ids where k = 'post')), 0, 'off the post at once');

-- Reports on the guestbook entry
set local role authenticated;
select pg_temp.as_user(3);
select public.social_report_entry((select v from ids where k = 'entry'), 'spam');
select pg_temp.as_user(4);
select public.social_report_entry((select v from ids where k = 'entry'), 'spam');
select pg_temp.as_user(5);
select public.social_report_entry((select v from ids where k = 'entry'), 'spam');
select pg_temp.as_user(2);
select throws_ok($$ select public.social_report_entry((select v from ids where k = 'entry'), 'spam') $$, 'P0002', 'entry not found', 'a hidden entry cannot be reported again');
reset role;
select ok((select hidden_at is not null from social.guestbook where id = (select v from ids where k = 'entry')), 'the entry is hidden after 3 qualified reports');

-- The operator's queue and actions
set local role authenticated;
select pg_temp.as_user(1);
select is(jsonb_array_length(public.ops_queue() -> 'comments'), 1, 'the comment waits in the queue');
select is(jsonb_array_length(public.ops_queue() -> 'entries'), 1, 'and the entry');
select is(jsonb_array_length(public.ops_moderate('comment', (select v from ids where k = 'comment'), 'restore') -> 'comments'), 0, 'the comment is restored');
reset role;
select is((select removed_at from talk.comments where id = (select v from ids where k = 'comment')), null, 'back on the post');
set local role authenticated;
select pg_temp.as_user(1);
select public.ops_moderate('comment', (select v from ids where k = 'comment'), 'remove');
select public.ops_moderate('entry', (select v from ids where k = 'entry'), 'remove');
reset role;
select is((select coalesce(sum(amount), 0)::int from materials.entries where user_id = 'a0000000-0000-4000-8000-000000000302' and reason in ('comment', 'guestbook')), 0,
  'removing them revokes the writer''s Materials');
select is((select coalesce(sum(amount), 0)::int from materials.entries where user_id = 'a0000000-0000-4000-8000-000000000303' and reason = 'guestbook'), 0,
  'and the house owner''s guestbook Materials');
select ok((select removed_at is not null and hidden_at is null from social.guestbook where id = (select v from ids where k = 'entry')), 'the entry stays gone');

-- Sanctions by comment, listing and lifting
set local role authenticated;
select pg_temp.as_user(1);
select is((public.ops_sanction('comment', (select v from ids where k = 'comment'), 'suspend', 'Spam', 5) ->> 'author_name'), 'Res2', 'suspended by the comment');
select is(jsonb_array_length(public.ops_sanctions()), 1, 'one sanction in force');
select is((select (h ->> 'fade')::numeric from jsonb_array_elements(public.houses_settlement()) h where h ->> 'owner_name' = 'Res2'), 0::numeric,
  'a suspension leaves the house alone');
select is(jsonb_array_length(public.ops_lift(((public.ops_sanctions() -> 0 ->> 'id'))::uuid)), 0, 'lifted');
select pg_temp.as_user(2);
select is((public.accounts_standing() ->> 'blocked')::boolean, false, 'Res2 can write again');
select pg_temp.as_user(1);
select public.ops_sanction('entry', (select v from ids where k = 'entry'), 'ban', 'Spam again');
reset role;
-- Banned 15 days ago: half faded; 30 days: gone; lifted: back
update accounts.sanctions set calgary_day = common.calgary_day(now()) - 14 where kind = 'ban';
set local role authenticated;
select pg_temp.as_user(1);
select is((select (h ->> 'fade')::numeric from jsonb_array_elements(public.houses_settlement()) h where h ->> 'owner_name' = 'Res2'), 0.5, 'half faded after 15 Calgary days');
reset role;
update accounts.sanctions set calgary_day = common.calgary_day(now()) - 40 where kind = 'ban';
set local role authenticated;
select is((select (h ->> 'fade')::numeric from jsonb_array_elements(public.houses_settlement()) h where h ->> 'owner_name' = 'Res2'), 1::numeric,
  'gone after 30 days (still listed, so no other house moves)');
select public.ops_lift(((public.ops_sanctions() -> 0 ->> 'id'))::uuid);
select is((select (h ->> 'fade')::numeric from jsonb_array_elements(public.houses_settlement()) h where h ->> 'owner_name' = 'Res2'), 0::numeric, 'lifting the ban brings it back');
reset role;
select ok((select count(*) from ops.log where action = 'sanction.lift') = 2, 'lifts are logged');

select * from finish();
rollback;
