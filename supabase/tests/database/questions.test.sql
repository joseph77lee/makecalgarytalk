-- Module: questions — today's question, the welcome question, answers, lanterns, picks, places.
begin;
select plan(34);

-- Stages decide whether a community has its own question (M6); start from no stages.
delete from communities.stages; delete from communities.unions;
delete from talk.posts;
delete from materials.entries;
delete from accounts.profiles;
delete from questions.schedule;

insert into auth.users (id, aud, role, email, created_at, updated_at) values
  ('a0000000-0000-4000-8000-0000000000a1', 'authenticated', 'authenticated', 'ann@q.local', now() - interval '10 days', now()),
  ('b0000000-0000-4000-8000-0000000000b1', 'authenticated', 'authenticated', 'ben@q.local', now() - interval '10 days', now()),
  ('c0000000-0000-4000-8000-0000000000c1', 'authenticated', 'authenticated', 'cy@q.local', now() - interval '10 days', now());
insert into accounts.profiles (user_id, display_name, community_code) values
  ('a0000000-0000-4000-8000-0000000000a1', 'Ann', 'MAH'),
  ('b0000000-0000-4000-8000-0000000000b1', 'Ben', 'AUB'),
  ('c0000000-0000-4000-8000-0000000000c1', 'Cy', 'MAH');

-- Today's question: stable within a Calgary day, changes the next day, follows the season
select is(questions.code_for('2026-12-10'), questions.code_for('2026-12-10'), 'the same Calgary day has the same question');
select isnt(questions.code_for('2026-12-10'), questions.code_for('2026-12-11'), 'the next day has another question');
select ok((select season in ('winter', 'any') from questions.bank where code = questions.code_for('2026-12-10')), 'a December question is a winter or all-year one');
select ok((select season in ('summer', 'any') from questions.bank where code = questions.code_for('2026-07-01')), 'a July question is a summer or all-year one');
select ok(questions.code_for('2026-12-10') <> 'WELCOME', 'the welcome question is never the daily question');
insert into questions.schedule (day, question_code) values ('2026-12-24', 'Q004');
select is(questions.code_for('2026-12-24'), 'Q004', 'an operator override wins');

select set_config('t.today', questions.code_for(common.calgary_day(now())), true);
select set_config('t.other', case when questions.code_for(common.calgary_day(now())) = 'Q001' then 'Q002' else 'Q001' end, true);

-- Visitors see today's question; a new resident sees the welcome question first
set local role anon;
select set_config('request.jwt.claims', '{"role": "anon"}', true);
select is(public.questions_today() ->> 'code', current_setting('t.today'), 'visitors see today''s question');
select is(public.questions_today() ->> 'welcome', 'false', 'visitors get no welcome question');
reset role;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "a0000000-0000-4000-8000-0000000000a1", "role": "authenticated"}', true);
select is(public.questions_today() ->> 'code', 'WELCOME', 'a new resident sees the welcome question');
select is(public.questions_today() ->> 'prompt', 'What''s your favourite spot in your neighbourhood?', 'the welcome prompt');
reset role;
select is(houses.level_of('a0000000-0000-4000-8000-0000000000a1'), 1, 'before answering: a tent');
set local role authenticated;

-- Answering the welcome question: a cabin, 5 Materials for 20+ characters
select is((public.questions_answer('20000000-0000-4000-8000-000000000001', 'WELCOME', 'The pond trail at sunset, every evening', 'Mahogany Lake') ->> 'earned'), '5',
  'a 20+ character welcome answer earns 5');
reset role;
select is(houses.level_of('a0000000-0000-4000-8000-0000000000a1'), 2, 'answering the welcome question turns the tent into a cabin');
set local role authenticated;
select is((public.questions_answer('20000000-0000-4000-8000-000000000001', 'WELCOME', 'The pond trail at sunset, every evening', 'Mahogany Lake') ->> 'earned'), '0',
  'replaying the same action earns nothing and returns the answer');
select throws_ok($$ select public.questions_answer(gen_random_uuid(), 'WELCOME', 'another favourite spot', null) $$,
  '22023', 'you answered the welcome question already', 'the welcome question is answered once');
select is(public.questions_today() ->> 'code', current_setting('t.today'), 'after the welcome question comes today''s question');
select is(public.questions_today() ->> 'answered', 'false', 'today''s question is not answered yet');

-- Today's question: once a day; the daily-answer cap (1) is shared with the welcome answer
select throws_ok(format($$ select public.questions_answer(gen_random_uuid(), %L, 'some answer here, long enough', null) $$,
  current_setting('t.other')),
  '22023', 'that is not today''s question', 'only today''s question can be answered');
select is((public.questions_answer(gen_random_uuid(), current_setting('t.today'), 'Walking along the ridge with a thermos', null) ->> 'earned'), '0',
  'the daily-answer Materials were already earned today (cap 1)');
select is(public.questions_today() ->> 'answered', 'true', 'today''s question shows as answered');
select throws_ok(format($$ select public.questions_answer(gen_random_uuid(), %L, 'second answer for today', null) $$, current_setting('t.today')),
  '22023', 'you answered today''s question already', 'one answer a day');

-- Places: public places only
select set_config('request.jwt.claims', '{"sub": "b0000000-0000-4000-8000-0000000000b1", "role": "authenticated"}', true);
select throws_ok($$ select public.questions_answer(gen_random_uuid(), 'WELCOME', 'my favourite spot is home', '123 Main St') $$,
  '22023', 'name a public place, not an address', 'a street address is refused');
select throws_ok($$ select public.questions_answer(gen_random_uuid(), 'WELCOME', 'my favourite spot is home', '48 Auburn Bay Cres SE') $$,
  '22023', 'name a public place, not an address', 'a crescent address is refused');
select throws_ok($$ select public.questions_answer(gen_random_uuid(), 'WELCOME', 'my favourite spot is home', 'Unit 45021') $$,
  '22023', 'name a public place, not an address', 'long numbers are refused');
select is((public.questions_answer(gen_random_uuid(), 'WELCOME', 'short', 'Auburn Bay beach') -> 'post' ->> 'place_name'), 'Auburn Bay beach',
  'a public place is kept');
reset role;
select is((select count(*)::int from materials.entries where user_id = 'b0000000-0000-4000-8000-0000000000b1'), 0, 'a short answer (under 20 characters) earns nothing');
select is(houses.level_of('b0000000-0000-4000-8000-0000000000b1'), 2, 'but it still builds the cabin');

-- The answer is in the stream with its question
set local role authenticated;
select is(
  (select e ->> 'question' from jsonb_array_elements(public.talk_board(null, null, null, 50)) e where e ->> 'place_name' = 'Mahogany Lake'),
  'What''s your favourite spot in your neighbourhood?', 'an answer shows in Fort Calgary with its question');

-- Resident picks: most Helpful first, by community
select set_config('request.jwt.claims', '{"sub": "c0000000-0000-4000-8000-0000000000c1", "role": "authenticated"}', true);
select set_config('t.cy', public.questions_answer(gen_random_uuid(), 'WELCOME', 'The off-leash park by the school', 'Mahogany dog park') -> 'post' ->> 'id', true);
select public.talk_set_helpful(current_setting('t.cy')::uuid, true) from (select set_config('request.jwt.claims', '{"sub": "a0000000-0000-4000-8000-0000000000a1", "role": "authenticated"}', true)) x;
select set_config('request.jwt.claims', '{"sub": "b0000000-0000-4000-8000-0000000000b1", "role": "authenticated"}', true);
select public.talk_set_helpful(current_setting('t.cy')::uuid, true);
select is(public.questions_picks('WELCOME') -> 'answers' -> 0 ->> 'id', current_setting('t.cy'), 'the most Helpful answer leads the picks');
select is(jsonb_array_length(public.questions_picks('WELCOME', 'MAH') -> 'answers'), 2, 'picks can be one community''s');
reset role;

-- Lanterns: consecutive answer days ending today or yesterday
insert into talk.posts (author_id, action_id, category, community_code, body, calgary_day, question_code, prompt)
select 'a0000000-0000-4000-8000-0000000000a1', gen_random_uuid(), 'general', 'MAH', 'earlier answer', common.calgary_day(now()) - g, 'Q001', 'x'
from generate_series(1, 3) g;
select is(questions.streak_of('a0000000-0000-4000-8000-0000000000a1'), 4, 'today and the three days before: 4 lanterns');
select is((houses.house_json(houses.ensure('a0000000-0000-4000-8000-0000000000a1')) ->> 'lanterns')::int, 4, 'the house shows the lanterns');
delete from talk.posts where author_id = 'a0000000-0000-4000-8000-0000000000a1' and calgary_day = common.calgary_day(now()) - 2;
select is(questions.streak_of('a0000000-0000-4000-8000-0000000000a1'), 2, 'a missed day breaks the streak');
delete from talk.posts where author_id = 'a0000000-0000-4000-8000-0000000000a1' and calgary_day = common.calgary_day(now());
select is(questions.streak_of('a0000000-0000-4000-8000-0000000000a1'), 1, 'a streak ending yesterday still counts before today''s answer');

select * from finish();
rollback;
