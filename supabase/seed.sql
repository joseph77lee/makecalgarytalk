-- LOCAL DEVELOPMENT ONLY (supabase db reset). Never run against production.
-- Two dev users: dev@makecalgarytalk.local and dev2@makecalgarytalk.local,
-- password "dev-password" (not a secret: they exist only in the local Docker database).
-- Both get a name and a community so local testing skips sign-in steps (the app signs in as
-- Dev One automatically in development; switch users in the Dev panel). Their accounts are
-- dated 20 days back so Helpful between them earns Materials like real residents' (older than
-- 24 h) while an untouched tent is not yet dormant (30 days).
insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, recovery_token, email_change_token_new, email_change
) values (
  '00000000-0000-0000-0000-000000000000', 'd0000000-0000-4000-8000-00000000de01', 'authenticated', 'authenticated',
  'dev@makecalgarytalk.local', extensions.crypt('dev-password', extensions.gen_salt('bf')), now(),
  '{"provider": "email", "providers": ["email"]}', '{}', now() - interval '20 days', now(), '', '', '', ''
) on conflict (id) do nothing;

insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
values (
  gen_random_uuid(), 'd0000000-0000-4000-8000-00000000de01', 'd0000000-0000-4000-8000-00000000de01',
  '{"sub": "d0000000-0000-4000-8000-00000000de01", "email": "dev@makecalgarytalk.local"}', 'email', now(), now(), now()
) on conflict do nothing;


insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, recovery_token, email_change_token_new, email_change
) values (
  '00000000-0000-0000-0000-000000000000', 'd0000000-0000-4000-8000-00000000de02', 'authenticated', 'authenticated',
  'dev2@makecalgarytalk.local', extensions.crypt('dev-password', extensions.gen_salt('bf')), now(),
  '{"provider": "email", "providers": ["email"]}', '{}', now() - interval '20 days', now(), '', '', '', ''
) on conflict (id) do nothing;

insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
values (
  gen_random_uuid(), 'd0000000-0000-4000-8000-00000000de02', 'd0000000-0000-4000-8000-00000000de02',
  '{"sub": "d0000000-0000-4000-8000-00000000de02", "email": "dev2@makecalgarytalk.local"}', 'email', now(), now(), now()
) on conflict do nothing;

-- Profiles: Ann in Mahogany, Ben in Auburn Bay (neighbouring communities).
insert into accounts.profiles (user_id, display_name, community_code) values
  ('d0000000-0000-4000-8000-00000000de01', 'Ann', 'MAH'),
  ('d0000000-0000-4000-8000-00000000de02', 'Ben', 'AUB')
on conflict (user_id) do update set display_name = excluded.display_name, community_code = excluded.community_code;

-- Development only: Ann is an operator (the admin screen, M12). Production operators are added by
-- hand (docs/launch.md).
insert into ops.operators (user_id) values ('d0000000-0000-4000-8000-00000000de01') on conflict do nothing;
