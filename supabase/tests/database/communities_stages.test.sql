-- Module: communities — active residents, stages at their exact thresholds, stages never going
-- down, the refresh snapshot, union villages (forming and leaving), questions by stage.
begin;
select plan(39);

delete from communities.stages; delete from communities.unions; delete from communities.refreshed;
delete from social.guestbook; delete from houses.houses; delete from talk.comments; delete from talk.posts;
delete from talk.activity; delete from materials.entries; delete from accounts.profiles;

-- Adds n residents to a community; with a day offset they Talked that many Calgary days ago.
create function pg_temp.add(p_code text, n integer, p_days_ago integer default 0) returns void
language plpgsql as $$
declare
  u uuid;
begin
  for i in 1..n loop
    u := gen_random_uuid();
    insert into auth.users (id, aud, role, email, created_at, updated_at)
    values (u, 'authenticated', 'authenticated', u::text || '@stage.local', now() - interval '40 days', now());
    insert into accounts.profiles (user_id, display_name, community_code) values (u, 'R' || i, p_code);
    if p_days_ago is not null then
      insert into talk.activity (user_id, calgary_day) values (u, common.calgary_day(now()) - p_days_ago);
    end if;
  end loop;
end $$;

create function pg_temp.st(p_code text) returns jsonb language sql as $$
  select c from jsonb_array_elements(public.communities_stages()) c where c ->> 'code' = p_code
$$;
create function pg_temp.refresh() returns void language sql as $$ select communities.refresh(true) $$;

select is(public.communities_stages(), '[]'::jsonb, 'no residents: no communities on the map');

-- Flag: one quiet resident
select pg_temp.add('EVN', 1, null);
select pg_temp.refresh();
select is(pg_temp.st('EVN') ->> 'stage', 'flag', 'one resident raises a flag');
select is(pg_temp.st('EVN') ->> 'residents', '1', 'resident count');
select is(pg_temp.st('EVN') ->> 'active', '0', 'a resident who never Talked is not active');
select is(pg_temp.st('EVN') ->> 'to_independence', '25', 'independence: 25 to go');

-- The 30-day window: Talk 29 days ago counts, 30 days ago does not
select pg_temp.add('EVN', 1, 29);
select pg_temp.add('EVN', 1, 30);
select pg_temp.refresh();
select is(pg_temp.st('EVN') ->> 'active', '1', 'Talk 29 Calgary days ago is active; 30 days ago is not');

-- Alley at exactly 5 active
select pg_temp.add('EVN', 3, 0);
select pg_temp.refresh();
select is(pg_temp.st('EVN') ->> 'stage', 'flag', '4 active is still a flag');
select is(pg_temp.st('EVN') ->> 'to_next', '1', 'one to go until the alley');
select pg_temp.add('EVN', 1, 0);
select pg_temp.refresh();
select is(pg_temp.st('EVN') ->> 'stage', 'alley', '5 active makes an alley');
select is((select alley_day from communities.stages where code = 'EVN'), common.calgary_day(now()), 'the alley day is recorded');
select is(pg_temp.st('EVN') ->> 'to_independence', '20', 'independence: 20 to go');

-- Independence at exactly 25 active (verification is not open yet, so no verified residents needed)
select pg_temp.add('EVN', 19, 0);
select pg_temp.refresh();
select is(pg_temp.st('EVN') ->> 'stage', 'alley', '24 active is still an alley');
select pg_temp.add('EVN', 1, 0);
select pg_temp.refresh();
select is(pg_temp.st('EVN') ->> 'stage', 'village', '25 active: an independent village');
select ok(pg_temp.st('EVN') -> 'to_independence' = 'null'::jsonb, 'no countdown once independent');
select is(pg_temp.st('EVN') ->> 'next_stage', 'growing', 'next: a growing village');
select is(pg_temp.st('EVN') ->> 'to_next', '35', '35 more until a growing village');

-- Growing at 60, town at 150
select pg_temp.add('EVN', 34, 0);
select pg_temp.refresh();
select is(pg_temp.st('EVN') ->> 'stage', 'village', '59 active is still a village');
select pg_temp.add('EVN', 1, 0);
select pg_temp.refresh();
select is(pg_temp.st('EVN') ->> 'stage', 'growing', '60 active: a growing village');
select pg_temp.add('EVN', 89, 0);
select pg_temp.refresh();
select is(pg_temp.st('EVN') ->> 'stage', 'growing', '149 active is still a growing village');
select pg_temp.add('EVN', 1, 0);
select pg_temp.refresh();
select is(pg_temp.st('EVN') ->> 'stage', 'town', '150 active: a town');
select ok(pg_temp.st('EVN') -> 'next_stage' = 'null'::jsonb, 'nothing after a town');

-- Stages never go down
delete from talk.activity where user_id in (select user_id from accounts.profiles where community_code = 'EVN');
select pg_temp.refresh();
select is(pg_temp.st('EVN') ->> 'active', '0', 'activity gone: 0 active');
select is(pg_temp.st('EVN') ->> 'stage', 'town', 'the town stays a town (stages never go down)');

-- The snapshot: reads within a minute reuse the last counts
select pg_temp.add('TUX', 5, 0);
select is(pg_temp.st('TUX'), null, 'a read within a minute reuses the snapshot');
select pg_temp.refresh();
select is(pg_temp.st('TUX') ->> 'stage', 'alley', 'the next refresh counts them');

-- Union villages: Mahogany (15) and its neighbour Auburn Bay (10) move out together
select pg_temp.add('MAH', 15, 0);
select pg_temp.add('AUB', 9, 0);
select pg_temp.add('HIL', 20, 0);
select pg_temp.refresh();
select ok(pg_temp.st('MAH') -> 'union_id' = 'null'::jsonb, 'no union while neighbours have only 24 together');
select pg_temp.add('AUB', 1, 0);
select pg_temp.refresh();
select ok(pg_temp.st('MAH') ->> 'union_id' is not null, 'Mahogany is in a union village');
select is(pg_temp.st('AUB') ->> 'union_id', pg_temp.st('MAH') ->> 'union_id', 'with Auburn Bay');
select is(pg_temp.st('MAH') -> 'union_members', '["AUB", "MAH"]'::jsonb, 'the union lists its members');
select is(pg_temp.st('MAH') ->> 'stage', 'alley', 'members keep their own stage');
select ok(pg_temp.st('MAH') -> 'to_independence' = 'null'::jsonb, 'no countdown inside a union village');
select ok(pg_temp.st('HIL') -> 'union_id' = 'null'::jsonb, 'a community with no alley neighbours stays alone');
select ok(pg_temp.st('TUX') -> 'union_id' = 'null'::jsonb, 'Tuxedo Park (far away) is not pulled in');

-- Leaving: Mahogany reaches its own independence
select pg_temp.add('MAH', 10, 0);
select pg_temp.refresh();
select is(pg_temp.st('MAH') ->> 'stage', 'village', 'Mahogany reaches 25 and becomes its own village');
select ok(pg_temp.st('MAH') -> 'union_id' = 'null'::jsonb, 'and leaves the union village');
select ok(pg_temp.st('AUB') ->> 'union_id' is not null, 'Auburn Bay stays in the union village');

-- Questions by stage: an alley community gets its own question; a flag community the Calgary one
select pg_temp.add('SIL', 1, 0);
select pg_temp.refresh();
select set_config('t.mah_user', (select user_id::text from accounts.profiles where community_code = 'TUX' limit 1), true);
select set_config('t.sil_user', (select user_id::text from accounts.profiles where community_code = 'SIL' limit 1), true);
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', current_setting('t.mah_user'), 'role', 'authenticated')::text, true);
select is(public.questions_today() ->> 'scope', 'community', 'an alley community asks its own daily question');
select set_config('request.jwt.claims', json_build_object('sub', current_setting('t.sil_user'), 'role', 'authenticated')::text, true);
select is(public.questions_today() ->> 'scope', 'calgary', 'a flag community gets the Calgary-wide question');

-- Visitors can read the stages
set local role anon;
select set_config('request.jwt.claims', '{"role": "anon"}', true);
select ok(jsonb_array_length(public.communities_stages()) >= 5, 'visitors read the stages');
reset role;

select * from finish();
rollback;
