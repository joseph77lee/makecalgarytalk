-- Shared pieces for M5 Relationships (requirement.md v2.1 §9, §14), kept in their owning modules.

-- common: an opaque public key for a user (salted hash), so public data can say "same person"
-- (favourites, "my post") without exposing user ids.
create or replace function common.public_key(p_user uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select left(encode(extensions.digest(s.salt || convert_to('user:' || p_user::text, 'UTF8'), 'sha256'), 'hex'), 20)
  from common.ip_salt s
  where p_user is not null
$$;
revoke all on function common.public_key(uuid) from public;
grant execute on function common.public_key(uuid) to service_role;

-- talk: other kinds of Talk (guestbook entries) note the day here; last_talk_day reads it too.
create table if not exists talk.activity (
  user_id uuid not null references auth.users (id) on delete cascade,
  calgary_day date not null,
  primary key (user_id, calgary_day)
);
alter table talk.activity enable row level security;

create or replace function talk.note_activity(p_user uuid)
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  insert into talk.activity (user_id, calgary_day) values (p_user, common.calgary_day(now())) on conflict do nothing
$$;
revoke all on function talk.note_activity(uuid) from public;
grant execute on function talk.note_activity(uuid) to service_role;

create or replace function talk.last_talk_day(p_user uuid)
returns date
language sql
stable
security definer
set search_path = ''
as $$
  select max(d) from (
    select max(calgary_day) as d from talk.posts where author_id = p_user and removed_at is null
    union all
    select max(calgary_day) from talk.comments where author_id = p_user and removed_at is null
    union all
    select max(calgary_day) from talk.activity where user_id = p_user
  ) x
$$;

-- talk: posts carry the author's public key; boards can show only some authors (favourites).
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
    'place_name', p.place_name
  )
$$;

-- RPC: the latest posts of some authors (by public key), newest first — favourites' strip.
create or replace function public.talk_by_authors(author_keys text[], page_size integer default 3)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(talk.post_json(p, auth.uid()) order by p.created_at desc, p.id desc), '[]'::jsonb)
  from talk.posts p
  where p.id in (
    select q.id from talk.posts q
    where talk.visible(q, auth.uid()) and q.group_id is null
      and common.public_key(q.author_id) = any (coalesce(author_keys, '{}'))
    order by q.created_at desc, q.id desc
    limit least(greatest(coalesce(page_size, 3), 1), 20)
  )
$$;
revoke all on function public.talk_by_authors(text[], integer) from public;
grant execute on function public.talk_by_authors(text[], integer) to anon, authenticated;

-- houses: level history for housewarming (the highest level reached and the day it was reached).
alter table houses.houses
  add column if not exists max_level integer not null default 1,
  add column if not exists level_up_day date;

-- Records a new highest level; returns true on the day of a level-up (from Lv2 on).
create or replace function houses.note_level(p_user uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  lvl integer := houses.level_of(p_user);
begin
  update houses.houses
  set max_level = lvl, level_up_day = common.calgary_day(now())
  where user_id = p_user and lvl > max_level;
end
$$;

create or replace function houses.owner_of(p_house uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$ select user_id from houses.houses where id = p_house $$;

create or replace function houses.house_of(p_user uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$ select id from houses.houses where user_id = p_user $$;

create or replace function houses.level_up_day_of(p_house uuid)
returns date
language sql
stable
security definer
set search_path = ''
as $$ select level_up_day from houses.houses where id = p_house and max_level >= 2 $$;

revoke all on function houses.note_level(uuid) from public;
revoke all on function houses.owner_of(uuid) from public;
revoke all on function houses.house_of(uuid) from public;
revoke all on function houses.level_up_day_of(uuid) from public;
grant execute on function houses.note_level(uuid) to service_role;

-- Public house JSON gains the owner key and the housewarming flag (a level-up today).
create or replace function houses.house_json(h houses.houses)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with l as (select houses.level_of(h.user_id) as level)
  select jsonb_build_object(
    'id', h.id,
    'owner_name', accounts.display_name_of(h.user_id),
    'owner_key', common.public_key(h.user_id),
    'community_code', accounts.community_of(h.user_id),
    'community_name', communities.name_of(accounts.community_of(h.user_id)),
    'level', l.level,
    'level_name', (select name from houses.levels() where level = l.level),
    'era', houses.current_era(),
    'asset_key', 'house.' || houses.current_era() || '.lv' || l.level,
    'colour', case when l.level >= 3 then h.colour end,
    'house_name', case when l.level >= 6 then h.house_name end,
    'status_line', h.status_line,
    'dormant', houses.is_dormant(h.user_id),
    'slot_seed', houses.slot_seed(h.id),
    'lanterns', questions.streak_of(h.user_id),
    'housewarming', h.max_level >= 2 and h.level_up_day = common.calgary_day(now())
  )
  from l
$$;

-- houses_mine and houses_settlement note level-ups as they compute levels.
create or replace function public.houses_mine()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  h houses.houses;
  lvl integer;
  nxt record;
begin
  if uid is null then
    raise exception 'sign in first' using errcode = '42501';
  end if;
  perform houses.ensure(uid);
  perform houses.note_level(uid);
  select * into h from houses.houses where user_id = uid;
  lvl := houses.level_of(uid);
  select * into nxt from houses.levels() where level = lvl + 1;
  return houses.house_json(h) || jsonb_build_object(
    'materials', materials.total_of(uid),
    'next_level', case when nxt.level is null then null else jsonb_build_object(
      'level', nxt.level, 'name', nxt.name, 'materials', nxt.materials, 'needs', nxt.needs) end,
    'unlocks', houses.unlocks(lvl),
    'posts', talk.posts_by(uid, uid, 10)
  );
end
$$;

create or replace function public.houses_settlement()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  r record;
begin
  insert into houses.houses (user_id)
  select p.user_id from accounts.profiles p
  where p.community_code is not null and p.display_name is not null
    and not exists (select 1 from houses.houses h where h.user_id = p.user_id)
  on conflict (user_id) do nothing;
  for r in select user_id from houses.houses loop
    perform houses.note_level(r.user_id);
  end loop;

  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', h.id,
      'community_code', p.community_code,
      'owner_name', p.display_name,
      'owner_key', common.public_key(h.user_id),
      'level', houses.level_of(h.user_id),
      'colour', case when houses.level_of(h.user_id) >= 3 then h.colour end,
      'dormant', houses.is_dormant(h.user_id),
      'lanterns', questions.streak_of(h.user_id),
      'housewarming', h.max_level >= 2 and h.level_up_day = common.calgary_day(now()),
      'slot_seed', houses.slot_seed(h.id),
      'mine', coalesce(h.user_id = auth.uid(), false)
    ) order by h.created_at, h.id)
    from houses.houses h
    join accounts.profiles p on p.user_id = h.user_id
    where p.community_code is not null and p.display_name is not null
  ), '[]'::jsonb);
end
$$;
