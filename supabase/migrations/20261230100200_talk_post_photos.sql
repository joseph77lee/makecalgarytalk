-- Module: talk — photos on posts, deleting one's own post, urgent photo reports (requirement v2.35
-- §7.2, §12.1, §18; M14G).
alter table talk.posts
  add column photos_hidden_at timestamptz,
  -- The operator looked at the photos and kept them: a single report does not hide them again.
  add column photos_checked_at timestamptz,
  add column deleted_by_author_at timestamptz;
create index posts_deleted on talk.posts (deleted_by_author_at) where deleted_by_author_at is not null;

alter table talk.reports drop constraint reports_reason_check;
alter table talk.reports add constraint reports_reason_check check (reason in ('spam', 'personal_info', 'hate', 'graphic', 'other'));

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
    'photos_hidden', p.photos_hidden_at is not null
  )
$$;

create function public.talk_photo_begin()
returns uuid
language sql
volatile
security definer
set search_path = ''
as $$ select photos.begin(talk.require_writer()) $$;

drop function public.talk_create_post(uuid, text, text);
create or replace function public.talk_create_post(action_id uuid, category text, body text, photo_ids uuid[] default '{}')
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
  perform photos.attach(uid, 'post', p.id, coalesce(photo_ids, '{}'));

  if char_length(cleaned) >= lim.min_earning_chars then
    earned := materials.grant(uid, case when category = 'event' then 'event_post' else 'post' end, p.id);
  end if;
  return jsonb_build_object('post', talk.post_json(p, uid), 'earned', earned);
end
$$;
comment on function public.talk_create_post(uuid, text, text, uuid[]) is
  'Adds a post (general, question, event, safety) with up to 4 of my uploaded photos to the stream, tagged with my community; returns the post and Materials earned.';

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
  if exists (select 1 from talk.reports r where r.post_id = p.id and r.reporter_id = uid) then
    return jsonb_build_object('reported', true);
  end if;
  if (select count(*) from talk.reports r where r.reporter_id = uid and r.calgary_day = today) >= lim.reports_per_day then
    raise exception 'that is enough reports for today' using errcode = '54000';
  end if;
  qualified := accounts.is_verified(uid)
    or (talk.is_established(uid) and accounts.created_at_of(uid) <= now() - interval '7 days');
  insert into talk.reports (post_id, reporter_id, reason, qualified, calgary_day)
  values (p.id, uid, reason, qualified, today);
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

create or replace function talk.restore_post(p_post uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  update talk.posts set hidden_at = null, photos_hidden_at = null, photos_checked_at = now() where id = p_post and removed_at is null;
  if not found then raise exception 'post not found' using errcode = 'P0002'; end if;
  -- Restored: earlier reports no longer count toward hiding it again.
  update talk.reports set qualified = false where post_id = p_post;
end
$$;

create or replace function talk.remove_post(p_post uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  p talk.posts;
  r record;
begin
  update talk.posts set removed_at = coalesce(removed_at, now()) where id = p_post returning * into p;
  if not found then
    raise exception 'post not found' using errcode = 'P0002';
  end if;
  -- A removed post cannot come back, so its photos go at once.
  perform photos.drop_item('post', p.id);
  -- Whatever it earned: a post, an event or an answer (no grant, nothing to take back).
  perform materials.revoke(p.author_id, x, p.id) from unnest(array['post', 'event_post', 'daily_answer', 'welcome_answer']) x;
  for r in select user_id from talk.reactions where post_id = p.id loop
    perform materials.revoke(p.author_id, 'helpful_received', talk.received_ref(p.id, r.user_id));
  end loop;
end
$$;

-- Internal (operator): the photos go, the text stays; the photo reports are settled.
create function talk.remove_photos(p_post uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  update talk.posts set photos_hidden_at = null, photos_checked_at = now() where id = p_post and removed_at is null;
  if not found then raise exception 'post not found' using errcode = 'P0002'; end if;
  perform photos.drop_item('post', p_post);
  update talk.reports set qualified = false where post_id = p_post and reason in ('graphic', 'personal_info');
end
$$;

-- My own post or answer: gone for everyone at once. Asking twice is fine.
create function public.talk_delete_post(post_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  p talk.posts;
begin
  if uid is null then raise exception 'sign in first' using errcode = '42501'; end if;
  select * into p from talk.posts where id = talk_delete_post.post_id for update;
  if not found or p.author_id <> uid then raise exception 'post not found' using errcode = 'P0002'; end if;
  if p.removed_at is null then
    perform talk.remove_post(p.id);
    update talk.posts set deleted_by_author_at = now() where id = p.id;
  end if;
  return jsonb_build_object('deleted', true);
end
$$;

-- Text and comments of a post its author deleted are erased after 30 days (§18).
create function talk.purge_deleted_posts()
returns void
language sql
volatile
security definer
set search_path = ''
as $$ delete from talk.posts where deleted_by_author_at < now() - interval '30 days' $$;
select cron.schedule('talk-purge-deleted-posts', '27 9 * * *', 'select talk.purge_deleted_posts()');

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
      'reasons', (select coalesce(jsonb_agg(distinct r.reason), '[]'::jsonb) from talk.reports r where r.post_id = p.id)
    ) as q
    from talk.posts p
    where p.removed_at is null
      and (p.hidden_at is not null or p.photos_hidden_at is not null or exists (select 1 from talk.reports r where r.post_id = p.id and r.qualified))
    limit 200
  ) x
$$;

revoke all on function talk.remove_photos(uuid) from public;
revoke all on function talk.purge_deleted_posts() from public;
revoke all on function public.talk_photo_begin() from public, anon;
revoke all on function public.talk_create_post(uuid, text, text, uuid[]) from public, anon;
revoke all on function public.talk_delete_post(uuid) from public, anon;
grant execute on function public.talk_photo_begin() to authenticated;
grant execute on function public.talk_create_post(uuid, text, text, uuid[]) to authenticated;
grant execute on function public.talk_delete_post(uuid) to authenticated;
