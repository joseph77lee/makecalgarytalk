-- LOCAL DEVELOPMENT ONLY. Never run against production (M32 Loading & Performance).
-- "Full city": every community's World Map snapshot shows it settled, at level 4, with 60
-- residents and every place on its build map built, so the World Map can be measured at its
-- heaviest. Only the snapshots are faked (no actions, members or projects are written).
--
--   docker exec -i supabase_db_makecalgarytalk psql -U postgres < supabase/snippets/full_city.sql
--
-- The 5-minute snapshot job rebuilds the communities that really have residents, and opening a
-- community's island rebuilds its own snapshot from real data; run this again after either.
-- Undo: supabase/snippets/full_city_undo.sql (or `supabase db reset`).

insert into gamecore.community_snapshots (community_id, calgary_day, built_at, state)
select c.id, common.calgary_day(now()), now(), gamecore.community_snapshot_at(c.id, now())
from gamecore.communities c
on conflict (community_id) do nothing;

update gamecore.community_snapshots s
set state = jsonb_set(
      jsonb_set(
        jsonb_set(jsonb_set(s.state, '{community,level}', '4'), '{community,residents}', '60'),
        '{community,settled}', 'true'),
      '{buildings}',
      coalesce((select jsonb_agg(b || '{"status": "built", "progress": 1, "remaining": null}'::jsonb)
                from jsonb_array_elements(s.state -> 'buildings') b), '[]'::jsonb)),
    built_at = now();

select count(*) as communities,
       sum(jsonb_array_length(state -> 'buildings')) as places_built
from gamecore.community_snapshots;
