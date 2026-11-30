-- Module: news — every newspaper is readable from the first day (requirement.md v1.54 §11).
--
--   * No Welcome sign gate: lines, posts, yesterday's question and the community board are there
--     for every community and every reader (visitors included). `locked` is always null (kept
--     for older clients).
--   * `resident`: whether the reader is a Verified Resident of this community (Thanks, today's
--     question and posting are theirs, §14); the page shows its first-edition line when there is
--     no news yet.

create or replace function news.newspaper_at(p_community_id uuid, p_now timestamptz, p_uid uuid)
returns jsonb
language plpgsql set search_path = ''
as $$
declare
  v_day date := common.calgary_day(p_now);
  v_state jsonb := gamecore.community_state_at(p_community_id, p_now, null);
  v_lines jsonb;
  v_can jsonb := posts.can_post_at(p_uid, p_now);
begin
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
    'resident', p_uid is not null and residency.community_on(p_uid, v_day) is not distinct from p_community_id,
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

revoke all on all functions in schema news from public, anon, authenticated;

comment on function public.news_get_newspaper(uuid) is
  'Today''s community newspaper, readable by everyone from the first day: announcements, yesterday''s new neighbours and farewells, residents'' local news posts, whether I am a Verified Resident here, whether I can post here (with the kinds open to me and the next step), yesterday''s today''s-question result for the community, and the community board.';
