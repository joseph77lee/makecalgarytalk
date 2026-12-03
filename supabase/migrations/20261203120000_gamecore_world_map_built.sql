-- World Map diorama (requirement.md v1.59 §9): each settled community shows its own island, so the
-- status list also names the places built on its build map (`built`, keys) and the ones under
-- construction (`building`). Taken from the snapshot, like the level.
create or replace function gamecore.world_map()
returns jsonb
language sql stable set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'code', c.code,
      'id', c.id,
      'level', coalesce((s.state -> 'community' ->> 'level')::integer, 0),
      'vitality', s.state -> 'community' -> 'vitality',
      'residents', coalesce((s.state -> 'community' ->> 'residents')::integer, 0),
      'landmark', case when coalesce((s.state -> 'community' ->> 'level')::integer, 0) >= 4 then
        (select b ->> 'key' from jsonb_array_elements(s.state -> 'buildings') b
          where b ->> 'track' = 'persona' and (b ->> 'step')::integer = 4 limit 1)
        end,
      'built', coalesce((select jsonb_agg(b ->> 'key' order by b ->> 'key') from jsonb_array_elements(s.state -> 'buildings') b
          where b ->> 'status' = 'built'), '[]'::jsonb),
      'building', coalesce((select jsonb_agg(b ->> 'key' order by b ->> 'key') from jsonb_array_elements(s.state -> 'buildings') b
          where b ->> 'status' = 'building'), '[]'::jsonb)
    ) order by c.code), '[]'::jsonb)
  from gamecore.communities c
  left join gamecore.community_snapshots s on s.community_id = c.id
$$;
revoke all on function gamecore.world_map() from public, anon, authenticated;

comment on function public.gamecore_world_map() is
  'World Map: [{code, id, level 0-4, vitality, residents, landmark, built: [keys], building: [keys]}] for every community (no snapshot yet = level 0, nothing built).';
