-- Reads for the map: resident count, settlement houses, signposts, new-post badge count.
begin;
select plan(11);

delete from houses.houses;
delete from talk.posts;
delete from materials.entries;
delete from accounts.profiles;

insert into auth.users (id, aud, role, email, created_at, updated_at) values
  ('a0000000-0000-4000-8000-0000000000a1', 'authenticated', 'authenticated', 'ann@m.local', now() - interval '10 days', now()),
  ('b0000000-0000-4000-8000-0000000000b1', 'authenticated', 'authenticated', 'ben@m.local', now() - interval '10 days', now()),
  ('90000000-0000-4000-8000-000000000091', 'authenticated', 'authenticated', 'half@m.local', now(), now());
insert into accounts.profiles (user_id, display_name, community_code) values
  ('a0000000-0000-4000-8000-0000000000a1', 'Ann', 'MAH'),
  ('b0000000-0000-4000-8000-0000000000b1', 'Ben', 'AUB'),
  ('90000000-0000-4000-8000-000000000091', 'Half', null);

set local role anon;
select set_config('request.jwt.claims', '{"role": "anon"}', true);
select is(public.accounts_resident_count(), 2, 'residents with a name and a community count (2)');
select is(jsonb_array_length(public.houses_settlement()), 2, 'every resident has a house on the map (rows created as needed)');
select ok(not (public.houses_settlement() -> 0 ? 'user_id'), 'no user ids on the map');
select is(public.houses_settlement() -> 0 ->> 'mine', 'false', 'visitors own no house');
reset role;

-- Oldest first: Ben's house made earlier stays first
update houses.houses set created_at = now() - interval '1 day' where user_id = 'b0000000-0000-4000-8000-0000000000b1';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "a0000000-0000-4000-8000-0000000000a1", "role": "authenticated"}', true);
select is(public.houses_settlement() -> 0 ->> 'owner_name', 'Ben', 'houses come oldest first');
select is(public.houses_settlement() -> 1 ->> 'mine', 'true', 'my own house is marked');

-- Signposts and the new-post count
select public.questions_answer(gen_random_uuid(), 'WELCOME', 'The lake boardwalk', 'Mahogany Lake');
select set_config('t.first', public.talk_create_post(gen_random_uuid(), 'general', 'First post of the day') -> 'post' ->> 'id', true);
select public.talk_create_post(gen_random_uuid(), 'general', 'Second post of the day');
select is(public.questions_signposts(), '[{"place_name": "Mahogany Lake", "community_code": "MAH"}]'::jsonb, 'answers with a place become signposts');
select is(public.talk_new_count(), 3, 'without a last-seen post every post is new');
select is(public.talk_new_count(current_setting('t.first')::uuid), 1, 'posts after the last seen one are new');
reset role;
update talk.posts set calgary_day = common.calgary_day(now()) - 91 where place_name is not null;
set local role anon;
select set_config('request.jwt.claims', '{"role": "anon"}', true);
select is(public.questions_signposts(), '[]'::jsonb, 'signposts older than 90 days are gone');
select is(jsonb_typeof(public.houses_settlement() -> 0 -> 'level'), 'number', 'levels are numbers');
reset role;

select * from finish();
rollback;
