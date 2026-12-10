-- LOCAL DEVELOPMENT ONLY (never production): residents in several communities so the map shows
-- stages, a small hall (BNF), an independent village (HIL) and a union village (MAH + AUB).
-- Run after `supabase db reset`, then dev-seed-construction.sql:
--   docker exec -i $(docker ps --format '{{.Names}}' | grep supabase_db) psql -U postgres < supabase/dev/dev-seed-stages.sql
-- Test residents have emails ending in @stage.local.
create or replace function pg_temp.add(p_code text, n integer) returns void language plpgsql as $$
declare u uuid;
begin
  for i in 1..n loop
    u := gen_random_uuid();
    insert into auth.users (id, aud, role, email, created_at, updated_at)
    values (u, 'authenticated', 'authenticated', u::text || '@stage.local', now() - interval '40 days', now());
    insert into accounts.profiles (user_id, display_name, community_code) values (u, p_code || ' neighbour ' || i, p_code);
    insert into talk.activity (user_id, calgary_day) values (u, common.calgary_day(now()));
  end loop;
end $$;
select pg_temp.add('MAH', 14);
select pg_temp.add('AUB', 10);
select pg_temp.add('BNF', 5);
select pg_temp.add('HIL', 25);
select pg_temp.add('DOV', 3);
select communities.refresh(true);
select code, stage, active, union_id is not null as in_union from communities.stages order by code;
insert into talk.activity (user_id, calgary_day) select id, common.calgary_day(now()) from auth.users where email in ('dev@makecalgarytalk.local','dev2@makecalgarytalk.local') on conflict do nothing;
select communities.refresh(true);
