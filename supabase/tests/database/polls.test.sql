-- Module: polls — asking (writers, limits, one a day, idempotent), voting once while open,
-- results hidden until I vote, closing after 7 Calgary days, removal, no Materials.
begin;
select plan(19);

delete from polls.votes; delete from polls.polls; delete from materials.entries; delete from accounts.profiles;
insert into auth.users (id, aud, role, email, created_at, updated_at) values
  ('a0000000-0000-4000-8000-00000000aa01', 'authenticated', 'authenticated', 'ann@p.local', now() - interval '10 days', now()),
  ('b0000000-0000-4000-8000-00000000bb01', 'authenticated', 'authenticated', 'ben@p.local', now() - interval '10 days', now());
insert into accounts.profiles (user_id, display_name, community_code) values
  ('a0000000-0000-4000-8000-00000000aa01', 'Ann', 'MAH'),
  ('b0000000-0000-4000-8000-00000000bb01', 'Ben', 'AUB');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "a0000000-0000-4000-8000-00000000aa01", "role": "authenticated"}', true);
select throws_ok($$ select public.polls_create(gen_random_uuid(), 'Hi?', array['a', 'b']) $$, '22023', 'a poll question is 5 to 120 characters', 'too short a question');
select throws_ok($$ select public.polls_create(gen_random_uuid(), 'Best rink in town?', array['Only one']) $$, '22023', 'a poll has 2 to 4 answers', 'one answer is not a poll');
select throws_ok($$ select public.polls_create(gen_random_uuid(), 'Best rink in town?', array['Same', 'same']) $$, '22023', 'answers must differ', 'answers must differ');
select set_config('t.poll', (public.polls_create('70000000-0000-4000-8000-000000000001', '  Best   outdoor rink in the south?  ', array['Lake Bonavista', 'Mahogany', ' ', 'Cranston']) ->> 'id'), true);
select is((public.polls_list() -> 0 ->> 'question'), 'Best outdoor rink in the south?', 'the question is tidied');
select is(jsonb_array_length(public.polls_list() -> 0 -> 'options'), 3, 'blank answers are dropped');
select is((public.polls_create('70000000-0000-4000-8000-000000000001', 'Best outdoor rink in the south?', array['A', 'B']) ->> 'id'), current_setting('t.poll'), 'replaying the action returns the same poll');
select throws_ok($$ select public.polls_create(gen_random_uuid(), 'A second poll today?', array['Yes', 'No']) $$, '22023', 'one poll a day', 'one poll a day');

-- Results show for the author, and for others once they vote
select ok((public.polls_list() -> 0 -> 'options' -> 0 ->> 'votes') is not null, 'the author sees the results');
select set_config('request.jwt.claims', '{"sub": "b0000000-0000-4000-8000-00000000bb01", "role": "authenticated"}', true);
select ok((public.polls_list() -> 0 -> 'options' -> 0 -> 'votes') = 'null'::jsonb, 'others see no results before voting');
select throws_ok(format($$ select public.polls_vote(%L, 3) $$, current_setting('t.poll')), '22023', 'not an answer of this poll', 'out of range');
select is((public.polls_vote(current_setting('t.poll')::uuid, 1) -> 'options' -> 1 ->> 'votes'), '1', 'after voting the results show');
select is((public.polls_vote(current_setting('t.poll')::uuid, 0) ->> 'my_vote'), '0', 'voters can change their vote while the poll is open');
select is((public.polls_list() -> 0 ->> 'total'), '1', 'changing a poll vote keeps one vote per account');
select is((public.polls_list() -> 0 -> 'options' -> 1 ->> 'votes'), '0', 'previous option count drops when changing vote');
select throws_ok(format($$ select public.polls_remove(%L) $$, current_setting('t.poll')), '42501', 'only the author can remove this poll', 'only the author removes it');
reset role;
select is((select count(*)::int from materials.entries), 0, 'polls give no Materials');

-- Closing after 7 days
update polls.polls set calgary_day = calgary_day - 7 where id = current_setting('t.poll')::uuid;
set local role anon;
select set_config('request.jwt.claims', '{"role": "anon"}', true);
select ok((public.polls_list() -> 0 ->> 'closed')::boolean, 'a poll closes after 7 Calgary days');
select ok((public.polls_list() -> 0 -> 'options' -> 0 ->> 'votes') is not null, 'closed polls show results to everyone');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "a0000000-0000-4000-8000-00000000aa01", "role": "authenticated"}', true);
select throws_ok(format($$ select public.polls_vote(%L, 0) $$, current_setting('t.poll')), '22023', 'this poll has closed', 'no votes after closing');
reset role;

select * from finish();
rollback;
