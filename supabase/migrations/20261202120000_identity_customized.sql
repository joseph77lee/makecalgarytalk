-- Module: identity — the profile tells whether the player ever saved the look form
-- (requirement.md v1.57 §5.3: the guide's "Make your villager" card shows ✓, and the starter hint
-- "Tap your face at the top…" stops). The first profile is made automatically with a random look
-- (created_at = updated_at); any later save moves updated_at.

create or replace function identity.profile_at(p_uid uuid, p_now timestamptz)
returns jsonb
language sql stable set search_path = ''
as $$
  select jsonb_build_object(
    'calgary_day', common.calgary_day(p_now),
    'is_anonymous', coalesce((select u.is_anonymous from auth.users u where u.id = p_uid), true),
    'profile', (select jsonb_build_object('nickname', p.nickname, 'shirt', p.shirt, 'look', p.look) from identity.profiles p where p.user_id = p_uid),
    'changes_seen_today', coalesce((select p.changes_seen_on = common.calgary_day(p_now) from identity.profiles p where p.user_id = p_uid), false),
    'customized', coalesce((select p.updated_at > p.created_at from identity.profiles p where p.user_id = p_uid), false)
  )
$$;
revoke all on function identity.profile_at(uuid, timestamptz) from public, anon, authenticated;
