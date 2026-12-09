-- Module: common — salted IP hash for abuse checks (requirement.md v2.0 §11, §18).
--
-- IP addresses are never stored. Rows that need an abuse check keep `common.request_ip_hash()`
-- and every module deletes its hashes after 30 days (`common.ip_hash_retention()`).

create extension if not exists pgcrypto with schema extensions;

-- One random salt, generated in the database (never in git). RLS on, no policies, no grants.
create table if not exists common.ip_salt (
  id boolean primary key default true check (id),
  salt bytea not null default extensions.gen_random_bytes(32)
);
alter table common.ip_salt enable row level security;
insert into common.ip_salt (id) values (true) on conflict do nothing;
revoke all on common.ip_salt from public, anon, authenticated;

-- Client IP of the current API request: Cloudflare's header in production, the proxy's headers
-- locally. Null outside an API request (tests, cron).
create or replace function common.request_ip()
returns text
language sql
stable
set search_path = ''
as $$
  with h as (select coalesce(nullif(current_setting('request.headers', true), ''), '{}')::json as j)
  select nullif(btrim(coalesce(
    h.j ->> 'cf-connecting-ip',
    h.j ->> 'x-real-ip',
    split_part(h.j ->> 'x-forwarded-for', ',', 1)
  )), '')
  from h
$$;

-- Salted SHA-256 of the request IP, hex. Null when there is no IP.
create or replace function common.request_ip_hash()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select encode(extensions.digest(s.salt || convert_to(ip.v, 'UTF8'), 'sha256'), 'hex')
  from common.ip_salt s, (select common.request_ip() as v) ip
  where ip.v is not null
$$;

create or replace function common.ip_hash_retention()
returns interval
language sql
immutable
set search_path = ''
as $$ select interval '30 days' $$;

revoke all on function common.request_ip() from public;
revoke all on function common.request_ip_hash() from public;
revoke all on function common.ip_hash_retention() from public;
grant execute on function common.request_ip() to service_role;
grant execute on function common.request_ip_hash() to service_role;
grant execute on function common.ip_hash_retention() to service_role;

-- Scheduled jobs (pg_cron). Each module schedules its own IP-hash purge.
create extension if not exists pg_cron with schema pg_catalog;
