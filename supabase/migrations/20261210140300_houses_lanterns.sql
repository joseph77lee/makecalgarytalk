-- Module: houses — answer-streak lanterns in front of the house (requirement.md v2.1 §8.1).

create or replace function houses.house_json(h houses.houses)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with l as (select houses.level_of(h.user_id) as level)
  select jsonb_build_object(
    'id', h.id,
    'owner_name', accounts.display_name_of(h.user_id),
    'community_code', accounts.community_of(h.user_id),
    'community_name', communities.name_of(accounts.community_of(h.user_id)),
    'level', l.level,
    'level_name', (select name from houses.levels() where level = l.level),
    'era', houses.current_era(),
    'asset_key', 'house.' || houses.current_era() || '.lv' || l.level,
    'colour', case when l.level >= 3 then h.colour end,
    'house_name', case when l.level >= 6 then h.house_name end,
    'status_line', h.status_line,
    'dormant', houses.is_dormant(h.user_id),
    'slot_seed', houses.slot_seed(h.id),
    'lanterns', questions.streak_of(h.user_id)
  )
  from l
$$;
