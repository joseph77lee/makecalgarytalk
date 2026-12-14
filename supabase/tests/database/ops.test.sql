-- Module: ops — the admin screen (requirement §20, §12.1): operators only; the reports queue with
-- restore/remove for posts and listings (Materials revoked on removal); warn/suspend/ban by item
-- (suspension blocks writing until its Calgary day, ban for good, notices shown once); the market
-- switch; question import and scheduling; Calgary Today by the Town Crier (source link required,
-- no Facebook); notices; the building catalogue (inactive buildings leave future votes); metrics;
-- the day-level analytics counter; every action logged.
begin;
select plan(52);

delete from ops.log; delete from ops.events; delete from ops.operators;
delete from accounts.sanctions;
delete from market.reports; delete from market.trades; delete from market.listings; delete from market.adults;
delete from talk.reports; delete from talk.reactions; delete from talk.comments; delete from talk.posts; delete from talk.notices;
delete from questions.schedule;
delete from eras.seen; delete from eras.museum; delete from eras.reached;
update eras.settings set market_override = null;
delete from materials.entries; delete from talk.activity;
delete from accounts.profiles where user_id <> talk.crier_id();

insert into auth.users (id, aud, role, email, created_at, updated_at) values
  ('a0000000-0000-4000-8000-0000000001a1', 'authenticated', 'authenticated', 'op@o.local', now() - interval '60 days', now()),
  ('b0000000-0000-4000-8000-0000000001b1', 'authenticated', 'authenticated', 'bo@o.local', now() - interval '60 days', now()),
  ('c0000000-0000-4000-8000-0000000001c1', 'authenticated', 'authenticated', 'cy@o.local', now() - interval '60 days', now());
insert into accounts.profiles (user_id, display_name, community_code, created_at) values
  ('a0000000-0000-4000-8000-0000000001a1', 'Opal', 'MAH', now() - interval '60 days'),
  ('b0000000-0000-4000-8000-0000000001b1', 'Bo', 'AUB', now() - interval '60 days'),
  ('c0000000-0000-4000-8000-0000000001c1', 'Cy', 'MAH', now() - interval '60 days');
insert into ops.operators (user_id) values ('a0000000-0000-4000-8000-0000000001a1');

create temporary table ids (k text primary key, v uuid) on commit drop;
grant all on ids to authenticated;
create or replace function pg_temp.as_user(u text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true)
$$;

-- The Town Crier is a system account, not a resident
select ok(exists (select 1 from accounts.profiles where user_id = talk.crier_id() and display_name = 'Town Crier'), 'the Town Crier account exists');
select is(public.accounts_resident_count(), 3, 'the Town Crier is not counted as a resident');

-- Only operators
set local role anon;
select set_config('request.jwt.claims', '{"role": "anon"}', true);
select is((public.ops_me() ->> 'operator')::boolean, false, 'anon is not an operator');
select throws_ok($$ select public.ops_queue() $$, '42501', null, 'anon cannot read the queue');
reset role;
set local role authenticated;
select pg_temp.as_user('b0000000-0000-4000-8000-0000000001b1');
select is((public.ops_me() ->> 'operator')::boolean, false, 'Bo is not an operator');
select throws_ok($$ select public.ops_queue() $$, '42501', 'operators only', 'residents cannot read the queue');
select throws_ok($$ select public.ops_market('on') $$, '42501', 'operators only', 'residents cannot flip the market switch');
select throws_ok($$ select public.ops_metrics() $$, '42501', 'operators only', 'or read metrics');
-- Bo writes a post that gets reported
select public.talk_create_post('e0000000-0000-4000-8000-0000000000f1', 'general', 'Buy cheap watches at my link, best deals in town!');
reset role;
insert into ids select 'spam', id from talk.posts where body like 'Buy cheap%';
-- Three qualified reports (established residents) hide it
insert into talk.reports (post_id, reporter_id, reason, qualified, calgary_day)
select (select v from ids where k = 'spam'), u, 'spam', true, common.calgary_day(now())
from unnest(array['a0000000-0000-4000-8000-0000000001a1', 'c0000000-0000-4000-8000-0000000001c1']::uuid[]) u;
update talk.posts set hidden_at = now() where id = (select v from ids where k = 'spam');

set local role authenticated;
select pg_temp.as_user('a0000000-0000-4000-8000-0000000001a1');
select is((public.ops_me() ->> 'operator')::boolean, true, 'Opal is an operator');
select is(jsonb_array_length(public.ops_queue() -> 'posts'), 1, 'the hidden post is in the queue');
select is((public.ops_queue() -> 'posts' -> 0 ->> 'reports')::int, 2, 'with its qualified reports');
select is((public.ops_queue() -> 'posts' -> 0 -> 'reasons'), '["spam"]'::jsonb, 'and their reasons');
select ok(not (public.ops_queue() -> 'posts' -> 0 ? 'author_id'), 'the queue shows the author''s name and key, not their user id');

-- Restore puts it back and its reports stop counting
select is(jsonb_array_length(public.ops_moderate('post', (select v from ids where k = 'spam'), 'restore') -> 'posts'), 0, 'restored: out of the queue');
reset role;
select is((select hidden_at from talk.posts where id = (select v from ids where k = 'spam')), null, 'visible again');
-- Hidden again; this time removed, with its Materials revoked
update talk.posts set hidden_at = now() where id = (select v from ids where k = 'spam');
select is((select coalesce(sum(amount), 0)::int from materials.entries where user_id = 'b0000000-0000-4000-8000-0000000001b1'), 3, 'Bo had earned 3 for the post');
set local role authenticated;
select public.ops_moderate('post', (select v from ids where k = 'spam'), 'remove');
reset role;
select ok((select removed_at from talk.posts where id = (select v from ids where k = 'spam')) is not null, 'removed');
select is((select coalesce(sum(amount), 0)::int from materials.entries where user_id = 'b0000000-0000-4000-8000-0000000001b1'), 0, 'and its Materials revoked');
select throws_ok($$ select public.ops_moderate('post', gen_random_uuid(), 'dance') $$, '22023', 'unknown moderation action', 'only restore or remove');

-- Sanctions by item: warn, then suspend
set local role authenticated;
select pg_temp.as_user('a0000000-0000-4000-8000-0000000001a1');
select is((public.ops_sanction('post', (select v from ids where k = 'spam'), 'warn', 'Spam links') ->> 'author_name'), 'Bo', 'Bo is warned');
select throws_ok($$ select public.ops_sanction('post', (select v from ids where k = 'spam'), 'suspend', 'Spam again', 0) $$,
  '22023', 'a suspension is 1 to 365 days', 'a suspension needs 1 to 365 days');
select public.ops_sanction('post', (select v from ids where k = 'spam'), 'suspend', 'Spam again', 3);
select pg_temp.as_user('b0000000-0000-4000-8000-0000000001b1');
select is((public.accounts_standing() ->> 'blocked')::boolean, true, 'Bo is blocked');
select is((public.accounts_standing() ->> 'until_day')::date, common.calgary_day(now()) + 3, 'until three Calgary days from today');
select throws_ok($$ select public.talk_create_post(gen_random_uuid(), 'general', 'Hello again everyone in Auburn Bay') $$,
  '42501', null, 'a suspended account cannot post');
select throws_ok($$ select public.talk_add_comment(gen_random_uuid(), gen_random_uuid(), 'hi there') $$, '42501', null, 'or comment');
select is((public.accounts_standing() -> 'notice' ->> 'kind'), 'suspend', 'the newest notice is the suspension');
select is((public.accounts_ack_notice(((public.accounts_standing() -> 'notice' ->> 'id'))::uuid) -> 'notice' ->> 'kind'), 'warn', 'acknowledged: the warning is next');
reset role;
-- The suspension ends on its day
update accounts.sanctions set until_day = common.calgary_day(now()) where kind = 'suspend';
set local role authenticated;
select pg_temp.as_user('b0000000-0000-4000-8000-0000000001b1');
select is((public.accounts_standing() ->> 'blocked')::boolean, false, 'a suspension is over on its last Calgary day');
select pg_temp.as_user('a0000000-0000-4000-8000-0000000001a1');
select public.ops_sanction('post', (select v from ids where k = 'spam'), 'ban', 'Repeated spam');
select pg_temp.as_user('b0000000-0000-4000-8000-0000000001b1');
select throws_ok($$ select public.talk_create_post(gen_random_uuid(), 'general', 'Hello again everyone in Auburn Bay') $$,
  '42501', 'this account can no longer post', 'a ban blocks writing for good');
reset role;

-- Market switch
set local role authenticated;
select pg_temp.as_user('a0000000-0000-4000-8000-0000000001a1');
select is((public.ops_market() ->> 'mode'), 'auto', 'the switch follows the default');
select is((public.ops_market() ->> 'open')::boolean, false, 'closed before the Railway Era');
select is((public.ops_market('on') ->> 'open')::boolean, true, 'the operator opens it early');
select is((public.ops_market('auto') ->> 'open')::boolean, false, 'and back to the default');
select throws_ok($$ select public.ops_market('maybe') $$, '22023', 'mode is auto, on or off', 'only auto, on or off');

-- Questions: import with days, re-import without duplicates, schedule and unschedule
select is((public.ops_import_questions(jsonb_build_array(
  jsonb_build_object('prompt', 'Which Calgary bakery makes the best butter tarts?', 'season', 'any', 'category', 'food', 'day', common.calgary_day(now()) + 1),
  jsonb_build_object('prompt', 'Where do you go sledding in your community?', 'season', 'winter')
)) ->> 'added')::int, 2, 'two reviewed questions imported');
select is((public.ops_import_questions(jsonb_build_array(jsonb_build_object('prompt', 'Which Calgary bakery makes the best butter tarts?'))) ->> 'added')::int,
  0, 'the same wording is not added twice');
select is((select x ->> 'prompt' from jsonb_array_elements(public.ops_questions(3) -> 'upcoming') x where (x ->> 'day')::date = common.calgary_day(now()) + 1),
  'Which Calgary bakery makes the best butter tarts?', 'tomorrow runs the scheduled question');
select throws_ok($$ select public.ops_import_questions(jsonb_build_array(jsonb_build_object('prompt', 'Too late?', 'day', common.calgary_day(now()) - 1))) $$,
  '22023', null, 'no scheduling in the past');
select throws_ok($$ select public.ops_import_questions('[]'::jsonb) $$, '22023', 'import 1 to 100 questions at a time', 'an empty import is refused');
select is((select (x ->> 'scheduled')::boolean from jsonb_array_elements(public.ops_schedule_question(common.calgary_day(now()) + 1, null) -> 'upcoming') x
           where (x ->> 'day')::date = common.calgary_day(now()) + 1), false, 'unscheduled: back to the rotation');

-- Calgary Today
select throws_ok($$ select public.ops_post_today('Road closures downtown this weekend for the parade.', 'https://www.facebook.com/groups/yyc/posts/1') $$,
  '22023', 'never copy Facebook group posts; link the public source instead', 'no Facebook links');
select throws_ok($$ select public.ops_post_today('Road closures downtown this weekend for the parade.', '') $$,
  '22023', 'add the public source (an https link)', 'a source link is required');
select ok((public.ops_post_today('Road closures downtown this weekend for the parade.', 'https://newsroom.calgary.ca/road-closures') ->> 'post_id') is not null, 'Calgary Today posted');
reset role;
select is((select talk.post_json(p, null) ->> 'crier' from talk.posts p where p.source_url is not null), 'true', 'by the Town Crier');
select is((select community_code from talk.posts p where p.source_url is not null), 'CALGARY', 'Calgary-wide');

-- Notices
set local role authenticated;
select pg_temp.as_user('a0000000-0000-4000-8000-0000000001a1');
select ok((public.ops_post_notice('The market opens this Saturday.') ->> 'notice_id') is not null, 'a notice on the board');
reset role;
insert into ids select 'notice', id from talk.notices limit 1;
set local role authenticated;
select is((public.ops_remove_notice((select v from ids where k = 'notice')) ->> 'removed')::boolean, true, 'and taken down');

-- Catalogue: an inactive building leaves future votes
select is((select (x ->> 'active')::boolean from jsonb_array_elements(public.ops_catalogue_update('well', 'Town well', 200, false)) x where x ->> 'key' = 'well'),
  false, 'the well is out of future votes');
reset role;
select ok(not exists (select 1 from construction.options_for('settlement', null, null, 0) o, jsonb_array_elements(o.options) x where x ->> 'key' = 'well'),
  'and never offered');

-- Analytics counter and metrics
set local role anon;
select set_config('request.jwt.claims', '{"role": "anon"}', true);
select public.ops_track('visit');
select public.ops_track('visit');
select throws_ok($$ select public.ops_track('click') $$, '22023', 'unknown event', 'only known events');
reset role;
set local role authenticated;
select pg_temp.as_user('a0000000-0000-4000-8000-0000000001a1');
select is((public.ops_metrics(3) -> 'days' -> 0 ->> 'visits')::int, 2, 'visits counted by day');
reset role;
select ok((select count(*) from ops.log) >= 10, 'every operator action is logged');

select * from finish();
rollback;
