-- Module: common — server time values for the client (requirement.md v2.0 §15.1).
--
-- The client never computes Calgary dates, seasons or time zones. It receives these values and
-- only compares the current instant with the instants given here (day/sunset/night, countdowns).

-- Season of a Calgary day: meteorological seasons (Dec–Feb winter, Mar–May spring,
-- Jun–Aug summer, Sep–Nov autumn).
create or replace function common.season(day date)
returns text
language sql
immutable
parallel safe
set search_path = ''
as $$
  select case
    when extract(month from day) in (12, 1, 2) then 'winter'
    when extract(month from day) in (3, 4, 5) then 'spring'
    when extract(month from day) in (6, 7, 8) then 'summer'
    else 'autumn'
  end
$$;

comment on function common.season(date) is
  'Season of a Calgary day: winter Dec–Feb, spring Mar–May, summer Jun–Aug, autumn Sep–Nov.';

-- Sunrise and sunset instants for Calgary on a given Calgary day.
-- Sunrise equation (solar mean anomaly, equation of the centre, ecliptic longitude, solar
-- transit, declination, hour angle with -0.833° for refraction and the solar disc). Accurate to
-- about a minute at Calgary's latitude, which is all the map's day/sunset/night needs.
-- Calgary city centre: 51.0447° N, 114.0719° W (a fixed public point, not a user location).
create or replace function common.sun_times(day date)
returns table (sunrise timestamptz, sunset timestamptz)
language sql
immutable
parallel safe
set search_path = ''
as $$
  with
    k as (select 51.0447::float8 as lat, -114.0719::float8 as lon),
    -- days since 2000-01-01 12:00 TT, at the Calgary day's mean solar noon
    j as (select (day - date '2000-01-01')::float8 - k.lon / 360.0 as jstar, k.lat from k),
    m as (select jstar, lat, mod((357.5291 + 0.98560028 * jstar)::numeric, 360)::float8 as ma from j),
    c as (
      select jstar, lat, ma,
        1.9148 * sind(ma) + 0.0200 * sind(2 * ma) + 0.0003 * sind(3 * ma) as eqc
      from m
    ),
    l as (select jstar, lat, ma, mod((ma + eqc + 180 + 102.9372)::numeric, 360)::float8 as lam from c),
    t as (
      select lat, lam,
        2451545.0 + jstar + 0.0053 * sind(ma) - 0.0069 * sind(2 * lam) as jtransit,
        asind(sind(lam) * sind(23.4397)) as decl
      from l
    ),
    w as (
      select jtransit,
        acosd((sind(-0.833) - sind(lat) * sind(decl)) / (cosd(lat) * cosd(decl))) as omega
      from t
    )
  select
    to_timestamp((jtransit - omega / 360.0 - 2440587.5) * 86400.0),
    to_timestamp((jtransit + omega / 360.0 - 2440587.5) * 86400.0)
  from w
$$;

comment on function common.sun_times(date) is
  'Calgary sunrise and sunset instants for a Calgary day (sunrise equation, about 1 minute accuracy).';

revoke all on function common.season(date) from public;
revoke all on function common.sun_times(date) from public;
grant execute on function common.season(date) to anon, authenticated, service_role;
grant execute on function common.sun_times(date) to anon, authenticated, service_role;

-- RPC: everything the client needs about "now" in Calgary, in one call.
create or replace function public.common_server_time()
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  with d as (select now() as ts, common.calgary_day(now()) as day)
  select jsonb_build_object(
    'now', d.ts,
    'calgary_day', d.day,
    'next_day_start', common.calgary_day_start(d.day + 1),
    'season', common.season(d.day),
    'sunrise', s.sunrise,
    'sunset', s.sunset
  )
  from d, lateral common.sun_times(d.day) s
$$;

comment on function public.common_server_time() is
  'Server time values for the client: now, Calgary day, next Calgary midnight, season, sunrise, sunset.';

revoke all on function public.common_server_time() from public;
grant execute on function public.common_server_time() to anon, authenticated, service_role;
