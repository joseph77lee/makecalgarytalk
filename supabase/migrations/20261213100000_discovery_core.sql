-- Module: discovery — the NPC journal and the hidden cat (requirement.md v2.5 §4a, §16).
-- NPC behaviour runs on the client only; the server keeps only which Fort Era jobs a resident has
-- met and whether they found the cat. Rewards are cosmetic badges with a yard decoration (social),
-- never Materials.

create schema if not exists discovery;
revoke all on schema discovery from public;

-- Every Fort Era job an NPC can have (§4a). Meeting all of them earns "Met everyone in the fort".
create or replace function discovery.fort_jobs()
returns text[]
language sql
immutable
set search_path = ''
as $$
  select array['nwmp', 'blacksmith', 'carpenter', 'trader', 'cook', 'laundress', 'farmer', 'teacher',
               'doctor', 'mail_rider', 'fisher', 'kids', 'elder']
$$;

create table discovery.met (
  user_id uuid not null references auth.users (id) on delete cascade,
  job text not null,
  calgary_day date not null,
  primary key (user_id, job)
);
alter table discovery.met enable row level security;

create table discovery.found (
  user_id uuid not null references auth.users (id) on delete cascade,
  thing text not null check (thing in ('cat')),
  calgary_day date not null,
  primary key (user_id, thing)
);
alter table discovery.found enable row level security;

create or replace function discovery.met_all_fort(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select count(*) from discovery.met m where m.user_id = p_user and m.job = any (discovery.fort_jobs()))
         = cardinality(discovery.fort_jobs())
$$;

create or replace function discovery.found_cat(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from discovery.found f where f.user_id = p_user and f.thing = 'cat')
$$;

create or replace function discovery.journal_json(p_user uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'jobs', to_jsonb(discovery.fort_jobs()),
    'met', coalesce((select jsonb_agg(m.job order by m.calgary_day, m.job) from discovery.met m where m.user_id = p_user), '[]'::jsonb),
    'met_all', discovery.met_all_fort(p_user),
    'found_cat', discovery.found_cat(p_user)
  )
$$;

-- My journal (signed in). Anonymous viewers get the job list with nothing met.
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
    return jsonb_build_object('jobs', to_jsonb(discovery.fort_jobs()), 'met', '[]'::jsonb, 'met_all', false, 'found_cat', false);
  end if;
  return discovery.journal_json(uid);
end
$$;

-- Records meeting an NPC of a job (tapping it). Idempotent: a job is met once.
create or replace function public.discovery_meet(job text)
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
  if job is null or not (job = any (discovery.fort_jobs())) then
    raise exception 'unknown job' using errcode = '22023';
  end if;
  had := discovery.met_all_fort(uid);
  insert into discovery.met (user_id, job, calgary_day) values (uid, discovery_meet.job, common.calgary_day(now()))
  on conflict do nothing;
  perform social.award(uid);
  return discovery.journal_json(uid) || jsonb_build_object('new_badge', not had and discovery.met_all_fort(uid));
end
$$;

-- Records finding the hidden cat (tapping it). Idempotent.
create or replace function public.discovery_find_cat()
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
  had := discovery.found_cat(uid);
  insert into discovery.found (user_id, thing, calgary_day) values (uid, 'cat', common.calgary_day(now()))
  on conflict do nothing;
  perform social.award(uid);
  return discovery.journal_json(uid) || jsonb_build_object('new_badge', not had);
end
$$;

revoke all on function discovery.fort_jobs() from public;
revoke all on function discovery.met_all_fort(uuid) from public;
revoke all on function discovery.found_cat(uuid) from public;
revoke all on function discovery.journal_json(uuid) from public;
revoke all on function public.discovery_journal() from public;
grant execute on function public.discovery_journal() to anon, authenticated;
revoke all on function public.discovery_meet(text) from public;
grant execute on function public.discovery_meet(text) to authenticated;
revoke all on function public.discovery_find_cat() from public;
grant execute on function public.discovery_find_cat() to authenticated;

-- Social: two more badges, each with its yard decoration (redefined with every earlier badge).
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
    ('found_cat', 'Found the fort cat', 'cat_bowl', 'Cat''s bowl')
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
  for b in select c.* from social.badge_catalog() c where c.badge = any (earned) loop
    insert into social.badges (user_id, badge, calgary_day) values (p_user, b.badge, today) on conflict do nothing;
    if found then
      insert into social.items (owner_id, item, calgary_day) values (p_user, b.item, today);
    end if;
  end loop;
end
$$;
