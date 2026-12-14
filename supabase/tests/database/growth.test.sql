-- Module: growth — invite links (requirement §6.2, §11): one stable code per resident; the preview
-- shows the inviter's first name, community and the way to independence; a new resident claims
-- once (not their own link, not after 7 days, not after their first Talk); the inviter earns 20
-- Materials once when the friend writes their first Talk (any kind), at most 10 a Calgary month;
-- personal contribution this era; link previews (OG) with day-level public facts only.
begin;
select plan(24);

delete from growth.referrals;
delete from materials.entries; delete from talk.activity; delete from talk.comments; delete from talk.posts;
delete from accounts.sanctions;
delete from accounts.profiles where user_id <> talk.crier_id();

insert into auth.users (id, aud, role, email, created_at, updated_at) values
  ('a0000000-0000-4000-8000-0000000004a1', 'authenticated', 'authenticated', 'inv@g.local', now() - interval '60 days', now()),
  ('b0000000-0000-4000-8000-0000000004b1', 'authenticated', 'authenticated', 'new@g.local', now() - interval '1 day', now()),
  ('c0000000-0000-4000-8000-0000000004c1', 'authenticated', 'authenticated', 'old@g.local', now() - interval '30 days', now());
insert into accounts.profiles (user_id, display_name, community_code) values
  ('a0000000-0000-4000-8000-0000000004a1', 'Ann', 'MAH'),
  ('b0000000-0000-4000-8000-0000000004b1', 'Ben', 'MAH'),
  ('c0000000-0000-4000-8000-0000000004c1', 'Cy', 'AUB');

create temporary table codes on commit drop as select growth.code_of('a0000000-0000-4000-8000-0000000004a1') as ann;
grant select on codes to anon, authenticated;
create or replace function pg_temp.as_user(u text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true)
$$;

select is(char_length((select ann from codes)), 8, 'an 8-character code');
select is(growth.code_of('a0000000-0000-4000-8000-0000000004a1'), (select ann from codes), 'always the same for a resident');
select isnt(growth.code_of('b0000000-0000-4000-8000-0000000004b1'), (select ann from codes), 'different for each resident');

-- Preview without signing in
set local role anon;
select set_config('request.jwt.claims', '{"role": "anon"}', true);
select is((public.growth_invite_preview((select ann from codes)) ->> 'inviter_name'), 'Ann', 'the link shows who invites');
select is((public.growth_invite_preview(lower((select ann from codes))) ->> 'community_code'), 'MAH', 'and preselects their community (any letter case)');
select ok((public.growth_invite_preview((select ann from codes)) -> 'to_independence') is not null, 'with the way to independence');
select ok(not (public.growth_invite_preview((select ann from codes)) ?| array['user_id', 'email']), 'no ids or emails');
select is(public.growth_invite_preview('NOPE1234'), null, 'unknown codes show nothing');
select throws_ok($$ select public.growth_claim((select ann from codes)) $$, '42501', null, 'anon cannot claim');
reset role;

-- Claims
set local role authenticated;
select pg_temp.as_user('a0000000-0000-4000-8000-0000000004a1');
select is((public.growth_claim((select ann from codes)) ->> 'reason'), 'own link', 'not your own link');
select pg_temp.as_user('c0000000-0000-4000-8000-0000000004c1');
select is((public.growth_claim((select ann from codes)) ->> 'reason'), 'not new', 'not after 7 days');
select pg_temp.as_user('b0000000-0000-4000-8000-0000000004b1');
select throws_ok($$ select public.growth_claim('NOPE1234') $$, 'P0002', 'unknown invite', 'unknown codes are refused');
select is((public.growth_claim((select ann from codes)) ->> 'claimed')::boolean, true, 'Ben records Ann''s invite');
select is((public.growth_claim((select ann from codes)) ->> 'claimed')::boolean, false, 'once');
reset role;
select is((select coalesce(sum(amount), 0)::int from materials.entries where reason = 'invite'), 0, 'no reward before Ben writes');

-- Ben's first Talk rewards Ann once
set local role authenticated;
select pg_temp.as_user('b0000000-0000-4000-8000-0000000004b1');
select public.talk_create_post(gen_random_uuid(), 'general', 'Hello Mahogany, new here and happy to join!');
select public.talk_create_post(gen_random_uuid(), 'general', 'Second post about the lake path this morning.');
reset role;
select is((select sum(amount)::int from materials.entries where user_id = 'a0000000-0000-4000-8000-0000000004a1' and reason = 'invite'), 20,
  'Ann earns 20 once Ben writes, only once');
select ok((select rewarded_day is not null from growth.referrals where invitee_id = 'b0000000-0000-4000-8000-0000000004b1'), 'the referral is marked rewarded');

-- Already talking: no claim
set local role authenticated;
select pg_temp.as_user('b0000000-0000-4000-8000-0000000004b1');
reset role;
delete from growth.referrals;
set local role authenticated;
select is((public.growth_claim((select ann from codes)) ->> 'reason'), 'already talking', 'not after the first Talk');
reset role;

-- Monthly cap: at most 10 rewarded invites a Calgary month (Ben's above was not counted again:
-- his referral was cleared for the previous check).
insert into auth.users (id, aud, role, email, created_at, updated_at)
select ('e0000000-0000-4000-8000-0000000004' || lpad(i::text, 2, '0'))::uuid, 'authenticated', 'authenticated', 'f' || i || '@g.local', now(), now() from generate_series(1, 11) i;
insert into growth.referrals (invitee_id, inviter_id, calgary_day)
select ('e0000000-0000-4000-8000-0000000004' || lpad(i::text, 2, '0'))::uuid, 'a0000000-0000-4000-8000-0000000004a1', common.calgary_day(now()) from generate_series(1, 11) i;
-- Keep the daily cap out of the way: earlier grants on another day.
update materials.entries set calgary_day = calgary_day - 1 where reason = 'invite';
select growth.reward(('e0000000-0000-4000-8000-0000000004' || lpad(i::text, 2, '0'))::uuid) from generate_series(1, 5) i;
update materials.entries set calgary_day = calgary_day - 1 where reason = 'invite';
select growth.reward(('e0000000-0000-4000-8000-0000000004' || lpad(i::text, 2, '0'))::uuid) from generate_series(6, 10) i;
select is((select count(*)::int from materials.entries where user_id = 'a0000000-0000-4000-8000-0000000004a1' and reason = 'invite'
           and ref <> md5('invite:b0000000-0000-4000-8000-0000000004b1')::uuid), 10, 'ten rewarded invites this month');
update materials.entries set calgary_day = calgary_day - 1 where reason = 'invite';
select growth.reward('e0000000-0000-4000-8000-000000000411');
select is((select count(*)::int from materials.entries where user_id = 'a0000000-0000-4000-8000-0000000004a1' and reason = 'invite'
           and ref <> md5('invite:b0000000-0000-4000-8000-0000000004b1')::uuid), 10, 'the 11th in a month earns nothing');

-- My contribution
set local role authenticated;
select pg_temp.as_user('a0000000-0000-4000-8000-0000000004a1');
select is((public.growth_me() ->> 'code'), (select ann from codes), 'my code');
select is((public.growth_me() ->> 'invited')::int, 11, 'counts my invites');
reset role;

-- Link previews
set local role anon;
select set_config('request.jwt.claims', '{"role": "anon"}', true);
select ok((public.growth_og('community', 'mah') ->> 'title') like 'Mahogany%', 'a community preview');
select is(public.growth_og('post', 'not-a-uuid'), null, 'bad ids preview nothing');
reset role;

select * from finish();
rollback;
