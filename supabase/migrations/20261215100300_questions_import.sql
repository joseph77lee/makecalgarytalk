-- Module: questions — the operator schedules daily questions (requirement.md v2.6 §20.1, §20.4):
-- reviewed drafts are imported in bulk into the bank and placed on Calgary days.

-- Internal (operator): add reviewed questions; each may name a Calgary day to run on.
-- rows: [{ "prompt": text, "season": winter|spring|summer|autumn|any, "category": text, "day": "YYYY-MM-DD"? }]
create or replace function questions.import(p_rows jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  r jsonb;
  v_code text;
  added integer := 0;
  scheduled integer := 0;
  today date := common.calgary_day(now());
  d date;
  v_prompt text;
begin
  if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) not between 1 and 100 then
    raise exception 'import 1 to 100 questions at a time' using errcode = '22023';
  end if;
  for r in select * from jsonb_array_elements(p_rows) loop
    v_prompt := btrim(coalesce(r ->> 'prompt', ''));
    if char_length(v_prompt) not between 5 and 200 then
      raise exception 'each question is 5 to 200 characters: %', left(v_prompt, 40) using errcode = '22023';
    end if;
    if coalesce(r ->> 'season', 'any') not in ('winter', 'spring', 'summer', 'autumn', 'any') then
      raise exception 'unknown season %', r ->> 'season' using errcode = '22023';
    end if;
    d := nullif(r ->> 'day', '')::date;
    if d is not null and d < today then
      raise exception 'cannot schedule in the past: %', d using errcode = '22023';
    end if;
    -- The same wording is the same question (no duplicates on re-import).
    select b.code into v_code from questions.bank b where lower(b.prompt) = lower(v_prompt);
    if v_code is null then
      v_code := 'OP' || to_char(clock_timestamp(), 'YYMMDDHH24MISS') || lpad(added::text, 3, '0');
      insert into questions.bank (code, prompt, season, category)
      values (v_code, v_prompt, coalesce(r ->> 'season', 'any'), coalesce(nullif(btrim(r ->> 'category'), ''), 'operator'));
      added := added + 1;
    end if;
    if d is not null then
      insert into questions.schedule (day, question_code) values (d, v_code)
      on conflict (day) do update set question_code = excluded.question_code;
      scheduled := scheduled + 1;
    end if;
    v_code := null;
  end loop;
  return jsonb_build_object('added', added, 'scheduled', scheduled);
end
$$;

-- Internal (operator): put a bank question on a Calgary day (null code: back to the rotation).
create or replace function questions.schedule_day(p_day date, p_code text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if p_day is null or p_day < common.calgary_day(now()) then raise exception 'choose today or a later day' using errcode = '22023'; end if;
  if p_code is null then
    delete from questions.schedule where day = p_day;
    return;
  end if;
  if not exists (select 1 from questions.bank where code = p_code) then raise exception 'unknown question' using errcode = '22023'; end if;
  insert into questions.schedule (day, question_code) values (p_day, p_code)
  on conflict (day) do update set question_code = excluded.question_code;
end
$$;

-- Internal (operator): the next days' questions (scheduled or from the rotation).
create or replace function questions.upcoming(p_days integer)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'day', d.day, 'code', b.code, 'prompt', b.prompt,
           'scheduled', exists (select 1 from questions.schedule s where s.day = d.day)) order by d.day), '[]'::jsonb)
  from (select (common.calgary_day(now()) + i) as day from generate_series(0, greatest(1, least(coalesce(p_days, 14), 60)) - 1) i) d
  join questions.bank b on b.code = questions.code_for(d.day)
$$;

-- Internal (operator): the bank, newest operator questions first, for choosing one.
create or replace function questions.bank_list()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('code', b.code, 'prompt', b.prompt, 'season', b.season, 'category', b.category)
                            order by (b.code like 'OP%') desc, b.code desc), '[]'::jsonb)
  from questions.bank b where b.code <> 'WELCOME'
$$;

revoke all on function questions.import(jsonb) from public;
revoke all on function questions.schedule_day(date, text) from public;
revoke all on function questions.upcoming(integer) from public;
revoke all on function questions.bank_list() from public;
