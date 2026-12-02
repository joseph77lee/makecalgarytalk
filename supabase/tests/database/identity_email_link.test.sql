-- Module: identity — linking an account by email: format and disposable domains, what counts as a
-- linked account (Google or a non-disposable email), the check RPC (requirement.md v1.55 §6.1).
begin;
select plan(15);

insert into auth.users (id, email, is_anonymous, email_confirmed_at) values
  ('00000000-0000-4000-8000-000000000e01', null, true, null),
  ('00000000-0000-4000-8000-000000000e02', 'jo@example.org', false, now()),
  ('00000000-0000-4000-8000-000000000e03', 'jo@mailinator.com', false, now()),
  ('00000000-0000-4000-8000-000000000e04', null, false, null),
  ('00000000-0000-4000-8000-000000000e05', 'pending@example.org', true, null),
  ('00000000-0000-4000-8000-000000000e06', 'unconfirmed@example.org', false, null);
insert into auth.identities (provider_id, user_id, identity_data, provider) values
  ('g-1', '00000000-0000-4000-8000-000000000e04', '{"email": "jo@gmail.com"}', 'google'),
  ('00000000-0000-4000-8000-000000000e03', '00000000-0000-4000-8000-000000000e03', '{"email": "jo@mailinator.com"}', 'email');

select is(identity.email_problem('jo@example.org'), null, 'an ordinary address');
select is(identity.email_problem('  Jo.Smith+game@Example.ORG '), null, 'spaces and capitals are fine');
select is(identity.email_problem('not an email'), 'format', 'not an address');
select is(identity.email_problem('jo@nodot'), 'format', 'no domain dot');
select is(identity.email_problem(null), 'format', 'empty');
select is(identity.email_problem('jo@Mailinator.com'), 'disposable', 'a disposable domain (any case)');
select is(identity.email_problem('jo@eu.mailinator.com'), 'disposable', 'and its subdomains');

select is(identity.account_linked('00000000-0000-4000-8000-000000000e01'), false, 'an anonymous account is not linked');
select is(identity.account_linked('00000000-0000-4000-8000-000000000e02'), true, 'an email account is linked');
select is(identity.account_linked('00000000-0000-4000-8000-000000000e03'), false, 'an account whose only email is disposable never counts as linked');
select is(identity.account_linked('00000000-0000-4000-8000-000000000e04'), true, 'a Google account is linked');
select is(identity.account_linked('00000000-0000-4000-8000-000000000e05'), false, 'an email still waiting for its link is not linked yet');
select is(identity.account_linked('00000000-0000-4000-8000-000000000e06'), false, 'an email that was never confirmed is not linked, whatever the Auth setting');

set local role authenticated;
set local request.jwt.claims to '{"sub": "00000000-0000-4000-8000-000000000e01", "role": "authenticated"}';
select is(public.identity_check_link_email('jo@yopmail.com'), '{"ok": false, "problem": "disposable"}'::jsonb, 'the app learns why before sending the link');
reset role;
set local role anon;
select throws_ok($$ select public.identity_check_link_email('jo@example.org') $$, '42501', null, 'anon cannot check emails');
reset role;

select * from finish();
rollback;
