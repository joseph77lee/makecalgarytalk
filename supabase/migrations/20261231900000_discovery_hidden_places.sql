-- Module: discovery — the six hidden places on the city map (requirement.md v2.47 §16). Tapping one
-- records it once per resident; finding all six earns a cosmetic badge with a spyglass for the yard,
-- never Materials.

create or replace function discovery.hidden_places()
returns text[]
language sql
immutable
set search_path = ''
as $$ select array['boulder', 'painter', 'treehouse', 'beaver_dam', 'squirrel_town', 'outhouse'] $$;
revoke all on function discovery.hidden_places() from public;

alter table discovery.found drop constraint found_thing_check;
alter table discovery.found add constraint found_thing_check
  check (thing in ('cat', 'boulder', 'painter', 'treehouse', 'beaver_dam', 'squirrel_town', 'outhouse'));

create or replace function discovery.found_all_places(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select count(*) from discovery.found f where f.user_id = p_user and f.thing = any (discovery.hidden_places()))
         = cardinality(discovery.hidden_places())
$$;
revoke all on function discovery.found_all_places(uuid) from public;

-- The journal also carries which places I have found.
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
    'found_cat', discovery.found_cat(p_user),
    'places', coalesce((select jsonb_agg(f.thing order by f.calgary_day, f.thing) from discovery.found f
                        where f.user_id = p_user and f.thing = any (discovery.hidden_places())), '[]'::jsonb)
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
                              'met_all_railway', false, 'found_cat', false, 'places', '[]'::jsonb);
  end if;
  return discovery.journal_json(uid);
end
$$;

-- Records finding a hidden place (tapping it). Idempotent: a place is found once.
create or replace function public.discovery_find_place(place text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  had boolean;
begin
  if uid is null then raise exception 'sign in to keep a journal' using errcode = '42501'; end if;
  if place is null or not (place = any (discovery.hidden_places())) then
    raise exception 'unknown place' using errcode = '22023';
  end if;
  had := discovery.found_all_places(uid);
  insert into discovery.found (user_id, thing, calgary_day) values (uid, discovery_find_place.place, common.calgary_day(now()))
  on conflict do nothing;
  perform social.award(uid);
  return discovery.journal_json(uid) || jsonb_build_object('new_badge', not had and discovery.found_all_places(uid));
end
$$;
revoke all on function public.discovery_find_place(text) from public;
grant execute on function public.discovery_find_place(text) to authenticated;

-- Social: the hidden places' badge (redefined with every earlier badge).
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
    ('met_railway', 'Met everyone at the station', 'luggage_cart', 'Luggage cart'),
    ('monthly_supporter', 'Monthly supporter', 'supporter_lantern', 'Supporter''s lantern'),
    ('pioneer_supporter', 'Pioneer supporter', 'pioneer_flag', 'Pioneer flag'),
    ('found_places', 'Found every hidden place', 'spyglass', 'Spyglass')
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
  if payments.ever_monthly(p_user) then earned := array_append(earned, 'monthly_supporter'); end if;
  if payments.bought_pack(p_user) then earned := array_append(earned, 'pioneer_supporter'); end if;
  if discovery.found_all_places(p_user) then earned := array_append(earned, 'found_places'); end if;
  for b in select c.* from social.badge_catalog() c where c.badge = any (earned) loop
    insert into social.badges (user_id, badge, calgary_day) values (p_user, b.badge, today) on conflict do nothing;
    if found then
      insert into social.items (owner_id, item, calgary_day) values (p_user, b.item, today);
    end if;
  end loop;
end
$$;
