-- Module: weather — real Calgary weather on the map (requirement.md v2.3 §4.3, §14, §15.2).
-- The scheduled Edge Function `weather-sync` fetches ECCC current conditions for Calgary and
-- calls public.weather_record() (service role only). Each observation is one appended row that
-- also carries the derived state, the chinook flag and the snow cover, so reading is one row.
-- Clients read public.weather_now(). Hold the Wall (severe-weather days) gives a badge only
-- (social), never Materials.

create schema if not exists weather;
revoke all on schema weather from public;

create table weather.observations (
  id bigint generated always as identity primary key,
  -- ECCC's observation time: the same observation is stored once (idempotent sync).
  observed_at timestamptz not null unique,
  fetched_at timestamptz not null default now(),
  condition text not null check (char_length(condition) between 1 and 80),
  temp_c numeric(4, 1),
  wind_bearing numeric(5, 1) check (wind_bearing is null or wind_bearing between 0 and 360),
  wind_kmh numeric(5, 1),
  -- Derived when recorded:
  state text not null check (state in ('clear', 'cloudy', 'rain', 'snow', 'fog', 'storm', 'chinook')),
  severe boolean not null,
  snow_cover numeric(3, 2) not null check (snow_cover between 0 and 1)
);
alter table weather.observations enable row level security;

-- Hold the Wall: one row per resident per Calgary day they held the wall.
create table weather.wall (
  user_id uuid not null references auth.users (id) on delete cascade,
  calgary_day date not null,
  action_id uuid not null unique,
  primary key (user_id, calgary_day)
);
alter table weather.wall enable row level security;

-- ECCC condition text -> one of the six sky states (chinook is decided separately).
-- 'Partly cloudy' and 'Mainly sunny' count as clear (mostly sun); unknown text counts as cloudy.
create or replace function weather.map_condition(p_condition text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when c ~ 'thunder|hail' then 'storm'
    when c ~ 'snow|flurr|ice pellet|blizzard' then 'snow'
    when c ~ 'rain|shower|drizzle' then 'rain'
    when c ~ 'fog|mist|haze|smoke' then 'fog'
    when c ~ 'partly cloudy|mainly sunny|a few clouds|mainly clear|sunny|clear' then 'clear'
    when c ~ 'cloud|overcast' then 'cloudy'
    else 'cloudy'
  end
  from (select lower(coalesce(p_condition, '')) as c) x
$$;

-- Severe weather (Hold the Wall): blizzards, blowing snow, hail and thunderstorms.
create or replace function weather.is_severe(p_condition text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select lower(coalesce(p_condition, '')) ~ 'blizzard|blowing snow|hail|thunder'
$$;

-- Chinook rule (draft, §15.2; tune with real data): December–February (Calgary month), the
-- temperature rose 10 °C or more within the last 12 hours, and the wind is westerly (SW to NW).
create or replace function weather.is_chinook(p_at timestamptz, p_temp numeric, p_bearing numeric)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select extract(month from common.calgary_day(p_at)) in (12, 1, 2)
    and p_temp is not null
    and p_bearing between 202.5 and 337.5
    and coalesce(p_temp - (select min(o.temp_c) from weather.observations o
                           where o.observed_at >= p_at - interval '12 hours' and o.observed_at < p_at), 0) >= 10
$$;

-- Snow cover without recent data: a winter default, bare ground otherwise.
create or replace function weather.default_snow(p_day date)
returns numeric
language sql
stable
set search_path = ''
as $$
  select case when common.season(p_day) = 'winter' then 0.8 else 0 end::numeric
$$;

-- How much the snow cover changes over an observation: snow adds, warm hours melt (a chinook
-- melts twice as fast). `hours` is the time since the previous observation (at most 3).
create or replace function weather.snow_step(p_cover numeric, p_state text, p_temp numeric, p_hours numeric)
returns numeric
language sql
immutable
set search_path = ''
as $$
  select greatest(0, least(1, p_cover + case
    when p_state = 'snow' then 0.12 * p_hours
    when p_temp > 2 then -0.03 * p_hours * (1 + (p_temp - 2) / 5) * (case when p_state = 'chinook' then 2 else 1 end)
    else 0
  end))::numeric(3, 2)
$$;

-- First snow of the season: a snow observation from August to December, and none since August 1
-- before it (spring snow is never the season's first).
create or replace function weather.is_first_snow(p_at timestamptz)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  with d as (select common.calgary_day(p_at) as day)
  select extract(month from d.day) >= 8 and not exists (
    select 1 from weather.observations o, d
    where o.state = 'snow' and o.observed_at < p_at
      and common.calgary_day(o.observed_at) >= make_date(extract(year from d.day)::int - case when extract(month from d.day) < 8 then 1 else 0 end, 8, 1)
  )
  from d
$$;

-- Records one ECCC observation (service role only; the sync Edge Function). Returns what it stored.
create or replace function public.weather_record(observed_at timestamptz, condition text, temp_c numeric, wind_bearing numeric, wind_kmh numeric)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  st text;
  prev weather.observations;
  hours numeric;
  cover numeric;
  first boolean := false;
  scheduled boolean := false;
begin
  if observed_at is null or condition is null or char_length(trim(condition)) = 0 then
    raise exception 'observation needs a time and a condition' using errcode = '22023';
  end if;
  if observed_at > now() + interval '15 minutes' then
    raise exception 'observation is in the future' using errcode = '22023';
  end if;
  if exists (select 1 from weather.observations o where o.observed_at = weather_record.observed_at) then
    return jsonb_build_object('stored', false);
  end if;
  st := weather.map_condition(condition);
  if st in ('clear', 'cloudy') and weather.is_chinook(observed_at, temp_c, wind_bearing) then st := 'chinook'; end if;
  select * into prev from weather.observations o where o.observed_at < weather_record.observed_at order by o.observed_at desc limit 1;
  if prev.id is null or weather_record.observed_at - prev.observed_at > interval '3 days' then
    cover := weather.default_snow(common.calgary_day(observed_at));
    hours := 1;
  else
    cover := prev.snow_cover;
    hours := least(3, extract(epoch from weather_record.observed_at - prev.observed_at) / 3600);
  end if;
  cover := weather.snow_step(cover, st, temp_c, hours);
  if st = 'snow' then
    first := weather.is_first_snow(observed_at);
    -- The crier asks about the roads the next Calgary day (today's question may already be answered).
    if first then scheduled := questions.schedule_event(common.calgary_day(observed_at) + 1, 'FIRST_SNOW'); end if;
  end if;
  insert into weather.observations (observed_at, condition, temp_c, wind_bearing, wind_kmh, state, severe, snow_cover)
  values (weather_record.observed_at, left(trim(condition), 80), temp_c, wind_bearing, wind_kmh, st, weather.is_severe(condition), cover);
  return jsonb_build_object('stored', true, 'state', st, 'snow_cover', cover, 'first_snow', first, 'question_scheduled', scheduled);
end
$$;

-- The weather the map shows now: the latest observation, or the season default once it is more
-- than 3 hours old (§15.2 fallback). Snow cover is kept for 3 days without data.
create or replace function weather.current()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with latest as (select * from weather.observations order by observed_at desc limit 1),
       today as (select common.calgary_day(now()) as day)
  select case
    when l.id is null or now() - l.observed_at > interval '3 hours' then jsonb_build_object(
      'state', 'clear', 'stale', true, 'condition', null, 'temp_c', null, 'observed_at', l.observed_at,
      'severe', false, 'chinook', false,
      'snow_cover', case when l.id is not null and now() - l.observed_at <= interval '3 days' then l.snow_cover
                         else weather.default_snow(t.day) end)
    else jsonb_build_object(
      'state', l.state, 'stale', false, 'condition', l.condition, 'temp_c', l.temp_c, 'observed_at', l.observed_at,
      'severe', l.severe, 'chinook', l.state = 'chinook', 'snow_cover', l.snow_cover)
  end
  from today t left join latest l on true
$$;

create or replace function weather.held_wall(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from weather.wall where user_id = p_user)
$$;

-- Everyone (anon too): the weather now and today's Hold the Wall.
create or replace function public.weather_now()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with w as (select weather.current() as j), d as (select common.calgary_day(now()) as day)
  select w.j || jsonb_build_object('wall', jsonb_build_object(
    'open', (w.j ->> 'severe')::boolean,
    'defenders', (select count(*) from weather.wall where calgary_day = d.day),
    'mine', coalesce(exists (select 1 from weather.wall where user_id = auth.uid() and calgary_day = d.day), false)))
  from w, d
$$;

-- Hold the Wall (signed in, severe-weather days only, once a Calgary day). Badge only, no Materials.
create or replace function public.weather_hold_wall(action_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  today date := common.calgary_day(now());
begin
  if uid is null then raise exception 'sign in to hold the wall' using errcode = '22023'; end if;
  if action_id is null then raise exception 'action id required' using errcode = '22023'; end if;
  if not exists (select 1 from weather.wall w where w.user_id = uid and w.calgary_day = today) then
    if not coalesce((weather.current() ->> 'severe')::boolean, false) then
      raise exception 'the wall is calm today' using errcode = '22023';
    end if;
    insert into weather.wall (user_id, calgary_day, action_id) values (uid, today, action_id) on conflict do nothing;
  end if;
  return jsonb_build_object('held', true, 'defenders', (select count(*) from weather.wall w where w.calgary_day = today));
end
$$;

revoke all on function weather.map_condition(text) from public;
revoke all on function weather.is_severe(text) from public;
revoke all on function weather.is_chinook(timestamptz, numeric, numeric) from public;
revoke all on function weather.default_snow(date) from public;
revoke all on function weather.snow_step(numeric, text, numeric, numeric) from public;
revoke all on function weather.is_first_snow(timestamptz) from public;
revoke all on function weather.current() from public;
revoke all on function weather.held_wall(uuid) from public;
revoke all on function public.weather_record(timestamptz, text, numeric, numeric, numeric) from public, anon, authenticated;
grant execute on function public.weather_record(timestamptz, text, numeric, numeric, numeric) to service_role;
revoke all on function public.weather_now() from public;
grant execute on function public.weather_now() to anon, authenticated;
revoke all on function public.weather_hold_wall(uuid) from public;
grant execute on function public.weather_hold_wall(uuid) to authenticated;
