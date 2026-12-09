-- Module: accounts — profiles and display names.
begin;
select plan(14);

-- Start clean inside the test transaction (independent of seed data).
delete from accounts.profiles;

insert into auth.users (id, aud, role, email, created_at, updated_at)
values
  ('a0000000-0000-4000-8000-0000000000a1', 'authenticated', 'authenticated', 'a1@test.local', now(), now()),
  ('a0000000-0000-4000-8000-0000000000a2', 'authenticated', 'authenticated', 'a2@test.local', now(), now());

-- Anonymous callers cannot use account functions
set local role anon;
select throws_ok('select public.accounts_me()', '42501', null, 'anon cannot call accounts_me()');
reset role;

-- First call creates the profile, second call returns the same row
set local role authenticated;
set local request.jwt.claims = '{"sub": "a0000000-0000-4000-8000-0000000000a1", "role": "authenticated"}';
select is(public.accounts_me() ->> 'user_id', 'a0000000-0000-4000-8000-0000000000a1', 'accounts_me() returns my id');
select is(public.accounts_me() ->> 'display_name', null, 'a new profile has no display name');

-- Display name rules
select is(public.accounts_set_display_name('  Mina   Lee ') ->> 'display_name', 'Mina Lee', 'name is trimmed and spaces collapsed');
select is(public.accounts_me() ->> 'display_name', 'Mina Lee', 'the name is stored');
select is(public.accounts_set_display_name('Jo') ->> 'display_name', 'Jo', '2 characters are accepted');
select is(public.accounts_set_display_name(repeat('a', 24)) ->> 'display_name', repeat('a', 24), '24 characters are accepted');
select throws_ok($$select public.accounts_set_display_name('J')$$, '22023', null, '1 character is refused');
select throws_ok($$select public.accounts_set_display_name(repeat('a', 25))$$, '22023', null, '25 characters are refused');
select throws_ok($$select public.accounts_set_display_name('   ')$$, '22023', null, 'blank is refused');
select throws_ok($$select public.accounts_set_display_name('<script>')$$, '22023', null, 'symbols are refused');
select is(public.accounts_set_display_name('Émile O''Neil-Ng') ->> 'display_name', 'Émile O''Neil-Ng', 'accents, apostrophe and hyphen are accepted');

-- Each user sees only their own profile
set local request.jwt.claims = '{"sub": "a0000000-0000-4000-8000-0000000000a2", "role": "authenticated"}';
select is(public.accounts_me() ->> 'display_name', null, 'another user gets their own empty profile');

-- No direct table access from the API roles
select throws_ok('select * from accounts.profiles', '42501', null, 'authenticated cannot read the profiles table directly');
reset role;

select * from finish();
rollback;
