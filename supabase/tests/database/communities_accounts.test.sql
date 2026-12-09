-- Modules: communities (reference data) and accounts (my community, 90-day rule).
begin;
select plan(18);

delete from accounts.profiles;

-- Reference data
select is((select count(*)::int from communities.communities), 223, '223 residential communities');
select is_empty(
  $$ select code from communities.communities c where not exists (select 1 from communities.neighbours n where n.code = c.code) $$,
  'every community has at least one neighbour'
);
select is_empty(
  $$ select a.code from communities.neighbours a where not exists (select 1 from communities.neighbours b where b.code = a.neighbour and b.neighbour = a.code) $$,
  'neighbours are symmetric'
);
select ok(
  (select 'AUB' in (select communities.neighbours_of('MAH'))) and (select 'SET' in (select communities.neighbours_of('MAH'))),
  'Mahogany borders Auburn Bay and Seton'
);
select ok(
  (select 'CRE' in (select communities.neighbours_of('OPH')) or count(*) > 0 from communities.neighbours where code = 'OPH'),
  'Osprey Hill (across the highway) still has neighbours'
);

select set_config('test.first_name', (select min(name) from communities.communities), true);
set local role anon;
select is(jsonb_array_length(public.communities_list()), 223, 'anon can list communities');
select is(public.communities_list() -> 0 ->> 'name', current_setting('test.first_name'), 'the list is sorted by name');
select throws_ok('select * from communities.communities', '42501', null, 'anon cannot read the table directly');
reset role;

-- My community
insert into auth.users (id, aud, role, email, created_at, updated_at)
values ('c0000000-0000-4000-8000-0000000000c1', 'authenticated', 'authenticated', 'c1@test.local', now(), now());

set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "c0000000-0000-4000-8000-0000000000c1", "role": "authenticated"}', true);

select is(public.accounts_me() ->> 'community_code', null, 'a new account has no community');
select is(public.accounts_set_community('MAH') ->> 'community_name', 'Mahogany', 'the first choice is accepted');
select is(public.accounts_me() ->> 'community_change_from', null, 'the first choice does not start the 90-day wait');
select is(public.accounts_set_community('AUB') ->> 'community_code', 'AUB', 'a change right after the first choice is allowed');
select ok(public.accounts_me() ->> 'community_change_from' is not null, 'a change starts the 90-day wait');
select is(public.accounts_set_community('AUB') ->> 'community_code', 'AUB', 'choosing the same community again is a no-op');
select throws_ok($$ select public.accounts_set_community('SET') $$, '22023', null, 'another change within 90 days is refused');
select throws_ok($$ select public.accounts_set_community('XXX') $$, '22023', null, 'an unknown community is refused');
reset role;

-- 90 days later
update accounts.profiles set community_changed_at = now() - interval '90 days'
where user_id = 'c0000000-0000-4000-8000-0000000000c1';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "c0000000-0000-4000-8000-0000000000c1", "role": "authenticated"}', true);
select is(public.accounts_set_community('SET') ->> 'community_code', 'SET', 'a change is allowed after exactly 90 days');
reset role;

set local role anon;
select throws_ok($$ select public.accounts_set_community('MAH') $$, '42501', null, 'anon cannot choose a community');
reset role;

select * from finish();
rollback;
