-- Module: questions — event questions (requirement.md v2.3 §15.2 "tie to Talk"): questions the
-- Town Crier asks only when something happens (the first snow of the season), never in the daily
-- rotation. Other modules schedule them through questions.schedule_event().

insert into questions.bank (code, prompt, season, category) values
  ('FIRST_SNOW', 'First snow of the season! How are the roads in your neighbourhood right now?', 'any', 'event')
on conflict (code) do nothing;

-- The rotation skips the welcome question and event questions.
create or replace function questions.code_for(p_day date)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select question_code from questions.schedule where day = p_day),
    (select code from (
       select code, row_number() over (order by code) - 1 as i, count(*) over () as n
       from questions.bank
       where code <> 'WELCOME' and category <> 'event' and season in (common.season(p_day), 'any')
     ) b
     where b.i = (p_day - date '2026-01-01') % b.n)
  )
$$;

create or replace function questions.code_for_community(p_day date, p_community text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select question_code from questions.schedule where day = p_day),
    (select code from (
       select code, row_number() over (order by code) - 1 as i, count(*) over () as n
       from questions.bank
       where code <> 'WELCOME' and category <> 'event' and season in (common.season(p_day), 'any')
     ) b
     where b.i = ((p_day - date '2026-01-01') + (hashtext('community:' || p_community)::bigint + 2147483648)) % b.n)
  )
$$;

-- Schedules an event question for a Calgary day (Calgary-wide and in every hall). An operator's
-- schedule for that day wins (nothing is replaced). Returns true when it was scheduled.
create or replace function questions.schedule_event(p_day date, p_code text)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from questions.bank where code = p_code and category = 'event') then
    raise exception 'not an event question: %', p_code;
  end if;
  insert into questions.schedule (day, question_code) values (p_day, p_code) on conflict (day) do nothing;
  return found;
end
$$;

revoke all on function questions.schedule_event(date, text) from public;
