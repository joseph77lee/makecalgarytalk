-- Module: talk — daily-question answers are posts in the stream (requirement.md v2.1 §7, §8.1).
--
-- An answer carries the question code, a copy of the question text (so talk needs no lookup into
-- the questions module) and an optional public place name (a signpost on the map later).

alter table talk.posts
  add column if not exists question_code text,
  add column if not exists prompt text,
  add column if not exists place_name text check (place_name is null or char_length(place_name) between 2 and 60);

create index if not exists posts_question on talk.posts (question_code, calgary_day) where question_code is not null;

-- Public post JSON gains the question and the place.
create or replace function talk.post_json(p talk.posts, p_viewer uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', p.id,
    'category', p.category,
    'body', p.body,
    'author_name', accounts.display_name_of(p.author_id),
    -- coalesce: anonymous viewers (null) get false, not null.
    'mine', coalesce(p.author_id = p_viewer, false),
    'community_code', p.community_code,
    'community_name', communities.name_of(p.community_code),
    'day', p.calgary_day,
    'days_ago', common.calgary_day(now()) - p.calgary_day,
    'helpful_count', (select count(*) from talk.reactions r where r.post_id = p.id),
    'comment_count', (select count(*) from talk.comments c where c.post_id = p.id and c.removed_at is null),
    'i_helpful', exists (select 1 from talk.reactions r where r.post_id = p.id and r.user_id = p_viewer),
    'popular', p.popular_at is not null,
    'hidden', p.hidden_at is not null,
    'question', p.prompt,
    'place_name', p.place_name
  )
$$;

-- Internal: add an answer for a writer (checks done by the questions module). Idempotent by
-- action ID; returns the post and the Materials earned (daily answer: 5, cap 1, 20+ characters).
create or replace function talk.add_answer(p_user uuid, p_action_id uuid, p_question_code text, p_prompt text,
                                           p_body text, p_place text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  lim record;
  today date := common.calgary_day(now());
  cleaned text := btrim(coalesce(p_body, ''));
  existing talk.posts;
  p talk.posts;
  earned integer := 0;
begin
  select * into lim from talk.limits();
  select * into existing from talk.posts where author_id = p_user and action_id = p_action_id;
  if found then
    return jsonb_build_object('post', talk.post_json(existing, p_user), 'earned', 0);
  end if;
  if char_length(cleaned) < 1 or char_length(cleaned) > 500 then
    raise exception 'an answer is 1 to 500 characters' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('talk:' || p_user::text, 0));
  if (select count(*) from talk.posts where author_id = p_user and calgary_day = today) >= lim.posts_per_day then
    raise exception 'that is enough posts for today' using errcode = '54000';
  end if;
  insert into talk.posts (author_id, action_id, category, community_code, body, ip_hash, calgary_day,
                          question_code, prompt, place_name)
  values (p_user, p_action_id, 'general', accounts.community_of(p_user), cleaned, common.request_ip_hash(), today,
          p_question_code, p_prompt, p_place)
  returning * into p;
  if char_length(cleaned) >= lim.min_earning_chars then
    earned := materials.grant(p_user, 'daily_answer', p.id);
  end if;
  return jsonb_build_object('post', talk.post_json(p, p_user), 'earned', earned);
end
$$;

-- Internal: has this action ID been used by the user (a replayed write)?
create or replace function talk.action_seen(p_user uuid, p_action_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$ select exists (select 1 from talk.posts where author_id = p_user and action_id = p_action_id) $$;

-- Internal: has the user answered this question (on this Calgary day, or ever)?
create or replace function talk.has_answered(p_user uuid, p_question_code text, p_day date)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from talk.posts
    where author_id = p_user and question_code = p_question_code and removed_at is null
      and (p_day is null or calgary_day = p_day)
  )
$$;

-- Internal: the Calgary days on which the user answered any question (newest first, last 400).
create or replace function talk.answer_days(p_user uuid)
returns setof date
language sql
stable
security definer
set search_path = ''
as $$
  select distinct calgary_day from talk.posts
  where author_id = p_user and question_code is not null and removed_at is null
  order by calgary_day desc
  limit 400
$$;

-- Internal: the best answers to a question (Resident picks): most Helpful first, then newest.
create or replace function talk.answers_to(p_question_code text, p_community text, p_viewer uuid, p_limit integer)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with ranked as (
    select q.id, (select count(*) from talk.reactions r where r.post_id = q.id) as helpful, q.created_at
    from talk.posts q
    where q.question_code = p_question_code
      and talk.visible(q, p_viewer)
      and (p_community is null or q.community_code = p_community)
    order by helpful desc, q.created_at desc, q.id desc
    limit least(greatest(coalesce(p_limit, 10), 1), 50)
  )
  select coalesce(jsonb_agg(talk.post_json(p, p_viewer) order by r.helpful desc, r.created_at desc, r.id desc), '[]'::jsonb)
  from ranked r join talk.posts p on p.id = r.id
$$;

-- Internal: how many answers a question has today.
create or replace function talk.answer_count(p_question_code text, p_day date)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::integer from talk.posts
  where question_code = p_question_code and calgary_day = p_day and removed_at is null and hidden_at is null
$$;

revoke all on function talk.add_answer(uuid, uuid, text, text, text, text) from public;
revoke all on function talk.has_answered(uuid, text, date) from public;
revoke all on function talk.action_seen(uuid, uuid) from public;
revoke all on function talk.answer_days(uuid) from public;
revoke all on function talk.answers_to(text, text, uuid, integer) from public;
revoke all on function talk.answer_count(text, date) from public;
grant execute on function talk.add_answer(uuid, uuid, text, text, text, text) to service_role;
