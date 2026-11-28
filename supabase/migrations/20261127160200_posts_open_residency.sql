-- Module: posts — open newspaper, residents' Thanks, report weights (requirement.md v1.54 §14).
--
--   * Posting no longer waits for the Welcome sign (the newspaper is open from the first day).
--   * 👍 Thanks: Verified Residents of the post's community only (problem `not_resident`).
--   * Reports: anyone signed in; a Verified Resident of the post's community counts 2, others 1.
--     A post is hidden at 3 points only when at least one report is from a Verified Resident of
--     that community, so visitors alone (e.g. new anonymous accounts) can never hide a post;
--     those posts are listed for the operator (21).

-- Whether reports have hidden a post (restored posts ignore reports).
create function posts.reported_away(p_post posts.posts)
returns boolean
language sql stable set search_path = ''
as $$
  select not p_post.restored
     and posts.points(p_post.id) >= posts.hide_points()
     and exists (select 1 from posts.reports r where r.post_id = p_post.id and r.points = 2)
$$;

create or replace function posts.feed_at(p_community_id uuid, p_now timestamptz, p_uid uuid)
returns jsonb
language sql stable set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', p.id,
      'kind', p.kind,
      'body', p.body,
      'nickname', coalesce(identity.nickname(p.author_id), 'A neighbour'),
      'days_ago', common.calgary_day(p_now) - p.posted_on,
      'thanks', (select count(*) from posts.thanks t where t.post_id = p.id),
      'mine', p.author_id = p_uid,
      'thanked', exists (select 1 from posts.thanks t where t.post_id = p.id and t.user_id = p_uid),
      'reported', exists (select 1 from posts.reports r where r.post_id = p.id and r.reporter_id = p_uid)
    ) order by p.posted_on desc, p.created_at desc), '[]'::jsonb)
  from posts.posts p
  where p.community_id = p_community_id
    and p.posted_on > common.calgary_day(p_now) - posts.visible_days()
    and p.posted_on <= common.calgary_day(p_now)
    and not p.deleted and not p.hidden
    and not posts.reported_away(p)
$$;

create or replace function posts.visible_post(p_post_id uuid, p_now timestamptz)
returns posts.posts
language sql stable set search_path = ''
as $$
  select p.* from posts.posts p
  where p.id = p_post_id
    and p.posted_on > common.calgary_day(p_now) - posts.visible_days()
    and not p.deleted and not p.hidden
    and not posts.reported_away(p)
$$;

create or replace function posts.report_at(p_uid uuid, p_post_id uuid, p_now timestamptz)
returns jsonb
language plpgsql set search_path = ''
as $$
declare
  v_post posts.posts := posts.visible_post(p_post_id, p_now);
  v_day date := common.calgary_day(p_now);
begin
  if p_uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  if v_post.id is null then
    return jsonb_build_object('ok', false, 'problem', 'not_found');
  end if;
  if v_post.author_id = p_uid then
    return jsonb_build_object('ok', false, 'problem', 'own');
  end if;
  if exists (select 1 from posts.report_blocks b where b.user_id = p_uid) then
    return jsonb_build_object('ok', false, 'problem', 'blocked');
  end if;
  if exists (select 1 from posts.reports r where r.post_id = p_post_id and r.reporter_id = p_uid) then
    return jsonb_build_object('ok', true);
  end if;
  perform pg_advisory_xact_lock(hashtextextended('posts.reporter:' || p_uid::text, 0));
  if (select count(*) from posts.reports r where r.reporter_id = p_uid and r.reported_on = v_day) >= posts.reports_per_day() then
    return jsonb_build_object('ok', false, 'problem', 'limit');
  end if;
  insert into posts.reports (post_id, reporter_id, points, reported_on)
  values (p_post_id, p_uid,
          case when residency.community_on(p_uid, v_day) is not distinct from v_post.community_id then 2 else 1 end,
          v_day)
  on conflict do nothing;
  -- Reporting and thanking contradict each other: a report takes back my thanks.
  delete from posts.thanks where post_id = p_post_id and user_id = p_uid;
  return jsonb_build_object('ok', true);
end;
$$;

-- {ok, thanks} or {ok: false, problem: not_found|own|reported|not_resident}.
create or replace function posts.thank_at(p_uid uuid, p_post_id uuid, p_now timestamptz)
returns jsonb
language plpgsql set search_path = ''
as $$
declare
  v_post posts.posts := posts.visible_post(p_post_id, p_now);
begin
  if p_uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  if v_post.id is null then
    return jsonb_build_object('ok', false, 'problem', 'not_found');
  end if;
  if v_post.author_id = p_uid then
    return jsonb_build_object('ok', false, 'problem', 'own');
  end if;
  if residency.community_on(p_uid, common.calgary_day(p_now)) is distinct from v_post.community_id then
    return jsonb_build_object('ok', false, 'problem', 'not_resident');
  end if;
  if exists (select 1 from posts.reports r where r.post_id = p_post_id and r.reporter_id = p_uid) then
    return jsonb_build_object('ok', false, 'problem', 'reported');
  end if;
  insert into posts.thanks (post_id, user_id) values (p_post_id, p_uid) on conflict do nothing;
  return jsonb_build_object('ok', true, 'thanks', (select count(*) from posts.thanks t where t.post_id = p_post_id));
end;
$$;

-- Whether this player may post today, and where (no Welcome sign gate any more).
-- {allowed, reason?, community_id?, kinds?, active_days?, next?: {kinds, days, to_go}}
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

-- Operator (21): visible posts that visitors alone reported to 3+ points (not hidden by that).
create function posts.visitor_reported(p_now timestamptz)
returns jsonb
language sql stable set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', p.id, 'community_id', p.community_id, 'kind', p.kind, 'body', p.body,
      'posted_on', p.posted_on, 'points', posts.points(p.id)
    ) order by p.posted_on desc, p.created_at desc), '[]'::jsonb)
  from posts.posts p
  where p.posted_on > common.calgary_day(p_now) - posts.visible_days()
    and not p.deleted and not p.hidden and not p.restored
    and posts.points(p.id) >= posts.hide_points()
    and not exists (select 1 from posts.reports r where r.post_id = p.id and r.points = 2)
$$;

revoke all on all functions in schema posts from public, anon, authenticated;

comment on function public.posts_report(uuid) is
  'Report a post (once; at most 3 reports a day). Verified Residents of the post''s community count 2 points, others 1; 3 points hide it only when one of the reports is from a Verified Resident of that community. {ok: false, problem: not_found|own|blocked|limit}.';
comment on function public.posts_thank(uuid) is
  'Thank a post (once; Verified Residents of its community). {ok: false, problem: not_found|own|reported|not_resident}.';
comment on function public.posts_create(text, text) is
  'Post local news in my community (Verified Residents, 1 per Calgary day; kinds open by active days). {ok: false, problem: not_verified|daily_limit|kind|kind_locked|length|link|phone|address|blocked}.';
