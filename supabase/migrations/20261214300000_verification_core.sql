-- Module: verification — location verification for the marketplace (requirement.md v2.6 §13.2).
-- A verified resident had their location checked inside their own community on 3 different Calgary
-- days within 7 days. The browser sends one position per check; it is tested against the City of
-- Calgary community boundary (PostGIS point-in-polygon) and DISCARDED: only the community code and
-- the Calgary day are stored, never coordinates or times. Hidden while the marketplace is off.

create schema if not exists verification;
revoke all on schema verification from public;

-- Rules (starting values).
create or replace function verification.rules(
  out days_needed integer, out window_days integer, out checks_per_day integer, out max_accuracy_m integer)
language sql
immutable
set search_path = ''
as $$ select 3, 7, 10, 500 $$;

-- One row per resident, community and Calgary day with a check inside that community.
create table verification.checks (
  user_id uuid not null references auth.users (id) on delete cascade,
  community_code text not null references communities.communities (code),
  calgary_day date not null,
  primary key (user_id, community_code, calgary_day)
);
alter table verification.checks enable row level security;

-- Attempts per resident and day (rate limit; counts only, no positions).
create table verification.attempts (
  user_id uuid not null references auth.users (id) on delete cascade,
  calgary_day date not null,
  n integer not null default 0,
  primary key (user_id, calgary_day)
);
alter table verification.attempts enable row level security;

-- Verified once for a community (kept: verification does not expire; a community change needs a
-- new verification in the new community).
create table verification.verified (
  user_id uuid not null references auth.users (id) on delete cascade,
  community_code text not null references communities.communities (code),
  calgary_day date not null,
  primary key (user_id, community_code)
);
alter table verification.verified enable row level security;

-- Did the checks in a community reach 3 different days inside some 7-day window?
create or replace function verification.qualifies(p_user uuid, p_community text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from verification.checks c, verification.rules() r
    where c.user_id = p_user and c.community_code = p_community
      and (select count(*) from verification.checks w
           where w.user_id = p_user and w.community_code = p_community
             and w.calgary_day between c.calgary_day - (r.window_days - 1) and c.calgary_day) >= r.days_needed
  )
$$;

create or replace function verification.is_verified(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from verification.verified v
                 where v.user_id = p_user and v.community_code = accounts.community_of(p_user))
$$;

-- The status card: days checked in the current window (day-level only), verified or not.
create or replace function verification.status_json(p_user uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with r as (select * from verification.rules()),
       me as (select accounts.community_of(p_user) as community),
       today as (select common.calgary_day(now()) as d)
  select jsonb_build_object(
    'open', eras.market_open(),
    'community_code', me.community,
    'verified', verification.is_verified(p_user),
    'days_needed', r.days_needed,
    'window_days', r.window_days,
    -- Days with a check inside the community within the last window (oldest first).
    'days', coalesce((select jsonb_agg(c.calgary_day order by c.calgary_day) from verification.checks c
                      where c.user_id = p_user and c.community_code = me.community
                        and c.calgary_day > today.d - r.window_days), '[]'::jsonb),
    'checked_today', exists (select 1 from verification.checks c
                             where c.user_id = p_user and c.community_code = me.community and c.calgary_day = today.d),
    'attempts_left', r.checks_per_day - coalesce((select a.n from verification.attempts a
                                                  where a.user_id = p_user and a.calgary_day = today.d), 0)
  )
  from r, me, today
$$;

create or replace function public.verification_status()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then raise exception 'sign in first' using errcode = '42501'; end if;
  return verification.status_json(uid);
end
$$;

-- One location check. The position is used for this test only and never stored or returned.
-- `accuracy` (metres, from the browser) must be good enough to tell communities apart.
create or replace function public.verification_check(lat double precision, lng double precision, accuracy double precision)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  r record;
  today date := common.calgary_day(now());
  mine text;
  inside boolean;
  was boolean;
  used integer;
begin
  if uid is null then raise exception 'sign in first' using errcode = '42501'; end if;
  if not eras.market_open() then
    raise exception 'verification opens with the marketplace' using errcode = '22023';
  end if;
  mine := accounts.community_of(uid);
  if mine is null then raise exception 'choose your community first' using errcode = '22023'; end if;
  if lat is null or lng is null or lat not between -90 and 90 or lng not between -180 and 180 then
    raise exception 'bad position' using errcode = '22023';
  end if;
  select * into r from verification.rules();
  if accuracy is null or accuracy <= 0 or accuracy > r.max_accuracy_m then
    raise exception 'location is not precise enough; try again outdoors' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('verification:' || uid::text, 0));
  insert into verification.attempts (user_id, calgary_day, n) values (uid, today, 1)
  on conflict (user_id, calgary_day) do update set n = verification.attempts.n + 1
  returning n into used;
  if used > r.checks_per_day then
    raise exception 'that is enough checks for today' using errcode = '54000';
  end if;

  select extensions.st_contains(c.boundary, extensions.st_setsrid(extensions.st_makepoint(lng, lat), 4326))
  into inside
  from communities.communities c where c.code = mine;
  inside := coalesce(inside, false);

  was := verification.is_verified(uid);
  if inside then
    insert into verification.checks (user_id, community_code, calgary_day) values (uid, mine, today)
    on conflict do nothing;
    if not was and verification.qualifies(uid, mine) then
      insert into verification.verified (user_id, community_code, calgary_day) values (uid, mine, today)
      on conflict do nothing;
    end if;
  end if;
  return verification.status_json(uid)
    || jsonb_build_object('inside', inside, 'newly_verified', not was and verification.is_verified(uid));
end
$$;

-- accounts: a verified resident is one verified in their current community (was always false).
create or replace function accounts.is_verified(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$ select verification.is_verified(p_user) $$;

revoke all on function verification.rules() from public;
revoke all on function verification.qualifies(uuid, text) from public;
revoke all on function verification.is_verified(uuid) from public;
revoke all on function verification.status_json(uuid) from public;
revoke all on function public.verification_status() from public;
revoke all on function public.verification_check(double precision, double precision, double precision) from public;
grant execute on function public.verification_status() to authenticated;
grant execute on function public.verification_check(double precision, double precision, double precision) to authenticated;
