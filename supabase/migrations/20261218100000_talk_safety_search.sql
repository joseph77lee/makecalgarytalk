-- Module: talk — add Safety category and server-side board search (requirement.md v2.8 §7.2, §7.3).
-- Safety posts cover road hazards, wildlife, outages, and neighbourhood alerts; they earn the same
-- Materials as General/Question posts (20+ chars, daily cap 3).

alter table talk.posts drop constraint if exists posts_category_check;
alter table talk.posts add constraint posts_category_check
  check (category in ('general', 'question', 'event', 'safety', 'market'));

create or replace function public.talk_create_post(action_id uuid, category text, body text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := talk.require_writer();
  lim record;
  today date := common.calgary_day(now());
  cleaned text := btrim(coalesce(body, ''));
  existing talk.posts;
  p talk.posts;
  earned integer := 0;
begin
  select * into lim from talk.limits();
  select * into existing from talk.posts where author_id = uid and talk.posts.action_id = talk_create_post.action_id;
  if found then
    return jsonb_build_object('post', talk.post_json(existing, uid), 'earned', 0);
  end if;
  if category = 'market' then
    raise exception 'the market opens when the railway arrives' using errcode = '22023';
  end if;
  if category is null or category not in ('general', 'question', 'event', 'safety') then
    raise exception 'unknown category' using errcode = '22023';
  end if;
  if char_length(cleaned) < 1 or char_length(cleaned) > 2000 then
    raise exception 'a post is 1 to 2000 characters' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('talk:' || uid::text, 0));
  if (select count(*) from talk.posts where author_id = uid and calgary_day = today) >= lim.posts_per_day then
    raise exception 'that is enough posts for today' using errcode = '54000';
  end if;

  insert into talk.posts (author_id, action_id, category, community_code, body, ip_hash, calgary_day)
  values (uid, talk_create_post.action_id, category, accounts.community_of(uid), cleaned,
          common.request_ip_hash(), today)
  returning * into p;

  if char_length(cleaned) >= lim.min_earning_chars then
    earned := materials.grant(uid, case when category = 'event' then 'event_post' else 'post' end, p.id);
  end if;
  return jsonb_build_object('post', talk.post_json(p, uid), 'earned', earned);
end
$$;

comment on function public.talk_create_post(uuid, text, text) is
  'Adds a post (general, question, event, safety) to the stream, tagged with my community; returns the post and Materials earned.';

-- Replace talk_board cleanly (drop old 4-arg signature so calls with defaults stay unambiguous).
drop function if exists public.talk_board(text, text, uuid, integer);

create or replace function public.talk_board(community text default null, category text default null,
                                             before uuid default null, page_size integer default 20,
                                             search text default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  cursor_at timestamptz;
  cursor_id uuid;
  n integer := least(greatest(coalesce(page_size, 20), 1), (select page_max from talk.limits()));
  qtext text := btrim(coalesce(search, ''));
  pattern text;
begin
  if category is not null and category not in ('general', 'question', 'event', 'safety') then
    raise exception 'unknown category' using errcode = '22023';
  end if;
  if community is not null and not communities.exists(community) then
    raise exception 'unknown community' using errcode = '22023';
  end if;
  if before is not null then
    select created_at, id into cursor_at, cursor_id from talk.posts where id = before;
  end if;
  if qtext <> '' then
    -- Escape LIKE wildcards so user input searches literally.
    pattern := '%' || replace(replace(replace(left(qtext, 100), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  end if;

  return coalesce((
    select jsonb_agg(talk.post_json(p, uid) order by p.created_at desc, p.id desc)
    from talk.posts p
    where p.id in (
      select q.id
      from talk.posts q
      where talk.visible(q, uid)
        and q.group_id is null
        and q.category <> 'market'
        and (community is null or q.community_code = community)
        and (talk_board.category is null or q.category = talk_board.category)
        and (pattern is null
             or q.body ilike pattern escape '\'
             or coalesce(q.place_name, '') ilike pattern escape '\'
             or coalesce(q.prompt, '') ilike pattern escape '\')
        and (cursor_at is null or (q.created_at, q.id) < (cursor_at, cursor_id))
      order by q.created_at desc, q.id desc
      limit n
    )
  ), '[]'::jsonb);
end
$$;

comment on function public.talk_board(text, text, uuid, integer, text) is
  'A page of the main stream, newest first: all posts (Fort Calgary) or one community''s (its hall), optionally filtered by category and literal search text; `before` is the last post id of the previous page.';

revoke all on function public.talk_board(text, text, uuid, integer, text) from public;
grant execute on function public.talk_board(text, text, uuid, integer, text) to anon, authenticated;
