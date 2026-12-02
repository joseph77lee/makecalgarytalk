-- Module: gamecore — interface for news and posts: whether a community has built its Community
-- Hall (requirement.md v1.55 §7.6, §11, §14: the newspaper and posting open with the Hall).

create function gamecore.hall_built(p_community_id uuid, p_day date)
returns boolean
language sql stable set search_path = ''
as $$
  select gamecore.built_level(p_community_id, 'community-hall', p_day) > 0
$$;
revoke all on function gamecore.hall_built(uuid, date) from public, anon, authenticated;
