-- Module: discovery — the Railway Era's NPC jobs in the journal (requirement.md v2.5 §4a, §16).
-- Once the city has reached the Railway Era, its people (station master, porter, telegraph operator,
-- shopkeeper) can be met and recorded; meeting all of them earns "Met everyone at the station"
-- (a cosmetic badge with a luggage cart for the yard, never Materials). Before the era arrives they
-- are not in the journal and meeting them is refused.

create or replace function discovery.railway_jobs()
returns text[]
language sql
immutable
set search_path = ''
as $$ select array['station_master', 'porter', 'telegraph_operator', 'shopkeeper'] $$;

-- Every job a resident can meet now: the fort's, plus the railway's once that era is reached.
create or replace function discovery.jobs_now()
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  select case when eras.current() >= 2 then discovery.fort_jobs() || discovery.railway_jobs() else discovery.fort_jobs() end
$$;

create or replace function discovery.met_all_railway(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select count(*) from discovery.met m where m.user_id = p_user and m.job = any (discovery.railway_jobs()))
         = cardinality(discovery.railway_jobs())
$$;

create or replace function discovery.journal_json(p_user uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'jobs', to_jsonb(discovery.jobs_now()),
    'met', coalesce((select jsonb_agg(m.job order by m.calgary_day, m.job) from discovery.met m where m.user_id = p_user), '[]'::jsonb),
    'met_all', discovery.met_all_fort(p_user),
    'met_all_railway', discovery.met_all_railway(p_user),
    'found_cat', discovery.found_cat(p_user)
  )
$$;

create or replace function public.discovery_journal()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    return jsonb_build_object('jobs', to_jsonb(discovery.jobs_now()), 'met', '[]'::jsonb, 'met_all', false,
                              'met_all_railway', false, 'found_cat', false);
  end if;
  return discovery.journal_json(uid);
end
$$;

create or replace function public.discovery_meet(job text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  had_fort boolean;
  had_railway boolean;
begin
  if uid is null then raise exception 'sign in to keep a journal' using errcode = '42501'; end if;
  if job is null or not (job = any (discovery.jobs_now())) then
    raise exception 'unknown job' using errcode = '22023';
  end if;
  had_fort := discovery.met_all_fort(uid);
  had_railway := discovery.met_all_railway(uid);
  insert into discovery.met (user_id, job, calgary_day) values (uid, discovery_meet.job, common.calgary_day(now()))
  on conflict do nothing;
  perform social.award(uid);
  return discovery.journal_json(uid) || jsonb_build_object(
    'new_badge', (not had_fort and discovery.met_all_fort(uid)) or (not had_railway and discovery.met_all_railway(uid)));
end
$$;

revoke all on function discovery.railway_jobs() from public;
revoke all on function discovery.jobs_now() from public;
revoke all on function discovery.met_all_railway(uuid) from public;

-- Social: the railway journal badge (redefined with every earlier badge).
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
    ('original_fort', 'Original resident of the Fort Era', 'fort_plaque', 'Fort Era plaque'),
    ('met_railway', 'Met everyone at the station', 'luggage_cart', 'Luggage cart')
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
  if discovery.met_all_railway(p_user) then earned := array_append(earned, 'met_railway'); end if;
  for b in select c.* from social.badge_catalog() c where c.badge = any (earned) loop
    insert into social.badges (user_id, badge, calgary_day) values (p_user, b.badge, today) on conflict do nothing;
    if found then
      insert into social.items (owner_id, item, calgary_day) values (p_user, b.item, today);
    end if;
  end loop;
end
$$;
