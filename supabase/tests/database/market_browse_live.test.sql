-- Module: market — live Browse signal (requirement v2.33 §13.3, §19.4): which changes signal, that the
-- payload is empty, and who may receive it. Skipped where the Realtime service is not running (CI).
begin;
select plan(13);

delete from market.note_reports; delete from market.reports; delete from market.watchers; delete from market.no_shows;
update market.listings set reserved_trade_id = null, done_trade_id = null;
delete from market.reviews; delete from market.trades; delete from market.listings; delete from market.adults;
delete from verification.verified;
update eras.settings set market_override = true;

insert into auth.users (id, aud, role, email, created_at, updated_at) values
  ('a1000000-0000-4000-8000-0000000000a1', 'authenticated', 'authenticated', 'ann@bl.local', now() - interval '30 days', now()),
  ('b1000000-0000-4000-8000-0000000000b1', 'authenticated', 'authenticated', 'ben@bl.local', now() - interval '30 days', now());
insert into accounts.profiles (user_id, display_name, community_code) values
  ('a1000000-0000-4000-8000-0000000000a1', 'Annbl', 'MAH'), ('b1000000-0000-4000-8000-0000000000b1', 'Benbl', 'MAH');
insert into verification.verified (user_id, community_code, calgary_day)
select user_id, community_code, common.calgary_day(now()) from accounts.profiles where display_name in ('Annbl', 'Benbl');
insert into market.adults (user_id, wording_version) select user_id, 'v1' from accounts.profiles where display_name in ('Annbl', 'Benbl');

create temp table ids (k text primary key, v uuid);
grant all on ids to authenticated, anon;
create or replace function pg_temp.v(k text) returns uuid language sql as $$ select v from ids where k = $1 $$;
create or replace function pg_temp.as_user(u text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true) $$;
create or replace function pg_temp.has_rt() returns boolean language sql as $$
  select to_regprocedure('realtime.send(jsonb,text,text,boolean)') is not null $$;
create or replace function pg_temp.signals() returns int language plpgsql security definer as $$
declare n int;
begin
  if not pg_temp.has_rt() then return 0; end if;
  execute 'select count(*)::int from realtime.messages where topic = ''market:listings''' into n;
  return n;
end $$;
-- The number of signals since the last call.
create temp table seen (n int); insert into seen values (pg_temp.signals());
create or replace function pg_temp.fresh() returns int language plpgsql security definer as $$
declare was int; n int := pg_temp.signals();
begin select s.n into was from seen s; update seen set n = pg_temp.signals(); return n - was; end $$;
create or replace function pg_temp.check_fresh(expected int, what text) returns text language plpgsql as $$
begin
  if not pg_temp.has_rt() then return skip('Realtime not running', 1); end if;
  return is(pg_temp.fresh(), expected, what);
end $$;

select pg_temp.as_user('a1000000-0000-4000-8000-0000000000a1');
insert into ids select 'lamp', (public.market_create_listing(gen_random_uuid(), 'sell', 'Live lamp', 'A lamp', 2000) -> 'listing' ->> 'id')::uuid;
select pg_temp.check_fresh(1, 'a new listing signals once');
select pg_temp.as_user('b1000000-0000-4000-8000-0000000000b1');
insert into ids select 't', (public.market_start_trade(gen_random_uuid(), pg_temp.v('lamp'), 'Still there?') ->> 'id')::uuid;
select pg_temp.check_fresh(0, 'a private chat never signals the list');
select pg_temp.as_user('a1000000-0000-4000-8000-0000000000a1');
select public.market_reserve(pg_temp.v('t'));
select pg_temp.check_fresh(1, 'reserving signals');
select public.market_release(pg_temp.v('t'));
select pg_temp.check_fresh(1, 'opening again signals');
update market.listings set hidden_at = now() where id = pg_temp.v('lamp');
select pg_temp.check_fresh(1, 'hiding signals');
update market.listings set hidden_at = null where id = pg_temp.v('lamp');
select pg_temp.check_fresh(1, 'restoring signals');
select public.market_complete(pg_temp.v('lamp'), pg_temp.v('t'), 1800);
select pg_temp.check_fresh(1, 'sold signals once');
update market.listings set sold_cents = 1700 where id = pg_temp.v('lamp');
select pg_temp.check_fresh(0, 'a change nobody sees on Browse does not');
delete from market.trades where id = pg_temp.v('t');
select pg_temp.fresh();
delete from market.listings where id = pg_temp.v('lamp');
select pg_temp.check_fresh(1, 'a deleted listing (a deleted account) signals');

create or replace function pg_temp.payload_clean() returns boolean language plpgsql security definer as $$
declare ok boolean;
begin
  execute 'select bool_and(payload - ''id'' = ''{}''::jsonb and private) from realtime.messages where topic = ''market:listings''' into ok;
  return ok;
end $$;
select case when pg_temp.has_rt() then ok(pg_temp.payload_clean(), 'the signal carries nothing, on a private channel') else skip('Realtime not running', 1) end;

-- Who may receive: visitors and residents on this topic only.
create or replace function pg_temp.sees(p_topic text) returns int language plpgsql as $$
declare n int;
begin
  if not pg_temp.has_rt() then return null; end if;
  perform set_config('realtime.topic', p_topic, true);
  execute 'select count(*)::int from realtime.messages where topic = $1' into n using p_topic;
  return n;
end $$;
set local role anon;
select set_config('request.jwt.claims', '{"role": "anon"}', true);
select case when pg_temp.has_rt() then cmp_ok(pg_temp.sees('market:listings'), '>', 0, 'a visitor may listen to the list') else skip('Realtime not running', 1) end;
select case when pg_temp.has_rt() then is(pg_temp.sees('market:user:a1000000-0000-4000-8000-0000000000a1'), 0, 'but never to a resident''s trades') else skip('Realtime not running', 1) end;
create or replace function pg_temp.try_send() returns text language plpgsql as $$
begin
  execute 'insert into realtime.messages (topic, extension, payload, event, private) values (''market:listings'', ''broadcast'', ''{}'', ''listings_changed'', true)';
  return 'sent';
exception when others then return sqlstate;
end $$;
select case when pg_temp.has_rt() then is(pg_temp.try_send(), '42501', 'and nobody can broadcast on it') else skip('Realtime not running', 1) end;
reset role;
select * from finish();
rollback;
