-- LOCAL DEVELOPMENT ONLY. Never run against production (M33 tourist-map prototype).
-- "Mixed city": every community's World Map snapshot gets a development level 0-4 (a fixed hash
-- of its code), residents to match, and communities at levels 1-3 one place under construction,
-- so the map shows every stage side by side. Only the snapshots are faked.
--
--   docker exec -i supabase_db_makecalgarytalk psql -U postgres < supabase/snippets/mixed_city.sql
--
-- Same caveats as full_city.sql (the 5-minute job and opening an island rebuild real snapshots).
-- Undo: supabase/snippets/full_city_undo.sql.

insert into gamecore.community_snapshots (community_id, calgary_day, built_at, state)
select c.id, common.calgary_day(now()), now(), gamecore.community_snapshot_at(c.id, now())
from gamecore.communities c
on conflict (community_id) do nothing;

with lv as (
  select s.community_id, abs(hashtext(c.code)) % 5 as level
  from gamecore.community_snapshots s join gamecore.communities c on c.id = s.community_id
)
update gamecore.community_snapshots s
set state = jsonb_set(
      jsonb_set(
        jsonb_set(jsonb_set(s.state, '{community,level}', to_jsonb(lv.level)),
          '{community,residents}', to_jsonb((array[0, 2, 8, 20, 60])[lv.level + 1])),
        '{community,settled}', to_jsonb(lv.level > 0)),
      '{buildings}',
      coalesce((
        select jsonb_agg(case
            when lv.level = 0 then b || '{"status": "locked", "progress": 0}'::jsonb
            when lv.level between 1 and 3 and ord = 3 then b || '{"status": "building", "progress": 0.4}'::jsonb
            else b || '{"status": "built", "progress": 1, "remaining": null}'::jsonb
          end order by ord)
        from jsonb_array_elements(s.state -> 'buildings') with ordinality as t(b, ord)), '[]'::jsonb)),
    built_at = now()
from lv
where lv.community_id = s.community_id;

select (state -> 'community' ->> 'level') as level, count(*) as communities
from gamecore.community_snapshots group by 1 order by 1;
