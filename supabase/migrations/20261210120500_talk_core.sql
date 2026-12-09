-- Module: talk — the post stream, boards, comments, Helpful, reports and notices
-- (requirement.md v2.1 §7, §11, §12.1).
--
-- All posts form one stream; boards are windows onto it (Fort Calgary: everything; a hall: one
-- community's posts). Writing never chooses a place.
-- Public data shows days only (`day`, `days_ago`), never clock times (§18).
-- Writes carry a client action ID (idempotent); Helpful is set to a desired state (idempotent).
-- Materials are granted through the materials module; caps and anti-abuse rules are checked here.

create schema if not exists talk;
revoke all on schema talk from public;

create table talk.posts (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references auth.users (id) on delete cascade,
  action_id uuid not null,
  category text not null check (category in ('general', 'question', 'event', 'market')),
  -- The author's community when posting (shown as a tag; a hall shows its community's posts).
  community_code text not null,
  -- Group building of the post (requirement §7.5, an [Update]); null = the main stream.
  group_id uuid,
  body text not null check (char_length(body) between 1 and 2000),
  ip_hash text,
  calgary_day date not null,
  -- clock_timestamp: posts written in one transaction still keep their order.
  created_at timestamptz not null default clock_timestamp(),
  -- Set once when the post reaches 5 Helpful (Popular, §7.2).
  popular_at timestamptz,
  hidden_at timestamptz,
  removed_at timestamptz,
  unique (author_id, action_id)
);
alter table talk.posts enable row level security;
create index posts_order on talk.posts (created_at desc, id desc);
create index posts_community on talk.posts (community_code, created_at desc);
create index posts_category on talk.posts (category, created_at desc);
create index posts_popular on talk.posts (popular_at desc) where popular_at is not null;
create index posts_author_day on talk.posts (author_id, calgary_day);

create table talk.comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references talk.posts (id) on delete cascade,
  author_id uuid not null references auth.users (id) on delete cascade,
  action_id uuid not null,
  body text not null check (char_length(body) between 1 and 1000),
  ip_hash text,
  calgary_day date not null,
  created_at timestamptz not null default clock_timestamp(),
  removed_at timestamptz,
  unique (author_id, action_id)
);
alter table talk.comments enable row level security;
create index comments_post on talk.comments (post_id, created_at);
create index comments_author_day on talk.comments (author_id, calgary_day);

create table talk.reactions (
  post_id uuid not null references talk.posts (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  ip_hash text,
  calgary_day date not null,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);
alter table talk.reactions enable row level security;
create index reactions_user_day on talk.reactions (user_id, calgary_day);

-- Which author a resident's "Helpful given" grant went to, per day (once per author per day).
create table talk.given_log (
  user_id uuid not null references auth.users (id) on delete cascade,
  post_id uuid not null references talk.posts (id) on delete cascade,
  author_id uuid not null,
  calgary_day date not null,
  primary key (user_id, post_id)
);
alter table talk.given_log enable row level security;
create index given_log_author_day on talk.given_log (user_id, author_id, calgary_day);

create table talk.reports (
  post_id uuid not null references talk.posts (id) on delete cascade,
  reporter_id uuid not null references auth.users (id) on delete cascade,
  reason text not null check (reason in ('spam', 'personal_info', 'hate', 'other')),
  -- Counted toward auto-hide (house Lv3+ and account 7+ days old, or verified).
  qualified boolean not null,
  calgary_day date not null,
  created_at timestamptz not null default now(),
  primary key (post_id, reporter_id)
);
alter table talk.reports enable row level security;

-- Operator notices on the notice board (§7.3). Written by the operator only (admin screen, M12).
create table talk.notices (
  id uuid primary key default gen_random_uuid(),
  body text not null check (char_length(body) between 1 and 2000),
  calgary_day date not null,
  created_at timestamptz not null default clock_timestamp(),
  removed_at timestamptz
);
alter table talk.notices enable row level security;

-- ---------------------------------------------------------------------------------------------
-- Rules (starting values, requirement.md §7.2, §11, §12.1)

create or replace function talk.limits(
  out min_earning_chars integer, out established_materials integer, out popular_helpful integer,
  out hide_reports integer, out posts_per_day integer, out comments_per_day integer,
  out reactions_per_day integer, out reports_per_day integer, out page_max integer)
language sql
immutable
set search_path = ''
as $$ select 20, 30, 5, 3, 20, 100, 200, 20, 50 $$;

-- House Lv3+ (30 Materials) or verified: their reports count toward auto-hide.
create or replace function talk.is_established(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select accounts.is_verified(p_user) or materials.total_of(p_user) >= (select established_materials from talk.limits())
$$;

create or replace function talk.require_writer()
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'sign in first' using errcode = '42501';
  end if;
  if accounts.display_name_of(uid) is null then
    raise exception 'choose your name first' using errcode = '22023';
  end if;
  if accounts.community_of(uid) is null then
    raise exception 'choose your community first' using errcode = '22023';
  end if;
  return uid;
end
$$;

-- Can the caller see this post? Removed posts: nobody. Hidden posts: only their author.
create or replace function talk.visible(p talk.posts, p_viewer uuid)
returns boolean
language sql
stable
set search_path = ''
as $$ select p.removed_at is null and (p.hidden_at is null or coalesce(p.author_id = p_viewer, false)) $$;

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
    'hidden', p.hidden_at is not null
  )
$$;

-- ---------------------------------------------------------------------------------------------
-- Posts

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
  if category is null or category not in ('general', 'question', 'event') then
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
  'Adds a post (general, question, event) to the stream, tagged with my community; returns the post and Materials earned.';

create or replace function public.talk_board(community text default null, category text default null,
                                             before uuid default null, page_size integer default 20)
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
begin
  if category is not null and category not in ('general', 'question', 'event') then
    raise exception 'unknown category' using errcode = '22023';
  end if;
  if community is not null and not communities.exists(community) then
    raise exception 'unknown community' using errcode = '22023';
  end if;
  if before is not null then
    select created_at, id into cursor_at, cursor_id from talk.posts where id = before;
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
        and (cursor_at is null or (q.created_at, q.id) < (cursor_at, cursor_id))
      order by q.created_at desc, q.id desc
      limit n
    )
  ), '[]'::jsonb);
end
$$;

comment on function public.talk_board(text, text, uuid, integer) is
  'A page of the main stream, newest first: all posts (Fort Calgary) or one community''s (its hall), optionally one category; `before` is the last post id of the previous page.';

-- Popular posts of the last 3 Calgary days (5+ Helpful), most recently popular first.
create or replace function public.talk_popular(community text default null, page_size integer default 3)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(talk.post_json(p, auth.uid()) order by p.popular_at desc, p.id desc), '[]'::jsonb)
  from (
    select *
    from talk.posts q
    where q.popular_at is not null
      and talk.visible(q, auth.uid())
      and q.group_id is null
      and q.calgary_day >= common.calgary_day(now()) - 2
      and (community is null or q.community_code = community)
    order by q.popular_at desc, q.id desc
    limit least(greatest(coalesce(page_size, 3), 1), 10)
  ) p
$$;

-- Notices on the notice board, newest first.
create or replace function public.talk_notices()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', n.id,
    'body', n.body,
    'day', n.calgary_day,
    'days_ago', common.calgary_day(now()) - n.calgary_day
  ) order by n.created_at desc, n.id desc), '[]'::jsonb)
  from (select * from talk.notices where removed_at is null order by created_at desc limit 50) n
$$;

-- Internal (operator, M12): post a notice.
create or replace function talk.post_notice(p_body text)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  cleaned text := btrim(coalesce(p_body, ''));
  nid uuid;
begin
  if char_length(cleaned) < 1 or char_length(cleaned) > 2000 then
    raise exception 'a notice is 1 to 2000 characters' using errcode = '22023';
  end if;
  insert into talk.notices (body, calgary_day) values (cleaned, common.calgary_day(now())) returning id into nid;
  return nid;
end
$$;

create or replace function public.talk_post(post_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  p talk.posts;
begin
  select * into p from talk.posts where id = post_id;
  if not found or not talk.visible(p, uid) then
    raise exception 'post not found' using errcode = 'P0002';
  end if;
  return jsonb_build_object(
    'post', talk.post_json(p, uid),
    'comments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', c.id,
        'body', c.body,
        'author_name', accounts.display_name_of(c.author_id),
        'mine', coalesce(c.author_id = uid, false),
        'day', c.calgary_day,
        'days_ago', common.calgary_day(now()) - c.calgary_day
      ) order by c.created_at, c.id)
      from talk.comments c
      where c.post_id = p.id and c.removed_at is null
    ), '[]'::jsonb)
  );
end
$$;

-- ---------------------------------------------------------------------------------------------
-- Comments

create or replace function public.talk_add_comment(action_id uuid, post_id uuid, body text)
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
  p talk.posts;
  c talk.comments;
  earned integer := 0;
begin
  select * into lim from talk.limits();
  select * into c from talk.comments where author_id = uid and talk.comments.action_id = talk_add_comment.action_id;
  if found then
    return jsonb_build_object('comment_id', c.id, 'earned', 0);
  end if;
  select * into p from talk.posts where id = post_id;
  if not found or not talk.visible(p, uid) then
    raise exception 'post not found' using errcode = 'P0002';
  end if;
  if char_length(cleaned) < 1 or char_length(cleaned) > 1000 then
    raise exception 'a comment is 1 to 1000 characters' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('talk:' || uid::text, 0));
  if (select count(*) from talk.comments where author_id = uid and calgary_day = today) >= lim.comments_per_day then
    raise exception 'that is enough comments for today' using errcode = '54000';
  end if;
  insert into talk.comments (post_id, author_id, action_id, body, ip_hash, calgary_day)
  values (p.id, uid, talk_add_comment.action_id, cleaned, common.request_ip_hash(), today)
  returning * into c;
  if char_length(cleaned) >= lim.min_earning_chars then
    earned := materials.grant(uid, 'comment', c.id);
  end if;
  return jsonb_build_object('comment_id', c.id, 'earned', earned);
end
$$;

-- ---------------------------------------------------------------------------------------------
-- Helpful

-- The ledger reference for "Helpful received on post P from reactor R" (stable, so taking a
-- Helpful back and giving it again never earns twice).
create or replace function talk.received_ref(p_post uuid, p_reactor uuid)
returns uuid
language sql
immutable
set search_path = ''
as $$ select md5('helpful:' || p_post::text || ':' || p_reactor::text)::uuid $$;

create or replace function public.talk_set_helpful(post_id uuid, helpful boolean)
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
  my_ip text := common.request_ip_hash();
  counts boolean;
  n integer;
  earned integer := 0;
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
    raise exception 'you cannot mark your own post helpful' using errcode = '22023';
  end if;

  if helpful then
    perform pg_advisory_xact_lock(hashtextextended('talk:' || uid::text, 0));
    if not exists (select 1 from talk.reactions r where r.post_id = p.id and r.user_id = uid)
       and (select count(*) from talk.reactions r where r.user_id = uid and r.calgary_day = today) >= lim.reactions_per_day then
      raise exception 'that is enough Helpful for today' using errcode = '54000';
    end if;
    insert into talk.reactions (post_id, user_id, ip_hash, calgary_day)
    values (p.id, uid, my_ip, today)
    on conflict do nothing;
    get diagnostics n = row_count;
    if n = 1 then
      -- Rewards count only from accounts at least 24 h old, on posts of 20+ characters, and not
      -- from the author's own IP.
      counts := accounts.created_at_of(uid) <= now() - interval '24 hours'
        and char_length(p.body) >= lim.min_earning_chars
        and (my_ip is null or p.ip_hash is null or my_ip <> p.ip_hash);
      if counts then
        perform materials.grant(p.author_id, 'helpful_received', talk.received_ref(p.id, uid));
        -- Giving counts once per author per day.
        if not exists (select 1 from talk.given_log g where g.user_id = uid and g.author_id = p.author_id and g.calgary_day = today) then
          earned := materials.grant(uid, 'helpful_given', p.id);
          if earned > 0 then
            insert into talk.given_log (user_id, post_id, author_id, calgary_day)
            values (uid, p.id, p.author_id, today) on conflict do nothing;
          end if;
        end if;
      end if;
      -- Posts with 5+ Helpful become Popular (once; they stay Popular).
      if p.popular_at is null
         and (select count(*) from talk.reactions r where r.post_id = p.id) >= lim.popular_helpful then
        update talk.posts set popular_at = now() where id = p.id;
      end if;
    end if;
  else
    delete from talk.reactions r where r.post_id = p.id and r.user_id = uid;
    get diagnostics n = row_count;
    if n = 1 then
      perform materials.revoke(p.author_id, 'helpful_received', talk.received_ref(p.id, uid));
      earned := -materials.revoke(uid, 'helpful_given', p.id);
    end if;
  end if;

  return jsonb_build_object(
    'helpful_count', (select count(*) from talk.reactions r where r.post_id = p.id),
    'i_helpful', exists (select 1 from talk.reactions r where r.post_id = p.id and r.user_id = uid),
    'earned', earned
  );
end
$$;

-- ---------------------------------------------------------------------------------------------
-- Reports and moderation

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
  if reason not in ('spam', 'personal_info', 'hate', 'other') then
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
  return jsonb_build_object('reported', true);
end
$$;

-- Internal (operator, M12): remove a post and revoke the Materials its author earned from it.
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
  perform materials.revoke(p.author_id, case when p.category = 'event' then 'event_post' else 'post' end, p.id);
  for r in select user_id from talk.reactions where post_id = p.id loop
    perform materials.revoke(p.author_id, 'helpful_received', talk.received_ref(p.id, r.user_id));
  end loop;
end
$$;

-- IP hashes are kept 30 days (requirement.md §18).
create or replace function talk.purge_ip_hashes()
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  update talk.posts set ip_hash = null where ip_hash is not null and created_at < now() - common.ip_hash_retention();
  update talk.comments set ip_hash = null where ip_hash is not null and created_at < now() - common.ip_hash_retention();
  update talk.reactions set ip_hash = null where ip_hash is not null and created_at < now() - common.ip_hash_retention();
$$;

select cron.schedule('talk-purge-ip-hashes', '17 9 * * *', 'select talk.purge_ip_hashes()');

-- ---------------------------------------------------------------------------------------------
-- Grants

revoke all on all functions in schema talk from public;
grant execute on function talk.remove_post(uuid) to service_role;
grant execute on function talk.purge_ip_hashes() to service_role;
grant execute on function talk.post_notice(text) to service_role;

revoke all on function public.talk_create_post(uuid, text, text) from public;
revoke all on function public.talk_board(text, text, uuid, integer) from public;
revoke all on function public.talk_popular(text, integer) from public;
revoke all on function public.talk_notices() from public;
revoke all on function public.talk_post(uuid) from public;
revoke all on function public.talk_add_comment(uuid, uuid, text) from public;
revoke all on function public.talk_set_helpful(uuid, boolean) from public;
revoke all on function public.talk_report(uuid, text) from public;
grant execute on function public.talk_board(text, text, uuid, integer) to anon, authenticated;
grant execute on function public.talk_popular(text, integer) to anon, authenticated;
grant execute on function public.talk_notices() to anon, authenticated;
grant execute on function public.talk_post(uuid) to anon, authenticated;
grant execute on function public.talk_create_post(uuid, text, text) to authenticated;
grant execute on function public.talk_add_comment(uuid, uuid, text) to authenticated;
grant execute on function public.talk_set_helpful(uuid, boolean) to authenticated;
grant execute on function public.talk_report(uuid, text) to authenticated;
