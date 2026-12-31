-- Module: talk — editing one's own post or answer (requirement v2.36 §7.2, §12.1, M14G).
alter table talk.posts add column edited_at timestamptz;
-- The text the reporter saw: an edit cannot hide what was reported. Null for reports before this.
alter table talk.reports add column body_seen text;
alter table talk.reports alter column created_at set default clock_timestamp();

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
    'author_key', common.public_key(p.author_id),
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
    'place_name', p.place_name,
    'crier', p.author_id = talk.crier_id(),
    'source_url', p.source_url,
    -- Hidden photos: only their author still gets them.
    'photos', case when p.photos_hidden_at is null or coalesce(p.author_id = p_viewer, false) then photos.ids('post', p.id) else '[]'::jsonb end,
    'photos_hidden', p.photos_hidden_at is not null,
    'edited', p.edited_at is not null
  )
$$;

-- `photo_ids` null leaves the photos alone (answers have none). Nothing changed: not marked edited.
create function public.talk_edit_post(post_id uuid, category text, body text, photo_ids uuid[] default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := talk.require_writer();
  cleaned text := btrim(coalesce(body, ''));
  p talk.posts;
  had jsonb;
  cat text;
  added integer := 0;
  back integer := 0;
begin
  select * into p from talk.posts where id = talk_edit_post.post_id for update;
  if not found or p.author_id <> uid or p.removed_at is not null then
    raise exception 'post not found' using errcode = 'P0002';
  end if;
  if p.hidden_at is not null or p.photos_hidden_at is not null then
    raise exception 'this post was reported and waits for the operator; you can only delete it now' using errcode = '22023';
  end if;
  if char_length(cleaned) < 1 or char_length(cleaned) > 2000 then
    raise exception 'a post is 1 to 2000 characters' using errcode = '22023';
  end if;
  cat := p.category;
  if p.question_code is null then
    if category is null or category not in ('general', 'question', 'event', 'safety') then
      raise exception 'unknown category' using errcode = '22023';
    end if;
    cat := category;
  elsif coalesce(cardinality(photo_ids), 0) > 0 then
    raise exception 'an answer has no photos' using errcode = '22023';
  end if;
  had := photos.ids('post', p.id);
  if photo_ids is not null and to_jsonb(photo_ids) <> had then
    added := photos.replace(uid, 'post', p.id, photo_ids);
  end if;
  if cleaned = p.body and cat = p.category and photos.ids('post', p.id) = had then
    return jsonb_build_object('post', talk.post_json(p, uid), 'earned', 0);
  end if;
  update talk.posts q
     set body = cleaned, category = cat, edited_at = clock_timestamp(),
         -- The operator has not seen the new photos: one urgent report hides them again.
         photos_checked_at = case when added > 0 then null else q.photos_checked_at end
   where q.id = p.id
  returning * into p;
  -- Editing never earns; a post cut under the earning length gives back what it earned.
  if char_length(cleaned) < (select min_earning_chars from talk.limits()) then
    select coalesce(sum(materials.revoke(uid, x, p.id)), 0) into back
      from unnest(array['post', 'event_post', 'daily_answer', 'welcome_answer']) x;
  end if;
  return jsonb_build_object('post', talk.post_json(p, uid), 'earned', -back);
end
$$;

create or replace function public.talk_report(post_id uuid, reason text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  lim record;
  today date := common.calgary_day(now());
  p talk.posts;
  qualified boolean;
begin
  if uid is null then
    raise exception 'sign in first' using errcode = '42501';
  end if;
  select * into lim from talk.limits();
  select * into p from talk.posts where id = post_id;
  if not found or not talk.visible(p, uid) then
    raise exception 'post not found' using errcode = 'P0002';
  end if;
  if p.author_id = uid then
    raise exception 'you cannot report your own post' using errcode = '22023';
  end if;
  if reason not in ('spam', 'personal_info', 'hate', 'graphic', 'other') then
    raise exception 'unknown report reason' using errcode = '22023';
  end if;
  -- Once per version: an edited post can be reported again.
  if exists (select 1 from talk.reports r where r.post_id = p.id and r.reporter_id = uid and (p.edited_at is null or r.created_at > p.edited_at)) then
    return jsonb_build_object('reported', true);
  end if;
  if (select count(*) from talk.reports r where r.reporter_id = uid and r.calgary_day = today) >= lim.reports_per_day then
    raise exception 'that is enough reports for today' using errcode = '54000';
  end if;
  qualified := accounts.is_verified(uid)
    or (talk.is_established(uid) and accounts.created_at_of(uid) <= now() - interval '7 days');
  insert into talk.reports (post_id, reporter_id, reason, qualified, calgary_day, body_seen)
  values (p.id, uid, reason, qualified, today, p.body)
  on conflict on constraint reports_pkey do update
    set reason = excluded.reason, qualified = excluded.qualified, calgary_day = excluded.calgary_day,
        body_seen = excluded.body_seen, created_at = clock_timestamp();
  if p.hidden_at is null
     and (select count(*) from talk.reports r where r.post_id = p.id and r.qualified) >= lim.hide_reports then
    update talk.posts set hidden_at = now() where id = p.id;
  end if;
  -- Urgent about the photos: one report hides them (not the text) until the operator has looked, once.
  if reason in ('graphic', 'personal_info') and (accounts.blocking(uid)).id is null then
    update talk.posts q set photos_hidden_at = now()
     where q.id = p.id and q.photos_hidden_at is null and q.photos_checked_at is null
       and jsonb_array_length(photos.ids('post', q.id)) > 0;
  end if;
  return jsonb_build_object('reported', true);
end
$$;

create or replace function talk.moderation_queue()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(q order by ((q ->> 'hidden')::boolean or (q ->> 'photos_hidden')::boolean) desc, (q ->> 'reports')::int desc, q ->> 'day' desc), '[]'::jsonb)
  from (
    select jsonb_build_object(
      'kind', 'post',
      'id', p.id,
      'body', p.body,
      'author_name', accounts.display_name_of(p.author_id),
      'author_key', common.public_key(p.author_id),
      'community_name', communities.name_of(p.community_code),
      'day', p.calgary_day,
      'hidden', p.hidden_at is not null,
      'photos', photos.ids('post', p.id),
      'photos_hidden', p.photos_hidden_at is not null,
      'reports', (select count(*) from talk.reports r where r.post_id = p.id and r.qualified),
      -- Only when the text was changed since: what the reporters saw.
      'reported_text', (select r.body_seen from talk.reports r where r.post_id = p.id and r.body_seen <> p.body order by r.created_at desc limit 1),
      'reasons', (select coalesce(jsonb_agg(distinct r.reason), '[]'::jsonb) from talk.reports r where r.post_id = p.id)
    ) as q
    from talk.posts p
    where p.removed_at is null
      and (p.hidden_at is not null or p.photos_hidden_at is not null or exists (select 1 from talk.reports r where r.post_id = p.id and r.qualified))
    limit 200
  ) x
$$;

revoke all on function public.talk_edit_post(uuid, text, text, uuid[]) from public, anon;
grant execute on function public.talk_edit_post(uuid, text, text, uuid[]) to authenticated;
