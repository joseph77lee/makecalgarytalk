-- Module: weather — ECCC condition mapping, severe days, the chinook rule at its boundaries,
-- snow cover, idempotent records (service role only), the 3-hour fallback, the first-snow crier
-- question, Hold the Wall (signed in, severe days, once a day, badge only) and today's visitors.
begin;
select plan(61);

delete from weather.wall; delete from weather.observations; delete from questions.schedule;
delete from social.items; delete from social.badges; delete from accounts.seen; delete from materials.entries; delete from accounts.profiles;
insert into auth.users (id, aud, role, email, created_at, updated_at) values
  ('a0000000-0000-4000-8000-00000000aa01', 'authenticated', 'authenticated', 'ann@w.local', now() - interval '10 days', now()),
  ('b0000000-0000-4000-8000-00000000bb01', 'authenticated', 'authenticated', 'ben@w.local', now() - interval '10 days', now());
insert into accounts.profiles (user_id, display_name, community_code) values
  ('a0000000-0000-4000-8000-00000000aa01', 'Ann', 'MAH'),
  ('b0000000-0000-4000-8000-00000000bb01', 'Ben', 'AUB');

-- ECCC conditions -> sky states (§15.2 table)
select is(weather.map_condition('Sunny'), 'clear', 'sunny is clear');
select is(weather.map_condition('Mainly Clear'), 'clear', 'mainly clear is clear');
select is(weather.map_condition('Partly Cloudy'), 'clear', 'partly cloudy is clear (mostly sun)');
select is(weather.map_condition('Mostly Cloudy'), 'cloudy', 'mostly cloudy is cloudy');
select is(weather.map_condition('Overcast'), 'cloudy', 'overcast is cloudy');
select is(weather.map_condition('Light Rain'), 'rain', 'light rain is rain');
select is(weather.map_condition('Rain Showers'), 'rain', 'showers are rain');
select is(weather.map_condition('Drizzle'), 'rain', 'drizzle is rain');
select is(weather.map_condition('Light Snow'), 'snow', 'light snow is snow');
select is(weather.map_condition('Flurries'), 'snow', 'flurries are snow');
select is(weather.map_condition('Blowing Snow'), 'snow', 'blowing snow is snow');
select is(weather.map_condition('Fog'), 'fog', 'fog');
select is(weather.map_condition('Haze'), 'fog', 'haze is fog');
select is(weather.map_condition('Smoke'), 'fog', 'smoke is fog');
select is(weather.map_condition('Thunderstorm'), 'storm', 'thunderstorm is storm');
select is(weather.map_condition('Not observed'), 'cloudy', 'unknown text counts as cloudy');
select ok(weather.is_severe('Blowing Snow') and weather.is_severe('Thunderstorm with Hail') and weather.is_severe('Blizzard'), 'blizzards, blowing snow, hail and storms are severe');
select ok(not weather.is_severe('Light Snow') and not weather.is_severe('Rain'), 'ordinary snow and rain are not severe');

-- Only the service role records
set local role anon;
select throws_ok($$ select public.weather_record(now(), 'Sunny', 1, 270, 10) $$, '42501', null, 'anon cannot record weather');
set local role authenticated;
select throws_ok($$ select public.weather_record(now(), 'Sunny', 1, 270, 10) $$, '42501', null, 'residents cannot record weather');
set local role service_role;
select throws_ok($$ select public.weather_record(now() + interval '1 hour', 'Sunny', 1, 270, 10) $$, '22023', 'observation is in the future', 'no observations from the future');
select throws_ok($$ select public.weather_record(now(), '  ', 1, 270, 10) $$, '22023', 'observation needs a time and a condition', 'a condition is required');
select ok((public.weather_record('2026-01-09 07:00Z', 'Clear', -20, 270, 20) ->> 'stored')::boolean, 'the service role (the sync Edge Function) records');
reset role;
delete from weather.observations;

-- Chinook rule: Dec–Feb, +10 °C within 12 hours, westerly wind (boundaries)
select ok((public.weather_record('2026-01-10 07:00Z', 'Clear', -15, 270, 20) ->> 'stored')::boolean, 'an observation is stored');
select is((public.weather_record('2026-01-10 07:00Z', 'Clear', -15, 270, 20) ->> 'stored')::boolean, false, 'the same observation is stored once');
select is((select count(*)::int from weather.observations), 1, 'one row for a repeated observation');
select is(public.weather_record('2026-01-10 15:00Z', 'Mainly Clear', -5, 260, 40) ->> 'state', 'chinook', 'exactly +10 °C in 8 hours with a westerly wind is a chinook');
delete from weather.observations;
select public.weather_record('2026-01-12 07:00Z', 'Clear', -15, 270, 20);
select is(public.weather_record('2026-01-12 15:00Z', 'Mainly Clear', -5.1, 270, 40) ->> 'state', 'clear', '+9.9 °C is not a chinook');
select is(public.weather_record('2026-01-12 16:00Z', 'Mainly Clear', -4, 90, 40) ->> 'state', 'clear', 'an east wind is not a chinook');
delete from weather.observations;
select public.weather_record('2026-01-14 02:00Z', 'Clear', -15, 270, 20);
select is(public.weather_record('2026-01-14 15:00Z', 'Clear', -3, 270, 40) ->> 'state', 'clear', 'a rise over 13 hours is not a chinook');
delete from weather.observations;
select public.weather_record('2026-03-10 07:00Z', 'Clear', -10, 270, 20);
select is(public.weather_record('2026-03-10 15:00Z', 'Clear', 5, 270, 40) ->> 'state', 'clear', 'no chinook in March (draft rule: Dec–Feb)');

-- Snow cover: snow adds, warm hours melt, within 0..1
select is(weather.snow_step(0.5, 'snow', -5, 1), 0.62::numeric, 'an hour of snow adds 0.12');
select is(weather.snow_step(0.95, 'snow', -5, 3), 1::numeric, 'snow cover stops at 1');
select ok(weather.snow_step(0.5, 'clear', 7, 1) < 0.5 and weather.snow_step(0.5, 'chinook', 7, 1) < weather.snow_step(0.5, 'clear', 7, 1), 'warm hours melt, a chinook faster');
select is(weather.snow_step(0.5, 'clear', -2, 3), 0.5::numeric, 'cold dry hours keep the snow');
select is(weather.snow_step(0.01, 'clear', 15, 3), 0::numeric, 'snow cover stops at 0');

-- First snow of the season schedules the crier's road question for the next Calgary day
delete from weather.observations;
select is((public.weather_record('2025-04-20 18:00Z', 'Light Snow', -1, 0, 10) ->> 'first_snow')::boolean, false, 'spring snow is never the first snow of the season');
select is((public.weather_record('2025-10-05 18:00Z', 'Light Snow', -1, 0, 10) ->> 'first_snow')::boolean, true, 'the first snow since August 1 is the first snow');
select is((select question_code from questions.schedule where day = '2025-10-06'), 'FIRST_SNOW', 'the crier asks about the roads the next day');
select is((public.weather_record('2025-10-07 18:00Z', 'Flurries', -1, 0, 10) ->> 'first_snow')::boolean, false, 'later snow is not the first snow');
select is((select count(*)::int from questions.schedule), 1, 'only one road question a season');
insert into questions.schedule (day, question_code) values ('2026-10-11', 'Q028');
select public.weather_record('2026-10-10 18:00Z', 'Snow', -1, 0, 10);
select is((select question_code from questions.schedule where day = '2026-10-11'), 'Q028', 'an operator''s question for that day is kept');
select ok(not exists (select 1 from generate_series(timestamp '2026-01-01', timestamp '2027-12-31', interval '1 day') d where questions.code_for(d::date) = 'FIRST_SNOW' and not exists (select 1 from questions.schedule s where s.day = d::date)),
  'the road question never comes up in the daily rotation');

-- The map's weather now: the 3-hour fallback
select is(weather.current() ->> 'stale', 'true', 'old observations are stale');
select is(weather.current() ->> 'state', 'clear', 'stale weather falls back to the season default');
select is((weather.current() ->> 'snow_cover')::numeric, weather.default_snow(common.calgary_day(now())), 'without recent data the snow cover is the season default');
select public.weather_record(now() - interval '4 hours', 'Light Snow', -6, 300, 15);
select public.weather_record(now() - interval '10 minutes', 'Light Snow', -6, 300, 15);
select is(weather.current() ->> 'state', 'snow', 'a recent observation shows');
select is((weather.current() ->> 'temp_c')::numeric, -6::numeric, 'with its temperature');

-- Hold the Wall: severe days only, signed in, once a day; a badge, no Materials
set local role anon;
select is((public.weather_now() -> 'wall' ->> 'open'), 'false', 'the wall is closed on an ordinary snowy day');
select throws_ok($$ select public.weather_hold_wall(gen_random_uuid()) $$, '42501', null, 'visitors cannot hold the wall');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "a0000000-0000-4000-8000-00000000aa01", "role": "authenticated"}', true);
select throws_ok($$ select public.weather_hold_wall(gen_random_uuid()) $$, '22023', 'the wall is calm today', 'no wall on a calm day');
reset role;
select public.weather_record(now() - interval '5 minutes', 'Blowing Snow', -18, 320, 55);
set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "a0000000-0000-4000-8000-00000000aa01", "role": "authenticated"}', true);
select is((public.weather_hold_wall('90000000-0000-4000-8000-000000000001') ->> 'defenders')::int, 1, 'Ann holds the wall');
select is((public.weather_hold_wall('90000000-0000-4000-8000-000000000002') ->> 'defenders')::int, 1, 'holding again the same day counts once');
select set_config('request.jwt.claims', '{"sub": "b0000000-0000-4000-8000-00000000bb01", "role": "authenticated"}', true);
select is((public.weather_hold_wall('90000000-0000-4000-8000-000000000003') -> 'defenders')::int, 2, 'Ben joins: two defenders');
select is(public.weather_now() -> 'wall' ->> 'mine', 'true', 'Ben sees that he held the wall');
select ok(exists (select 1 from jsonb_array_elements(public.social_mine() -> 'badges') b where b ->> 'badge' = 'held_wall'), 'holding the wall earns the badge');
reset role;
select is((select count(*)::int from social.items where owner_id = 'b0000000-0000-4000-8000-00000000bb01' and item = 'wall_shield'), 1, 'and its wall shield');
select is((select count(*)::int from materials.entries), 0, 'Hold the Wall gives no Materials');

-- Residents who visited today (day level only)
select set_config('request.jwt.claims', '', true);
set local role anon;
select is((public.accounts_seen_today() ->> 'visitors_today')::int, 0, 'visitors are not counted');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "a0000000-0000-4000-8000-00000000aa01", "role": "authenticated"}', true);
select is((public.accounts_seen_today() ->> 'visitors_today')::int, 1, 'Ann visits');
select is((public.accounts_seen_today() ->> 'visitors_today')::int, 1, 'a second visit the same day counts once');

select * from finish();
rollback;
