-- Every stored IP hash is deleted after 30 days (requirement.md §18).
begin;
select plan(8);

-- A new table that keeps ip_hash must be cleared by a scheduled purge of its own module.
select is_empty(
  $$
    select c.table_schema || '.' || c.table_name
    from information_schema.columns c
    where c.column_name = 'ip_hash' and c.table_schema not in ('auth', 'storage', 'realtime')
      and not exists (
        select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = c.table_schema and p.proname = 'purge_ip_hashes'
          and p.prosrc like '%update ' || c.table_schema || '.' || c.table_name || ' set ip_hash = null%'
          and exists (select 1 from cron.job j where j.active and j.command like '%' || n.nspname || '.purge_ip_hashes()%'))
  $$,
  'every table with an IP hash has a scheduled purge'
);

delete from social.guestbook; delete from houses.houses; delete from accounts.profiles;
insert into auth.users (id, aud, role, email, created_at, updated_at) values
  ('a0000000-0000-4000-8000-0000000000a1', 'authenticated', 'authenticated', 'ann@ip.local', now() - interval '90 days', now()),
  ('b0000000-0000-4000-8000-0000000000b1', 'authenticated', 'authenticated', 'ben@ip.local', now() - interval '90 days', now());
insert into accounts.profiles (user_id, display_name, community_code) values
  ('a0000000-0000-4000-8000-0000000000a1', 'Ann', 'MAH'),
  ('b0000000-0000-4000-8000-0000000000b1', 'Ben', 'AUB');
select set_config('t.house', (houses.ensure('a0000000-0000-4000-8000-0000000000a1')).id::text, true);

insert into social.guestbook (house_id, author_id, action_id, body, ip_hash, calgary_day, created_at) values
  (current_setting('t.house')::uuid, 'b0000000-0000-4000-8000-0000000000b1', gen_random_uuid(), 'old entry', repeat('a', 64), common.calgary_day(now() - interval '31 days'), now() - interval '31 days'),
  (current_setting('t.house')::uuid, 'b0000000-0000-4000-8000-0000000000b1', gen_random_uuid(), 'new entry', repeat('b', 64), common.calgary_day(now() - interval '29 days'), now() - interval '29 days');
insert into market.listings (seller_id, action_id, kind, title, body, price_cents, community_code, calgary_day, ip_hash, created_at) values
  ('a0000000-0000-4000-8000-0000000000a1', gen_random_uuid(), 'sell', 'old listing ip', 'x', 100, 'MAH', common.calgary_day(now() - interval '31 days'), repeat('a', 64), now() - interval '31 days'),
  ('a0000000-0000-4000-8000-0000000000a1', gen_random_uuid(), 'sell', 'new listing ip', 'x', 100, 'MAH', common.calgary_day(now() - interval '29 days'), repeat('b', 64), now() - interval '29 days');

select social.purge_ip_hashes();
select market.purge_ip_hashes();

select is((select ip_hash from social.guestbook where body = 'old entry'), null, 'guestbook: 31 days old is deleted');
select is((select ip_hash from social.guestbook where body = 'new entry'), repeat('b', 64), 'guestbook: 29 days old is kept');
select is((select ip_hash from market.listings where title = 'old listing ip'), null, 'listing: 31 days old is deleted');
select is((select ip_hash from market.listings where title = 'new listing ip'), repeat('b', 64), 'listing: 29 days old is kept');
select is((select count(*)::int from social.guestbook), 2, 'the entries themselves stay');

set local role authenticated;
select throws_ok('select social.purge_ip_hashes()', '42501', null, 'a resident cannot run the guestbook purge');
select throws_ok('select market.purge_ip_hashes()', '42501', null, 'a resident cannot run the listing purge');
reset role;

select * from finish();
rollback;
