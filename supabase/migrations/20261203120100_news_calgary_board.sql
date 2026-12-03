-- Module: news — the Calgary Board (requirement.md v1.59 §9, §11): the operator's announcements
-- for everyone on the World Map, with a kind (notice, event, maintenance), written by operators in
-- the admin screen instead of with SQL. The newspaper keeps showing them at its top.

alter table news.announcements add column kind text not null default 'notice' check (kind in ('notice', 'event', 'maintenance'));
alter table news.announcements add column ended_at timestamptz;

-- Announcements showing on a Calgary day: started, not past their end date, not taken down.
create function news.board_at(p_now timestamptz)
returns jsonb
language sql stable set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'kind', a.kind, 'title', a.title, 'body', a.body, 'starts_on', a.starts_on, 'ends_on', a.ends_on)
           order by a.starts_on desc, a.id desc), '[]'::jsonb)
  from news.announcements a
  where a.ended_at is null and a.starts_on <= common.calgary_day(p_now)
    and (a.ends_on is null or a.ends_on >= common.calgary_day(p_now))
$$;

-- Operators: every announcement (also future and ended ones), newest first.
create function news.admin_list_at(p_uid uuid)
returns jsonb
language plpgsql stable set search_path = ''
as $$
begin
  if not admin.is_operator(p_uid) then
    raise exception 'operators only' using errcode = '42501';
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'kind', a.kind, 'title', a.title, 'body', a.body, 'starts_on', a.starts_on,
      'ends_on', a.ends_on, 'ended', a.ended_at is not null) order by a.starts_on desc, a.id desc) from news.announcements a), '[]'::jsonb);
end;
$$;

-- Operators: add (p_id null) or edit an announcement. {ok: false, problem: title|body|kind|dates} when not allowed.
create function news.admin_save_at(p_uid uuid, p_id bigint, p_kind text, p_title text, p_body text, p_starts_on date, p_ends_on date)
returns jsonb
language plpgsql set search_path = ''
as $$
declare
  v_title text := btrim(coalesce(p_title, ''));
  v_body text := btrim(coalesce(p_body, ''));
  v_id bigint;
begin
  if not admin.is_operator(p_uid) then
    raise exception 'operators only' using errcode = '42501';
  end if;
  if p_kind is null or p_kind not in ('notice', 'event', 'maintenance') then return jsonb_build_object('ok', false, 'problem', 'kind'); end if;
  if char_length(v_title) not between 1 and 80 then return jsonb_build_object('ok', false, 'problem', 'title'); end if;
  if char_length(v_body) > 500 then return jsonb_build_object('ok', false, 'problem', 'body'); end if;
  if p_starts_on is null or (p_ends_on is not null and p_ends_on < p_starts_on) then return jsonb_build_object('ok', false, 'problem', 'dates'); end if;
  if p_id is null then
    insert into news.announcements (kind, title, body, starts_on, ends_on) values (p_kind, v_title, v_body, p_starts_on, p_ends_on) returning id into v_id;
  else
    update news.announcements set kind = p_kind, title = v_title, body = v_body, starts_on = p_starts_on, ends_on = p_ends_on where id = p_id returning id into v_id;
    if v_id is null then return jsonb_build_object('ok', false, 'problem', 'not_found'); end if;
  end if;
  return jsonb_build_object('ok', true, 'id', v_id);
end;
$$;

-- Operators: take an announcement down now (kept for the record).
create function news.admin_end_at(p_uid uuid, p_id bigint, p_now timestamptz)
returns jsonb
language plpgsql set search_path = ''
as $$
begin
  if not admin.is_operator(p_uid) then
    raise exception 'operators only' using errcode = '42501';
  end if;
  update news.announcements set ended_at = p_now where id = p_id and ended_at is null;
  return jsonb_build_object('ok', found);
end;
$$;

revoke all on function news.board_at(timestamptz) from public, anon, authenticated;
revoke all on function news.admin_list_at(uuid) from public, anon, authenticated;
revoke all on function news.admin_save_at(uuid, bigint, text, text, text, date, date) from public, anon, authenticated;
revoke all on function news.admin_end_at(uuid, bigint, timestamptz) from public, anon, authenticated;

-- API -------------------------------------------------------------------------------------------

create function public.news_calgary_board()
returns jsonb
language sql stable security definer set search_path = ''
as $$ select jsonb_build_object('calgary_day', common.calgary_day(now()), 'posts', news.board_at(now())) $$;
comment on function public.news_calgary_board() is
  'Calgary Board (World Map): {calgary_day (for the map''s season), posts: [{id, kind notice|event|maintenance, title, body, starts_on, ends_on}] showing today, newest first}. Anyone.';
revoke all on function public.news_calgary_board() from public;
grant execute on function public.news_calgary_board() to anon, authenticated;

create function public.news_admin_announcements()
returns jsonb
language sql stable security definer set search_path = ''
as $$ select news.admin_list_at(auth.uid()) $$;
comment on function public.news_admin_announcements() is 'Operators: every announcement with {ended}. Others: 42501.';
revoke all on function public.news_admin_announcements() from public;
grant execute on function public.news_admin_announcements() to authenticated;

create function public.news_admin_save_announcement(p_id bigint, p_kind text, p_title text, p_body text, p_starts_on date, p_ends_on date default null)
returns jsonb
language sql volatile security definer set search_path = ''
as $$ select news.admin_save_at(auth.uid(), p_id, p_kind, p_title, p_body, p_starts_on, p_ends_on) $$;
comment on function public.news_admin_save_announcement(bigint, text, text, text, date, date) is
  'Operators: add (p_id null) or edit an announcement. {ok, id} or {ok: false, problem: kind|title|body|dates|not_found}. Others: 42501.';
revoke all on function public.news_admin_save_announcement(bigint, text, text, text, date, date) from public;
grant execute on function public.news_admin_save_announcement(bigint, text, text, text, date, date) to authenticated;

create function public.news_admin_end_announcement(p_id bigint)
returns jsonb
language sql volatile security definer set search_path = ''
as $$ select news.admin_end_at(auth.uid(), p_id, now()) $$;
comment on function public.news_admin_end_announcement(bigint) is 'Operators: take an announcement down now. Others: 42501.';
revoke all on function public.news_admin_end_announcement(bigint) from public;
grant execute on function public.news_admin_end_announcement(bigint) to authenticated;

-- The newspaper leaves out announcements taken down, and names their kind.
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
      select jsonb_agg(jsonb_build_object('kind', a.kind, 'title', a.title, 'body', a.body) order by a.starts_on desc, a.id desc)
      from (select * from news.announcements a
            where a.ended_at is null and a.starts_on <= v_day and (a.ends_on is null or a.ends_on >= v_day)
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
