-- Module: social — guestbooks, footprints, blocks, favourites, badges and decorations, gifts and the
-- return summary (requirement.md v2.1 §9, §11, §14). Houses are addressed by their public id.

create schema if not exists social;
revoke all on schema social from public;

create table social.guestbook (
  id uuid primary key default gen_random_uuid(),
  house_id uuid not null,
  author_id uuid not null references auth.users (id) on delete cascade,
  action_id uuid not null,
  body text not null check (char_length(body) between 1 and 300),
  ip_hash text,
  calgary_day date not null,
  created_at timestamptz not null default clock_timestamp(),
  removed_at timestamptz,
  unique (author_id, action_id)
);
alter table social.guestbook enable row level security;
create index guestbook_house on social.guestbook (house_id, created_at desc);

-- Footprints: one row per visitor per house per Calgary day (counted, never listed).
create table social.visits (
  house_id uuid not null,
  visitor_id uuid not null references auth.users (id) on delete cascade,
  calgary_day date not null,
  primary key (house_id, visitor_id, calgary_day)
);
alter table social.visits enable row level security;

create table social.blocks (
  owner_id uuid not null references auth.users (id) on delete cascade,
  blocked_id uuid not null references auth.users (id) on delete cascade,
  primary key (owner_id, blocked_id)
);
alter table social.blocks enable row level security;

create table social.favourites (
  user_id uuid not null references auth.users (id) on delete cascade,
  target_id uuid not null references auth.users (id) on delete cascade,
  primary key (user_id, target_id),
  check (user_id <> target_id)
);
alter table social.favourites enable row level security;

-- Badges (earned once) and decoration items (earned with a badge, or received as gifts).
create table social.badges (
  user_id uuid not null references auth.users (id) on delete cascade,
  badge text not null,
  calgary_day date not null,
  primary key (user_id, badge)
);
alter table social.badges enable row level security;

create table social.items (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users (id) on delete cascade,
  item text not null,
  from_id uuid references auth.users (id) on delete set null,
  -- Yard slot it stands in (0-based), or null when kept in the shed.
  slot integer check (slot is null or slot between 0 and 2),
  calgary_day date not null,
  created_at timestamptz not null default clock_timestamp()
);
alter table social.items enable row level security;
create unique index items_one_per_slot on social.items (owner_id, slot) where slot is not null;

-- Last app visit day (for the return summary).
create table social.seen (
  user_id uuid primary key references auth.users (id) on delete cascade,
  last_day date not null
);
alter table social.seen enable row level security;

-- ---------------------------------------------------------------------------------------------
-- Catalogue: badges and the decoration each one gives (§9 earned decorations; starting set).

create or replace function social.badge_catalog()
returns table (badge text, name text, item text, item_name text)
language sql
immutable
set search_path = ''
as $$
  values
    ('first_post', 'First post', 'flower_bed', 'Flower bed'),
    ('welcome', 'Settled in', 'birdhouse', 'Birdhouse'),
    ('lanterns_3', 'Three lanterns', 'lamp_post', 'Lamp post'),
    ('lanterns_7', 'A week of answers', 'bench', 'Bench'),
    ('helpful_10', 'Helpful neighbour', 'well', 'Well'),
    ('guestbook_3', 'Good neighbour', 'mailbox', 'Painted mailbox')
$$;

-- Awards any badge whose condition now holds (idempotent); each new badge brings its item.
create or replace function social.award(p_user uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  today date := common.calgary_day(now());
  earned text[] := array[]::text[];
  b record;
begin
  if jsonb_array_length(talk.posts_by(p_user, p_user, 1)) > 0 then
    earned := array_append(earned, 'first_post');
  end if;
  if talk.has_answered(p_user, 'WELCOME', null) then earned := array_append(earned, 'welcome'); end if;
  if questions.streak_of(p_user) >= 3 then earned := array_append(earned, 'lanterns_3'); end if;
  if questions.streak_of(p_user) >= 7 then earned := array_append(earned, 'lanterns_7'); end if;
  if (select coalesce(sum(amount), 0) from materials.entries where user_id = p_user and reason = 'helpful_received' and amount > 0) >= 10 then
    earned := array_append(earned, 'helpful_10');
  end if;
  if (select count(distinct house_id) from social.guestbook where author_id = p_user and removed_at is null) >= 3 then
    earned := array_append(earned, 'guestbook_3');
  end if;
  for b in select c.* from social.badge_catalog() c where c.badge = any (earned) loop
    insert into social.badges (user_id, badge, calgary_day) values (p_user, b.badge, today) on conflict do nothing;
    if found then
      insert into social.items (owner_id, item, calgary_day) values (p_user, b.item, today);
    end if;
  end loop;
end
$$;

-- Two residents have a relationship when each has written in the other's guestbook (or, from M11,
-- completed a trade).
create or replace function social.related(a uuid, b uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from social.guestbook g where g.author_id = a and g.house_id = houses.house_of(b) and g.removed_at is null)
     and exists (select 1 from social.guestbook g where g.author_id = b and g.house_id = houses.house_of(a) and g.removed_at is null)
$$;

create or replace function social.entry_json(g social.guestbook, p_viewer uuid, p_owner uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', g.id,
    'body', g.body,
    'author_name', accounts.display_name_of(g.author_id),
    'author_key', common.public_key(g.author_id),
    'mine', coalesce(g.author_id = p_viewer, false),
    'can_delete', coalesce(g.author_id = p_viewer or p_owner = p_viewer, false),
    'day', g.calgary_day,
    'days_ago', common.calgary_day(now()) - g.calgary_day
  )
$$;

-- ---------------------------------------------------------------------------------------------
-- RPCs

-- The social side of a house: guestbook, today's footprints (count), wreath, favourite flag,
-- whether I may give it a gift, its yard.
create or replace function public.social_house(house_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  owner uuid := houses.owner_of(house_id);
  today date := common.calgary_day(now());
begin
  if owner is null then
    raise exception 'house not found' using errcode = 'P0002';
  end if;
  return jsonb_build_object(
    'guestbook', coalesce((
      select jsonb_agg(social.entry_json(g, uid, owner) order by g.created_at desc, g.id desc)
      from (select * from social.guestbook where social.guestbook.house_id = social_house.house_id and removed_at is null
            order by created_at desc limit 30) g
    ), '[]'::jsonb),
    'visitors_today', (select count(*) from social.visits v where v.house_id = social_house.house_id and v.calgary_day = today),
    'wreath', exists (select 1 from social.guestbook g where g.house_id = social_house.house_id and g.removed_at is null
                      and g.calgary_day = houses.level_up_day_of(social_house.house_id)),
    'favourite', exists (select 1 from social.favourites f where f.user_id = uid and f.target_id = owner),
    'can_gift', coalesce(uid is not null and uid <> owner and social.related(uid, owner), false),
    'blocked_me', exists (select 1 from social.blocks b where b.owner_id = owner and b.blocked_id = uid),
    'yard', coalesce((select jsonb_agg(jsonb_build_object('item', i.item, 'slot', i.slot, 'from', accounts.display_name_of(i.from_id)) order by i.slot)
                      from social.items i where i.owner_id = owner and i.slot is not null), '[]'::jsonb)
  );
end
$$;

-- Records my visit (footprint) to someone else's house; returns nothing.
create or replace function public.social_visit(house_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  owner uuid := houses.owner_of(house_id);
begin
  if uid is null or owner is null or owner = uid then
    return;
  end if;
  insert into social.visits (house_id, visitor_id, calgary_day) values (house_id, uid, common.calgary_day(now())) on conflict do nothing;
end
$$;

-- Writes in a guestbook. Materials (§11): 1 for the writer and 1 for the owner, each capped at 5 a
-- day, counted once per writer and house a day, from 20+ characters; the owner's 1 needs a writer
-- account older than 24 h. Blocked writers are refused; my own guestbook is not for me.
create or replace function public.social_guestbook_write(action_id uuid, house_id uuid, body text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := talk.require_writer();
  owner uuid := houses.owner_of(house_id);
  today date := common.calgary_day(now());
  cleaned text := btrim(coalesce(body, ''));
  existing social.guestbook;
  g social.guestbook;
  first_today boolean;
  earned integer := 0;
begin
  select * into existing from social.guestbook where author_id = uid and social.guestbook.action_id = social_guestbook_write.action_id;
  if found then
    return jsonb_build_object('entry', social.entry_json(existing, uid, owner), 'earned', 0);
  end if;
  if owner is null then
    raise exception 'house not found' using errcode = 'P0002';
  end if;
  if owner = uid then
    raise exception 'your guestbook is for your visitors' using errcode = '22023';
  end if;
  if exists (select 1 from social.blocks b where b.owner_id = owner and b.blocked_id = uid) then
    raise exception 'you cannot write in this guestbook' using errcode = '42501';
  end if;
  if char_length(cleaned) < 1 or char_length(cleaned) > 300 then
    raise exception 'a guestbook entry is 1 to 300 characters' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('talk:' || uid::text, 0));
  if (select count(*) from social.guestbook where author_id = uid and calgary_day = today) >= 30 then
    raise exception 'that is enough guestbook entries for today' using errcode = '54000';
  end if;
  first_today := not exists (select 1 from social.guestbook x where x.author_id = uid and x.house_id = social_guestbook_write.house_id
                             and x.calgary_day = today and x.removed_at is null);
  insert into social.guestbook (house_id, author_id, action_id, body, ip_hash, calgary_day)
  values (social_guestbook_write.house_id, uid, social_guestbook_write.action_id, cleaned, common.request_ip_hash(), today)
  returning * into g;
  perform talk.note_activity(uid);
  if first_today and char_length(cleaned) >= 20 then
    earned := materials.grant(uid, 'guestbook', g.id);
    if accounts.created_at_of(uid) <= now() - interval '24 hours' then
      perform materials.grant(owner, 'guestbook', md5('guestbook-owner:' || g.id::text)::uuid);
    end if;
  end if;
  perform social.award(uid);
  return jsonb_build_object('entry', social.entry_json(g, uid, owner), 'earned', earned);
end
$$;

-- Deletes an entry (its author or the house owner). Materials are kept.
create or replace function public.social_guestbook_delete(entry_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  g social.guestbook;
begin
  select * into g from social.guestbook where id = entry_id and removed_at is null;
  if not found or uid is null or (g.author_id <> uid and houses.owner_of(g.house_id) <> uid) then
    raise exception 'entry not found' using errcode = 'P0002';
  end if;
  update social.guestbook set removed_at = now() where id = entry_id;
end
$$;

-- The house owner blocks the author of an entry (and removes the entry).
create or replace function public.social_block_author(entry_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  g social.guestbook;
begin
  select * into g from social.guestbook where id = entry_id;
  if not found or uid is null or houses.owner_of(g.house_id) <> uid then
    raise exception 'entry not found' using errcode = 'P0002';
  end if;
  insert into social.blocks (owner_id, blocked_id) values (uid, g.author_id) on conflict do nothing;
  update social.guestbook set removed_at = coalesce(removed_at, now()) where house_id = g.house_id and author_id = g.author_id;
end
$$;

-- Favourite (or stop favouriting) the owner of a house.
create or replace function public.social_set_favourite(house_id uuid, favourite boolean)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  owner uuid := houses.owner_of(house_id);
begin
  if uid is null then
    raise exception 'sign in first' using errcode = '42501';
  end if;
  if owner is null or owner = uid then
    raise exception 'house not found' using errcode = 'P0002';
  end if;
  if favourite then
    insert into social.favourites (user_id, target_id) values (uid, owner) on conflict do nothing;
  else
    delete from social.favourites where user_id = uid and target_id = owner;
  end if;
  return favourite;
end
$$;

-- My favourites as public keys (to mark houses and float their posts).
create or replace function public.social_my_favourites()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(common.public_key(f.target_id)), '[]'::jsonb)
  from social.favourites f where f.user_id = auth.uid()
$$;

-- My badges and decoration items (awarding anything newly earned first), today's footprints.
create or replace function public.social_mine()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'sign in first' using errcode = '42501';
  end if;
  perform social.award(uid);
  return jsonb_build_object(
    'house_id', houses.house_of(uid),
    'badges', coalesce((select jsonb_agg(jsonb_build_object('badge', b.badge, 'name', c.name) order by b.calgary_day, b.badge)
                        from social.badges b join social.badge_catalog() c on c.badge = b.badge where b.user_id = uid), '[]'::jsonb),
    'items', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'item', i.item, 'name', coalesce(c.item_name, i.item),
                                                           'slot', i.slot, 'from', accounts.display_name_of(i.from_id)) order by i.created_at)
                       from social.items i left join social.badge_catalog() c on c.item = i.item where i.owner_id = uid), '[]'::jsonb),
    'visitors_today', (select count(*) from social.visits v where v.house_id = houses.house_of(uid) and v.calgary_day = common.calgary_day(now()))
  );
end
$$;

-- Put an item in a yard slot (null = back to the shed). Slots follow the house level (§9).
create or replace function public.social_place_item(item_id uuid, slot integer)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  slots integer;
begin
  if uid is null then
    raise exception 'sign in first' using errcode = '42501';
  end if;
  if not exists (select 1 from social.items where id = item_id and owner_id = uid) then
    raise exception 'item not found' using errcode = 'P0002';
  end if;
  slots := (houses.unlocks(houses.level_of(uid)) ->> 'yard_slots')::integer;
  if slot is not null and (slot < 0 or slot >= slots) then
    raise exception 'that yard slot is not open yet' using errcode = '42501';
  end if;
  if slot is not null then
    update social.items set slot = null where owner_id = uid and social.items.slot = social_place_item.slot;
  end if;
  update social.items set slot = social_place_item.slot where id = item_id;
end
$$;

-- Give one of my items to a neighbour I have a relationship with (it leaves my shed or yard).
create or replace function public.social_gift(item_id uuid, house_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  owner uuid := houses.owner_of(house_id);
begin
  if uid is null then
    raise exception 'sign in first' using errcode = '42501';
  end if;
  if owner is null or owner = uid then
    raise exception 'house not found' using errcode = 'P0002';
  end if;
  if not social.related(uid, owner) then
    raise exception 'gifts open after you have both signed each other''s guestbook' using errcode = '42501';
  end if;
  update social.items set owner_id = owner, from_id = uid, slot = null, calgary_day = common.calgary_day(now())
  where id = item_id and owner_id = uid;
  if not found then
    raise exception 'item not found' using errcode = 'P0002';
  end if;
end
$$;

-- Yards of all houses (for the map): items standing in slots, and the housewarming wreath.
create or replace function public.social_yards()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with yards as (
    select houses.house_of(i.owner_id) as house_id,
           jsonb_agg(jsonb_build_object('item', i.item, 'slot', i.slot) order by i.slot) as items
    from social.items i where i.slot is not null
    group by i.owner_id
  ),
  wreaths as (
    select distinct g.house_id from social.guestbook g
    where g.removed_at is null and g.calgary_day = houses.level_up_day_of(g.house_id)
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'house_id', coalesce(y.house_id, w.house_id),
    'items', coalesce(y.items, '[]'::jsonb),
    'wreath', w.house_id is not null)), '[]'::jsonb)
  from yards y full join wreaths w on w.house_id = y.house_id
  where coalesce(y.house_id, w.house_id) is not null
$$;

-- Return summary (§14): what changed since my last visit day, then records today as seen.
-- Shown only when the last visit was before today.
create or replace function public.social_return_summary()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  today date := common.calgary_day(now());
  since date;
  house uuid;
  result jsonb;
begin
  if uid is null then
    raise exception 'sign in first' using errcode = '42501';
  end if;
  select last_day into since from social.seen where user_id = uid;
  insert into social.seen (user_id, last_day) values (uid, today) on conflict (user_id) do update set last_day = excluded.last_day;
  if since is null or since >= today then
    return jsonb_build_object('show', false);
  end if;
  house := houses.house_of(uid);
  result := jsonb_build_object(
    'show', true,
    'days_away', today - since,
    'new_posts', (select count(*) from talk.board_count_since(since)),
    'helpful_received', (select coalesce(sum(amount), 0) from materials.entries
                         where user_id = uid and reason = 'helpful_received' and amount > 0 and calgary_day > since),
    'visitors', (select count(distinct visitor_id) from social.visits v where v.house_id = house and v.calgary_day > since),
    'guestbook', (select count(*) from social.guestbook g where g.house_id = house and g.removed_at is null and g.calgary_day > since),
    'new_neighbours', (select count(*) from houses.houses h where h.created_at > common.calgary_day_start(since + 1)
                       and accounts.community_of(h.user_id) = accounts.community_of(uid) and h.user_id <> uid)
  );
  return result;
end
$$;

-- talk helper for the summary: posts made after a Calgary day.
create or replace function talk.board_count_since(p_day date)
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$ select id from talk.posts where calgary_day > p_day and removed_at is null and hidden_at is null and group_id is null $$;

revoke all on all functions in schema social from public;
revoke all on function talk.board_count_since(date) from public;
do $$
declare f text;
begin
  for f in select unnest(array[
    'social_house(uuid)', 'social_visit(uuid)', 'social_guestbook_write(uuid, uuid, text)', 'social_guestbook_delete(uuid)',
    'social_block_author(uuid)', 'social_set_favourite(uuid, boolean)', 'social_my_favourites()', 'social_mine()',
    'social_place_item(uuid, integer)', 'social_gift(uuid, uuid)', 'social_yards()', 'social_return_summary()'
  ]) loop
    execute format('revoke all on function public.%s from public', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end
$$;
grant execute on function public.social_house(uuid) to anon;
grant execute on function public.social_yards() to anon;
