-- Module: common — server time values (requirement.md v2.0 §15.1).
--
-- Expected sunrise/sunset: sunrise-sunset.org Calgary tables for June and December 2026
-- (read 2026-12-09), converted to UTC with the offset each page states (UTC-6 for both months:
-- MDT in June, Alberta's year-round UTC-6 from 2026-11-01 in December). Tolerance 2 minutes.
begin;
select plan(17);

-- Seasons at every boundary
select is(common.season('2026-02-28'), 'winter', 'Feb 28 is winter');
select is(common.season('2026-03-01'), 'spring', 'Mar 1 is spring');
select is(common.season('2026-05-31'), 'spring', 'May 31 is spring');
select is(common.season('2026-06-01'), 'summer', 'Jun 1 is summer');
select is(common.season('2026-08-31'), 'summer', 'Aug 31 is summer');
select is(common.season('2026-09-01'), 'autumn', 'Sep 1 is autumn');
select is(common.season('2026-11-30'), 'autumn', 'Nov 30 is autumn');
select is(common.season('2026-12-01'), 'winter', 'Dec 1 is winter');
select is(common.season('2028-02-29'), 'winter', 'leap day is winter');

-- Sunrise and sunset against the published table
with cases(day, rise, sett, note) as (values
  ('2026-06-21'::date, '2026-06-21T11:21:28Z'::timestamptz, '2026-06-22T03:54:52Z'::timestamptz, 'summer solstice'),
  ('2026-12-01'::date, '2026-12-01T15:17:53Z'::timestamptz, '2026-12-01T23:32:38Z'::timestamptz, 'Dec 1'),
  ('2026-12-21'::date, '2026-12-21T15:37:23Z'::timestamptz, '2026-12-21T23:31:39Z'::timestamptz, 'winter solstice'),
  ('2026-12-31'::date, '2026-12-31T15:39:45Z'::timestamptz, '2026-12-31T23:39:15Z'::timestamptz, 'Dec 31')
)
select ok(
  abs(extract(epoch from (s.sunrise - c.rise))) < 120 and abs(extract(epoch from (s.sunset - c.sett))) < 120,
  'sunrise and sunset within 2 minutes: ' || c.note
)
from cases c, lateral common.sun_times(c.day) s
order by c.day;

-- Summer sunset falls on the next UTC date but is still after that day's sunrise
select ok(
  (select sunset > sunrise and sunset - sunrise between interval '16 hours' and interval '17 hours'
   from common.sun_times('2026-06-21')),
  'summer day length is between 16 and 17 hours'
);

-- RPC
select has_function('public', 'common_server_time', 'public.common_server_time() exists');
set local role anon;
select ok(
  (select (t ->> 'calgary_day')::date = common.calgary_day(now())
      and (t ->> 'next_day_start')::timestamptz = common.calgary_day_start(common.calgary_day(now()) + 1)
      and t ->> 'season' = common.season(common.calgary_day(now()))
      and (t ->> 'sunrise')::timestamptz < (t ->> 'sunset')::timestamptz
      and common.calgary_day((t ->> 'sunrise')::timestamptz) = common.calgary_day(now())
   from public.common_server_time() t),
  'anon gets a consistent Calgary day, next midnight, season, sunrise and sunset'
);
select ok(
  (select (t ->> 'now')::timestamptz = now() from public.common_server_time() t),
  'common_server_time() reports the transaction time as now'
);
reset role;

select * from finish();
rollback;
