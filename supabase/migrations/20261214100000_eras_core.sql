-- Module eras: the city's era progression (requirement.md v2.5 §5).
-- Eras unlock by total registered residents and never go backward: the moment the city first
-- reaches an implemented era is recorded once (append-only), with a snapshot of the city as it was
-- (the Era Museum), and the residents who joined before it earn the "Original resident" badge.
-- Only implemented eras are reached; later ones show as "coming soon".

create schema if not exists eras;
revoke all on schema eras from public, anon, authenticated;

create table eras.eras (
  n integer primary key,
  key text not null unique,
  name text not null,
  years text not null,
  -- Total registered residents that unlock it (0 = from the start).
  threshold integer not null,
  -- The next era's teaser shows from this many residents (null: as soon as it is next).
  teaser_from integer,
  -- Built in this version (later eras show as a silhouette / "coming soon").
  implemented boolean not null
);
alter table eras.eras enable row level security;

insert into eras.eras (n, key, name, years, threshold, teaser_from, implemented) values
  (1, 'fort', 'Fort Era', '1875–1882', 0, null, true),
  (2, 'railway', 'Railway & Town', '1883–1893', 50, 30, true),
  (3, 'sandstone', 'Sandstone City', '1894–1911', 300, null, false),
  (4, 'stampede', 'Stampede & First Oil', '1912–1946', 1000, null, false),
  (5, 'oil', 'Oil Capital', '1947–1979', 3000, null, false),
  (6, 'olympic', 'Olympic City', '1980–1999', 7000, null, false),
  (7, 'skyline', 'Modern Skyline', '2000–2025', 15000, null, false),
  (8, 'future', 'Future City', '2026+', 30000, null, false);

-- When the city first reached each era (append-only; the Fort Era is reached by definition).
create table eras.reached (
  era integer primary key references eras.eras (n),
  reached_at timestamptz not null default clock_timestamp(),
  calgary_day date not null,
  residents integer not null
);
alter table eras.reached enable row level security;

-- The Era Museum: the whole city as it stood when an era ended (saved at the next era's arrival).
create table eras.museum (
  era integer primary key references eras.eras (n),
  calgary_day date not null,
  snapshot jsonb not null
);
alter table eras.museum enable row level security;

-- Residents who have watched an era's arrival cutscene (it plays once per resident).
create table eras.seen (
  user_id uuid not null references auth.users (id) on delete cascade,
  era integer not null references eras.eras (n),
  primary key (user_id, era)
);
alter table eras.seen enable row level security;

-- Operator settings (one row): the marketplace switch override (requirement §13.1).
create table eras.settings (
  id boolean primary key default true check (id),
  -- null: follow the default (opens with the Railway Era); true/false: the operator's choice.
  market_override boolean
);
alter table eras.settings enable row level security;
insert into eras.settings (id, market_override) values (true, null);

-- The city's current era number: the highest era reached.
create or replace function eras.current()
returns integer
language sql
stable
set search_path = ''
as $$ select coalesce(max(era), 1) from eras.reached $$;

-- The whole city for the Era Museum: houses (without who is looking), signposts, yards, community
-- stages and buildings, as the map reads them.
create or replace function eras.city_snapshot()
returns jsonb
language plpgsql
volatile
set search_path = ''
as $$
declare
  houses jsonb := public.houses_settlement();
begin
  return jsonb_build_object(
    'houses', coalesce((select jsonb_agg(h - 'mine') from jsonb_array_elements(houses) h), '[]'::jsonb),
    'signposts', public.questions_signposts(),
    'stages', public.communities_stages(),
    'buildings', public.construction_map(),
    'residents', public.accounts_resident_count()
  );
end
$$;

-- Records every implemented era the city has now reached and not recorded yet (idempotent): the
-- snapshot of the era that ends goes to the museum first. Called on reads (compute-on-read).
create or replace function eras.reach()
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  total integer := public.accounts_resident_count();
  today date := common.calgary_day(now());
  e record;
begin
  insert into eras.reached (era, reached_at, calgary_day, residents)
  values (1, '2026-01-01T00:00:00Z', '2026-01-01', 0)
  on conflict (era) do nothing;
  for e in
    select * from eras.eras
    where implemented and threshold <= total and n > 1
      and not exists (select 1 from eras.reached r where r.era = eras.eras.n)
    order by n
  loop
    -- Serialise concurrent first readers: only one records the transition.
    perform pg_advisory_xact_lock(hashtext('eras.reach'));
    if exists (select 1 from eras.reached r where r.era = e.n) then
      continue;
    end if;
    insert into eras.museum (era, calgary_day, snapshot)
    values (e.n - 1, today, eras.city_snapshot())
    on conflict (era) do nothing;
    insert into eras.reached (era, calgary_day, residents) values (e.n, today, total);
  end loop;
end
$$;

-- Did this resident join during the given era (before the next era was reached)?
create or replace function eras.original_of(p_user uuid, p_era text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from eras.eras e
    join eras.reached nxt on nxt.era = e.n + 1
    join accounts.profiles p on p.user_id = p_user
    where e.key = p_era
      and p.community_code is not null and p.display_name is not null
      and p.created_at < nxt.reached_at
  )
$$;

-- Is the marketplace open (operator override, else open once the Railway Era is reached)?
create or replace function eras.market_open()
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce((select market_override from eras.settings), eras.current() >= 2)
$$;

-- The era status for the map's top card, the board countdown and the transition: current and next
-- era, residents, whether the next era's teaser shows, "coming soon" for unbuilt eras, every
-- transition so far, the museum eras, whether this resident still has to watch an arrival, and the
-- marketplace switch.
create or replace function public.eras_status()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  total integer;
  cur integer;
  nxt record;
  unseen integer;
begin
  perform eras.reach();
  total := public.accounts_resident_count();
  cur := eras.current();
  select * into nxt from eras.eras where n = cur + 1;
  select max(r.era) into unseen
  from eras.reached r
  where auth.uid() is not null and r.era > 1
    and not exists (select 1 from eras.seen s where s.user_id = auth.uid() and s.era = r.era)
    -- Only residents who were here before the era arrived watch it arrive.
    and exists (select 1 from accounts.profiles p where p.user_id = auth.uid() and p.created_at < r.reached_at);
  return jsonb_build_object(
    'residents', total,
    'era', (select jsonb_build_object('n', e.n, 'key', e.key, 'name', e.name, 'years', e.years) from eras.eras e where e.n = cur),
    'next', case when nxt.n is null then null else jsonb_build_object(
      'n', nxt.n, 'key', nxt.key, 'name', nxt.name, 'years', nxt.years, 'threshold', nxt.threshold,
      'left', greatest(0, nxt.threshold - total),
      'teaser', total >= coalesce(nxt.teaser_from, 0),
      'coming_soon', not nxt.implemented and total >= nxt.threshold
    ) end,
    'reached', coalesce((select jsonb_agg(jsonb_build_object('n', r.era, 'key', e.key, 'calgary_day', r.calgary_day, 'residents', r.residents) order by r.era)
                         from eras.reached r join eras.eras e on e.n = r.era), '[]'::jsonb),
    'museum', coalesce((select jsonb_agg(jsonb_build_object('n', m.era, 'key', e.key, 'name', e.name, 'calgary_day', m.calgary_day) order by m.era)
                        from eras.museum m join eras.eras e on e.n = m.era), '[]'::jsonb),
    'arrival', (select jsonb_build_object('n', e.n, 'key', e.key, 'name', e.name) from eras.eras e where e.n = unseen),
    'market_open', eras.market_open()
  );
end
$$;

-- The museum snapshot of one era (the city as it stood when that era ended).
create or replace function public.eras_museum(era_key text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('key', e.key, 'name', e.name, 'years', e.years, 'calgary_day', m.calgary_day, 'snapshot', m.snapshot)
  from eras.museum m join eras.eras e on e.n = m.era
  where e.key = era_key
$$;

-- This resident has watched an era's arrival (idempotent).
create or replace function public.eras_mark_seen(era_n integer)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'sign in first';
  end if;
  insert into eras.seen (user_id, era) values (auth.uid(), era_n) on conflict do nothing;
end
$$;

revoke all on function public.eras_status() from public;
grant execute on function public.eras_status() to anon, authenticated;
revoke all on function public.eras_museum(text) from public;
grant execute on function public.eras_museum(text) to anon, authenticated;
revoke all on function public.eras_mark_seen(integer) from public;
grant execute on function public.eras_mark_seen(integer) to authenticated;

-- Houses: the style follows the city's era (was always 'fort' until the era engine).
create or replace function houses.current_era()
returns text
language sql
stable
set search_path = ''
as $$ select e.key from eras.eras e where e.n = eras.current() $$;

-- Social: the original-resident badge with its yard plaque (redefined with every earlier badge).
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
    ('guestbook_3', 'Good neighbour', 'mailbox', 'Painted mailbox'),
    ('held_wall', 'Held the wall', 'wall_shield', 'Wall shield'),
    ('met_fort', 'Met everyone in the fort', 'hitching_post', 'Hitching post'),
    ('found_cat', 'Found the fort cat', 'cat_bowl', 'Cat''s bowl'),
    ('original_fort', 'Original resident of the Fort Era', 'fort_plaque', 'Fort Era plaque')
$$;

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
  if weather.held_wall(p_user) then earned := array_append(earned, 'held_wall'); end if;
  if discovery.met_all_fort(p_user) then earned := array_append(earned, 'met_fort'); end if;
  if discovery.found_cat(p_user) then earned := array_append(earned, 'found_cat'); end if;
  if eras.original_of(p_user, 'fort') then earned := array_append(earned, 'original_fort'); end if;
  for b in select c.* from social.badge_catalog() c where c.badge = any (earned) loop
    insert into social.badges (user_id, badge, calgary_day) values (p_user, b.badge, today) on conflict do nothing;
    if found then
      insert into social.items (owner_id, item, calgary_day) values (p_user, b.item, today);
    end if;
  end loop;
end
$$;
