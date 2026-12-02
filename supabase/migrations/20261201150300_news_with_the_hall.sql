-- Module: news — the newspaper opens with the Community Hall (requirement.md v1.55 §11).
-- Before the Hall is built a community's newspaper is locked: `locked = 'community_hall'` and no
-- content (the build map shows the Hall as what opens it). Once built it is read by everyone;
-- Thanks and posting stay with the community's Verified Residents (posts, §14).

create or replace function news.newspaper_at(p_community_id uuid, p_now timestamptz, p_uid uuid)
returns jsonb
language plpgsql set search_path = ''
as $$
declare
  v_day date := common.calgary_day(p_now);
  v_state jsonb := gamecore.community_state_at(p_community_id, p_now, null);
  v_lines jsonb;
  v_can jsonb;
  v_resident boolean := p_uid is not null and residency.community_on(p_uid, v_day) is not distinct from p_community_id;
begin
  if not gamecore.hall_built(p_community_id, v_day) then
    return jsonb_build_object(
      'calgary_day', v_day,
      'community', v_state -> 'community' ->> 'name',
      'locked', 'community_hall',
      'resident', v_resident,
      'announcements', '[]'::jsonb,
      'lines', '[]'::jsonb,
      'posts', '[]'::jsonb,
      'can_post', jsonb_build_object('allowed', false, 'reason', 'no_hall'),
      'question', null,
      'board', jsonb_build_object('open', false, 'roadmap', '[]'::jsonb)
    );
  end if;

  v_can := posts.can_post_at(p_uid, p_now);
  select e.lines into v_lines from news.editions e where e.community_id = p_community_id and e.calgary_day = v_day;
  if v_lines is null then
    v_lines := news.lines_at(p_community_id, p_now);
    insert into news.editions (community_id, calgary_day, lines) values (p_community_id, v_day, v_lines)
    on conflict do nothing;
    select e.lines into v_lines from news.editions e where e.community_id = p_community_id and e.calgary_day = v_day;
  end if;

  return jsonb_build_object(
    'calgary_day', v_day,
    'community', v_state -> 'community' ->> 'name',
    'locked', null,
    'resident', v_resident,
    'announcements', coalesce((
      select jsonb_agg(jsonb_build_object('title', a.title, 'body', a.body) order by a.starts_on desc, a.id desc)
      from (select * from news.announcements a
            where a.starts_on <= v_day and (a.ends_on is null or a.ends_on >= v_day)
            order by a.starts_on desc, a.id desc limit 5) a), '[]'::jsonb),
    'lines', coalesce(v_lines, '[]'::jsonb),
    -- Local news written by residents (live, not stored with the edition).
    'posts', posts.feed_at(p_community_id, p_now, p_uid),
    'can_post', case when (v_can ->> 'community_id') is distinct from p_community_id::text
                     and (v_can ->> 'reason') is distinct from 'not_signed_in'
                     and (v_can ->> 'reason') is distinct from 'not_verified'
                     then jsonb_build_object('allowed', false, 'reason', 'other_community')
                     else v_can - 'community_id' end,
    -- Yesterday's today's-question result for this community (counts only), or null.
    'question', questions.yesterday_at(p_community_id, p_now),
    'board', jsonb_build_object(
      'open', true,
      'roadmap', coalesce((
        select jsonb_agg(jsonb_build_object('title', r.title, 'detail', r.detail) order by r.position)
        from news.roadmap r where not r.done), '[]'::jsonb)
    )
  );
end;
$$;
