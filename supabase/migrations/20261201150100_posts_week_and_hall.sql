-- Module: posts — posts stay 7 Calgary days, and posting waits for the Community Hall
-- (requirement.md v1.55 §14).

create or replace function posts.visible_days()
returns integer
language sql immutable
as $$ select 7 $$;

create or replace function posts.can_post_at(p_uid uuid, p_now timestamptz)
returns jsonb
language plpgsql stable set search_path = ''
as $$
declare
  v_day date := common.calgary_day(p_now);
  v_community uuid;
  v_days integer;
begin
  if p_uid is null then
    return jsonb_build_object('allowed', false, 'reason', 'not_signed_in');
  end if;
  v_community := residency.community_on(p_uid, v_day);
  if v_community is null then
    return jsonb_build_object('allowed', false, 'reason', 'not_verified');
  end if;
  -- the newspaper (and with it posting) opens with the community's Community Hall
  if not gamecore.hall_built(v_community, v_day) then
    return jsonb_build_object('allowed', false, 'reason', 'no_hall', 'community_id', v_community);
  end if;
  if exists (select 1 from posts.posts p where p.author_id = p_uid and p.posted_on = v_day) then
    return jsonb_build_object('allowed', false, 'reason', 'daily_limit', 'community_id', v_community);
  end if;
  v_days := gamecore.active_days(p_uid, v_day);
  return jsonb_build_object(
    'allowed', true,
    'community_id', v_community,
    'active_days', v_days,
    'kinds', to_jsonb(case when v_days >= posts.step3_days() then posts.step2_kinds() || posts.step3_kinds() else posts.step2_kinds() end),
    'next', case when v_days >= posts.step3_days() then null
                 else jsonb_build_object('kinds', to_jsonb(posts.step3_kinds()), 'days', posts.step3_days(), 'to_go', posts.step3_days() - v_days) end
  );
end;
$$;
