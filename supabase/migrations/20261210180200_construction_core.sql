-- Module: construction — the building catalogue, weekly building votes, construction and
-- completion (requirement.md v2.1 §10.3, §12.2).
--
-- Each polity (the fort settlement, an independent village, a union village) holds a weekly
-- building vote when nothing is under construction. Options come only from the catalogue. A vote
-- closes at Calgary Monday 00:00 (Sunday midnight); the winner starts construction then.
-- Progress = Materials earned by the polity's active residents since the start (computed on read).
-- A building is complete when progress reaches its goal; its top contributor is recorded (Lv8).
-- The cycle advances lazily on reads (construction.tick, at most once a minute): no cron needed.

create schema if not exists construction;
revoke all on schema construction from public;

create table construction.catalogue (
  key text primary key,
  name text not null,
  -- fort: settlement buildings; village: village buildings; persona: a village's persona
  -- building; landmark: a village's signature landmark (named per village); union: the union hall.
  kind text not null check (kind in ('fort', 'village', 'persona', 'landmark', 'union')),
  persona text,
  goal integer not null check (goal > 0),
  sort integer not null
);
alter table construction.catalogue enable row level security;

insert into construction.catalogue (key, name, kind, persona, goal, sort) values
  ('well', 'Town well', 'fort', null, 150, 1),
  ('general_store', 'General store', 'fort', null, 250, 2),
  ('bakery', 'Bakery', 'fort', null, 300, 3),
  ('blacksmith', 'Blacksmith', 'fort', null, 350, 4),
  ('stable', 'Livery stable', 'fort', null, 350, 5),
  ('bandstand', 'Bandstand', 'fort', null, 400, 6),
  ('post_office', 'Post office', 'fort', null, 450, 7),
  ('schoolhouse', 'Schoolhouse', 'fort', null, 500, 8),
  ('ferry_landing', 'Ferry landing', 'fort', null, 600, 9),
  ('hotel', 'Hotel', 'fort', null, 800, 10),
  ('village_green', 'Village green with a gazebo', 'village', null, 250, 1),
  ('village_store', 'Village store', 'village', null, 250, 2),
  ('village_bakery', 'Village bakery', 'village', null, 300, 3),
  ('playground', 'Playground', 'village', null, 300, 4),
  ('village_rink', 'Outdoor rink', 'village', null, 400, 5),
  ('village_school', 'Village school', 'village', null, 500, 6),
  ('library', 'Library', 'village', null, 600, 7),
  ('fire_hall', 'Fire hall', 'village', null, 700, 8),
  ('beach_house', 'Lakeside beach house', 'persona', 'lake', 500, 1),
  ('boathouse', 'Boathouse', 'persona', 'river', 500, 2),
  ('lookout', 'Hilltop lookout', 'persona', 'hill_view', 500, 3),
  ('clock_tower', 'Main street clock tower', 'persona', 'historic_main_street', 500, 4),
  ('food_hall', 'Food hall', 'persona', 'food_street', 500, 5),
  ('rink_hall', 'Community rink hall', 'persona', 'mature_suburb', 500, 6),
  ('splash_pavilion', 'Splash park pavilion', 'persona', 'new_suburb', 500, 7),
  ('clubhouse', 'Golf clubhouse', 'persona', 'golf', 500, 8),
  ('observation_tower', 'Observation tower', 'persona', 'downtown', 500, 9),
  ('exhibition_hall', 'Exhibition hall', 'persona', 'special_district', 500, 10),
  ('landmark', 'Signature landmark', 'landmark', null, 600, 1),
  ('union_hall', 'Union hall', 'union', null, 400, 1);

create table construction.votes (
  id uuid primary key default gen_random_uuid(),
  polity text not null,
  -- 'building' (weekly) or 'persona' (a village's first vote: its persona building).
  kind text not null check (kind in ('building', 'persona')),
  -- [{key, name}] in display order.
  options jsonb not null,
  opened_at timestamptz not null default now(),
  closes_at timestamptz not null,
  closed_at timestamptz,
  winner text
);
alter table construction.votes enable row level security;
create unique index votes_one_open on construction.votes (polity) where closed_at is null;

create table construction.ballots (
  vote_id uuid not null references construction.votes (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  option text not null,
  created_at timestamptz not null default now(),
  primary key (vote_id, user_id)
);
alter table construction.ballots enable row level security;

create table construction.projects (
  id uuid primary key default gen_random_uuid(),
  polity text not null,
  key text not null references construction.catalogue (key),
  name text not null,
  goal integer not null,
  vote_id uuid references construction.votes (id),
  started_at timestamptz not null,
  completed_at timestamptz,
  completed_day date,
  top_contributor uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default clock_timestamp()
);
alter table construction.projects enable row level security;
create unique index projects_one_active on construction.projects (polity) where completed_at is null;
create unique index projects_once on construction.projects (polity, key);

create table construction.ticked (
  id boolean primary key default true check (id),
  at timestamptz not null
);
alter table construction.ticked enable row level security;

-- Calgary Monday 00:00 after now (the end of Sunday): when this week's vote closes.
create or replace function construction.week_close(p_now timestamptz)
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select common.calgary_day_start(d + (8 - extract(isodow from d)::integer))
  from (select common.calgary_day(p_now) as d) x
$$;

-- Residents of a polity, and those active (Talk in the last 30 Calgary days).
create or replace function construction.residents(p_polity text, p_active boolean)
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select m.user_id from accounts.community_members() m
  where communities.polity_of(m.community_code) = p_polity
    and (not p_active or m.user_id in (select a.user_id from talk.active_users(common.calgary_day(now()) - 29) a))
$$;

-- A project's progress: Materials earned by the polity's active residents since it started.
create or replace function construction.earned(p_project construction.projects)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(sum(e.total), 0)::integer
  from materials.earned_since(array(select construction.residents(p_project.polity, true)), p_project.started_at) e
$$;

-- The options of a polity's next vote: three not-yet-built buildings from its catalogue, turned
-- by the week so the same three do not repeat. A village's first vote is its persona vote.
create or replace function construction.options_for(p_polity text, p_personas text[], p_landmark text, p_week integer)
returns table (kind text, options jsonb)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  persona_built boolean := exists (
    select 1 from construction.projects p join construction.catalogue c on c.key = p.key
    where p.polity = p_polity and c.kind in ('persona', 'landmark'));
  pool jsonb;
  n integer;
begin
  if p_polity <> 'settlement' and not persona_built then
    select jsonb_agg(jsonb_build_object('key', c.key, 'name', c.name) order by c.sort)
      into pool
    from construction.catalogue c
    where c.kind = 'persona' and c.persona = any (coalesce(p_personas, '{}'));
    if p_landmark is not null then
      pool := coalesce(pool, '[]'::jsonb) || jsonb_build_array(jsonb_build_object('key', 'landmark', 'name', p_landmark));
    end if;
    if jsonb_array_length(coalesce(pool, '[]'::jsonb)) < 2 then
      pool := coalesce(pool, '[]'::jsonb) || coalesce((
        select jsonb_agg(jsonb_build_object('key', c.key, 'name', c.name) order by c.sort)
        from (select * from construction.catalogue c where c.kind = 'village' order by c.sort limit 2) c), '[]'::jsonb);
    end if;
    return query select 'persona'::text, (select jsonb_agg(x) from (select x from jsonb_array_elements(pool) x limit 3) y);
    return;
  end if;

  select jsonb_agg(jsonb_build_object('key', c.key, 'name', c.name) order by c.sort), count(*)
    into pool, n
  from construction.catalogue c
  where c.kind = case when p_polity = 'settlement' then 'fort' else 'village' end
    and not exists (select 1 from construction.projects p where p.polity = p_polity and p.key = c.key);
  if n = 0 then
    return;
  end if;
  return query
    select 'building'::text, jsonb_agg(pool -> ((p_week + i) % n)::integer order by i)
    from generate_series(0, least(n, 3) - 1) i;
end
$$;

-- Advances every polity's cycle: union halls, completions, closing due votes, opening new votes.
create or replace function construction.tick(p_force boolean default false)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  pol record;
  pr construction.projects;
  v construction.votes;
  win text;
  win_name text;
  opt record;
  top uuid;
  week integer := (common.calgary_day(now()) - date '2026-01-05') / 7;
begin
  if not p_force and exists (select 1 from construction.ticked where at > now() - interval '60 seconds') then
    return;
  end if;
  perform pg_advisory_xact_lock(hashtext('construction.tick'));
  insert into construction.ticked (id, at) values (true, now()) on conflict (id) do update set at = excluded.at;
  perform communities.refresh(p_force);

  for pol in select * from communities.polities() loop
    -- A union village's shared goal: its union hall, started when the union forms.
    if pol.polity like 'u:%' and not exists (select 1 from construction.projects where polity = pol.polity and key = 'union_hall') then
      insert into construction.projects (polity, key, name, goal, started_at)
      select pol.polity, c.key, c.name, c.goal, now() from construction.catalogue c where c.key = 'union_hall'
      on conflict do nothing;
    end if;

    -- Completion.
    select * into pr from construction.projects where polity = pol.polity and completed_at is null;
    if found and construction.earned(pr) >= pr.goal then
      select e.user_id into top
      from materials.earned_since(array(select construction.residents(pol.polity, true)), pr.started_at) e
      order by e.total desc, e.user_id limit 1;
      update construction.projects
      set completed_at = now(), completed_day = common.calgary_day(now()), top_contributor = top
      where id = pr.id;
    end if;

    -- Close a due vote; the winner starts construction at the close (Monday 00:00 Calgary).
    select * into v from construction.votes where polity = pol.polity and closed_at is null;
    if found and v.closes_at <= now() then
      select b.option into win
      from construction.ballots b
      join lateral (select (o ->> 'name') as name, ord from jsonb_array_elements(v.options) with ordinality as t(o, ord) where o ->> 'key' = b.option) o on true
      where b.vote_id = v.id
      group by b.option
      order by count(*) desc, min(o.ord)
      limit 1;
      update construction.votes set closed_at = now(), winner = win where id = v.id;
      if win is not null and not exists (select 1 from construction.projects where polity = pol.polity and completed_at is null) then
        select o ->> 'name' into win_name from jsonb_array_elements(v.options) o where o ->> 'key' = win;
        insert into construction.projects (polity, key, name, goal, vote_id, started_at)
        select pol.polity, c.key, win_name, c.goal, v.id, v.closes_at from construction.catalogue c where c.key = win
        on conflict do nothing;
      end if;
    end if;

    -- Open this week's vote when nothing is being built and no vote is open.
    if not exists (select 1 from construction.votes where polity = pol.polity and closed_at is null)
       and not exists (select 1 from construction.projects where polity = pol.polity and completed_at is null) then
      select * into opt from construction.options_for(pol.polity, pol.personas, pol.landmark, week);
      if opt.options is not null and jsonb_array_length(opt.options) >= 2 then
        insert into construction.votes (polity, kind, options, closes_at)
        values (pol.polity, opt.kind, opt.options, construction.week_close(now()));
      end if;
    end if;
  end loop;
end
$$;

create or replace function construction.is_top_contributor(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from construction.projects where top_contributor = p_user and completed_at is not null)
$$;

create or replace function construction.vote_json(v construction.votes, p_viewer uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', v.id,
    'kind', v.kind,
    'closes_at', v.closes_at,
    'closed', v.closed_at is not null,
    'winner', v.winner,
    'total', (select count(*) from construction.ballots b where b.vote_id = v.id),
    'my_vote', (select b.option from construction.ballots b where b.vote_id = v.id and b.user_id = p_viewer),
    'options', (
      select jsonb_agg(jsonb_build_object(
        'key', o ->> 'key', 'name', o ->> 'name',
        'votes', (select count(*) from construction.ballots b where b.vote_id = v.id and b.option = o ->> 'key')
      ) order by ord)
      from jsonb_array_elements(v.options) with ordinality as t(o, ord))
  )
$$;

create or replace function construction.project_json(p construction.projects)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', p.id,
    'key', p.key,
    'name', p.name,
    'asset_key', 'building.' || p.key,
    'goal', p.goal,
    'earned', case when p.completed_at is null then least(construction.earned(p), p.goal) else p.goal end,
    'started_day', common.calgary_day(p.started_at),
    'completed_day', p.completed_day,
    'top_contributor', case when p.completed_at is null then null else accounts.display_name_of(p.top_contributor) end
  )
$$;

revoke all on all functions in schema construction from public;
grant execute on function construction.tick(boolean) to service_role;
grant execute on function construction.is_top_contributor(uuid) to service_role;

-- RPC: a polity's vote, construction and buildings (default: mine; visitors see the settlement).
create or replace function public.construction_state(polity text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  mine text := case when uid is null or accounts.community_of(uid) is null then null else communities.polity_of(accounts.community_of(uid)) end;
  p text := coalesce(polity, mine, 'settlement');
  v construction.votes;
  pr construction.projects;
begin
  perform construction.tick(false);
  select * into v from construction.votes x where x.polity = p and x.closed_at is null;
  select * into pr from construction.projects x where x.polity = p and x.completed_at is null;
  return jsonb_build_object(
    'polity', p,
    'name', coalesce((select x.name from communities.polities() x where x.polity = p), case when p = 'settlement' then 'Fort Calgary settlement' end),
    'mine', coalesce(p = mine, false),
    'vote', case when v.id is null then null else construction.vote_json(v, uid) end,
    'last_vote', (select construction.vote_json(x, uid) from construction.votes x
                  where x.polity = p and x.closed_at is not null order by x.closed_at desc limit 1),
    'project', case when pr.id is null then null else construction.project_json(pr) end,
    'built', coalesce((select jsonb_agg(construction.project_json(x) order by x.completed_at, x.id)
                       from construction.projects x where x.polity = p and x.completed_at is not null), '[]'::jsonb)
  );
end
$$;

-- RPC: one vote per account; only residents of the polity; only while the vote is open.
create or replace function public.construction_vote(vote_id uuid, option text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := talk.require_writer();
  v construction.votes;
begin
  select * into v from construction.votes x where x.id = vote_id;
  if v.id is null then
    raise exception 'no such vote' using errcode = '22023';
  end if;
  if v.closed_at is not null or v.closes_at <= now() then
    raise exception 'this vote has closed' using errcode = '22023';
  end if;
  if communities.polity_of(accounts.community_of(uid)) <> v.polity then
    raise exception 'only residents who build here can vote' using errcode = '42501';
  end if;
  if not exists (select 1 from jsonb_array_elements(v.options) o where o ->> 'key' = option) then
    raise exception 'not an option of this vote' using errcode = '22023';
  end if;
  insert into construction.ballots (vote_id, user_id, option) values (v.id, uid, option)
  on conflict do nothing;
  if not found then
    raise exception 'you voted already' using errcode = '22023';
  end if;
  return construction.vote_json(v, uid);
end
$$;

-- RPC: every building on the map (built and under construction), per polity.
create or replace function public.construction_map()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  perform construction.tick(false);
  return coalesce((
    select jsonb_agg(construction.project_json(p) || jsonb_build_object(
      'polity', p.polity,
      'done', p.completed_at is not null,
      'lot', l.lot
    ) order by p.polity, l.lot)
    from construction.projects p
    -- Lot number within the polity, in the order building started (a lot never changes).
    join (select x.id, (row_number() over (partition by x.polity order by x.created_at, x.id) - 1)::integer as lot
          from construction.projects x) l on l.id = p.id
  ), '[]'::jsonb);
end
$$;

revoke all on function public.construction_state(text) from public;
revoke all on function public.construction_vote(uuid, text) from public;
revoke all on function public.construction_map() from public;
grant execute on function public.construction_state(text) to anon, authenticated;
grant execute on function public.construction_vote(uuid, text) to authenticated;
grant execute on function public.construction_map() to anon, authenticated;

-- houses: Lv8 needs the top contribution to a completed community building.
create or replace function houses.is_top_contributor(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$ select construction.is_top_contributor(p_user) $$;
