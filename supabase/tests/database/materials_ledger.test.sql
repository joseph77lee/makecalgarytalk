-- Module: materials — grants, caps at the Calgary day, revocations, totals.
begin;
select plan(16);

delete from materials.entries;
delete from accounts.profiles;

insert into auth.users (id, aud, role, email, created_at, updated_at)
values ('e0000000-0000-4000-8000-0000000000e1', 'authenticated', 'authenticated', 'e1@test.local', now(), now());
insert into accounts.profiles (user_id, display_name, community_code)
values ('e0000000-0000-4000-8000-0000000000e1', 'Mina', 'MAH');

-- Amounts and the post cap (3 per day)
select is(materials.grant('e0000000-0000-4000-8000-0000000000e1', 'post', 'f0000000-0000-4000-8000-000000000001'), 3, 'a post grants 3');
select is(materials.grant('e0000000-0000-4000-8000-0000000000e1', 'post', 'f0000000-0000-4000-8000-000000000001'), 0, 'the same post never grants twice');
select is(materials.grant('e0000000-0000-4000-8000-0000000000e1', 'post', 'f0000000-0000-4000-8000-000000000002'), 3, 'second post grants 3');
select is(materials.grant('e0000000-0000-4000-8000-0000000000e1', 'post', 'f0000000-0000-4000-8000-000000000003'), 3, 'third post grants 3');
select is(materials.grant('e0000000-0000-4000-8000-0000000000e1', 'post', 'f0000000-0000-4000-8000-000000000004'), 0, 'the fourth post of the day grants nothing (cap 3)');
select is(materials.grant('e0000000-0000-4000-8000-0000000000e1', 'event_post', 'f0000000-0000-4000-8000-000000000005'), 5, 'an event post grants 5 (its own cap)');
select is(materials.grant('e0000000-0000-4000-8000-0000000000e1', 'event_post', 'f0000000-0000-4000-8000-000000000006'), 0, 'the second event post of the day grants nothing (cap 1)');
select is(materials.total_of('e0000000-0000-4000-8000-0000000000e1'), 14, 'total is the sum of grants');

-- Revocations
select is(materials.revoke('e0000000-0000-4000-8000-0000000000e1', 'post', 'f0000000-0000-4000-8000-000000000001'), 3, 'a grant can be revoked');
select is(materials.revoke('e0000000-0000-4000-8000-0000000000e1', 'post', 'f0000000-0000-4000-8000-000000000001'), 0, 'a grant is revoked only once');
select is(materials.revoke('e0000000-0000-4000-8000-0000000000e1', 'post', 'f0000000-0000-4000-8000-000000000099'), 0, 'revoking nothing revokes nothing');
select is(materials.grant('e0000000-0000-4000-8000-0000000000e1', 'post', 'f0000000-0000-4000-8000-000000000007'), 0, 'a revocation does not free room under the cap');
select is(materials.total_of('e0000000-0000-4000-8000-0000000000e1'), 11, 'total includes the revocation');

-- Caps follow the Calgary day: yesterday's grants do not count against today
update materials.entries set calgary_day = calgary_day - 1 where user_id = 'e0000000-0000-4000-8000-0000000000e1';
select is(materials.grant('e0000000-0000-4000-8000-0000000000e1', 'post', 'f0000000-0000-4000-8000-000000000008'), 3, 'a new Calgary day starts a new cap');

-- The earner's community is recorded on each entry
select is(
  (select community_code from materials.entries where ref = 'f0000000-0000-4000-8000-000000000008'),
  'MAH', 'each entry keeps the earner''s community'
);

-- RPC
set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "e0000000-0000-4000-8000-0000000000e1", "role": "authenticated"}', true);
select is(public.materials_me() -> 'today' ->> 'post', '3', 'materials_me shows today''s grants by reason');
reset role;

select * from finish();
rollback;
