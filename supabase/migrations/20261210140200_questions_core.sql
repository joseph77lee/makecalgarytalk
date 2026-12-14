-- Module: questions — today's Town Crier question, answers, lanterns and Resident picks
-- (requirement.md v2.1 §6.2 step 4, §8.1). Answers are posts in the talk stream.

-- Operator overrides (admin screen in M12). Without one, the day's question rotates through the
-- bank: questions for the current season plus all-year ones, in code order, by Calgary day.
create table questions.schedule (
  day date primary key,
  question_code text not null references questions.bank (code)
);
alter table questions.schedule enable row level security;

-- The question of a Calgary day (Calgary-wide; per-community questions start at the alley stage, M6).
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
       where code <> 'WELCOME' and season in (common.season(p_day), 'any')
     ) b
     where b.i = (p_day - date '2026-01-01') % b.n)
  )
$$;

-- Lanterns: consecutive Calgary days with an answer, ending today (or yesterday, so the streak is
-- not lost before today's answer).
create or replace function questions.streak_of(p_user uuid)
returns integer
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  today date := common.calgary_day(now());
  expect date;
  d date;
  n integer := 0;
begin
  for d in select * from talk.answer_days(p_user) loop
    if n = 0 then
      exit when d < today - 1;
      expect := d;
    end if;
    exit when d <> expect;
    n := n + 1;
    expect := d - 1;
  end loop;
  return n;
end
$$;

-- A place name must be a public place, not a home address (§8.1).
create or replace function questions.clean_place(p_place text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  cleaned text := nullif(regexp_replace(btrim(coalesce(p_place, '')), '\s+', ' ', 'g'), '');
begin
  if cleaned is null then
    return null;
  end if;
  if char_length(cleaned) < 2 or char_length(cleaned) > 60 then
    raise exception 'a place name is 2 to 60 characters' using errcode = '22023';
  end if;
  -- A house number followed by a street word looks like an address.
  if cleaned ~* '\m\d+[a-z]?\s+.*\m(st|street|ave|avenue|rd|road|dr|drive|way|blvd|boulevard|cres|crescent|close|cl|court|ct|place|pl|bay|lane|ln|gate|grove|gr|green|grn|heights|hts|manor|mews|park|pk|point|pt|rise|row|square|sq|terrace|ter|trail|tr|view|vw|walk|circle|cir|link|common|cm|landing|ldg|hill|hl|gardens|gdns|parade|wynd)\M'
     or cleaned ~ '\d{4,}' then
    raise exception 'name a public place, not an address' using errcode = '22023';
  end if;
  return cleaned;
end
$$;

-- RPC: today's question for the Town Crier card.
create or replace function public.questions_today()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  today date := common.calgary_day(now());
  code text := questions.code_for(today);
  welcome_pending boolean := uid is not null and not talk.has_answered(uid, 'WELCOME', null);
  shown text := case when welcome_pending then 'WELCOME' else code end;
begin
  return jsonb_build_object(
    'code', shown,
    'prompt', (select prompt from questions.bank where bank.code = shown),
    'welcome', welcome_pending,
    'answered', coalesce(uid is not null and talk.has_answered(uid, shown, case when welcome_pending then null else today end), false),
    'answer_count', talk.answer_count(shown, today),
    'lanterns', case when uid is null then 0 else questions.streak_of(uid) end
  );
end
$$;

comment on function public.questions_today() is
  'The question the Town Crier shows me: the welcome question until I answer it, then today''s question; answered, answer count today, my lanterns.';

-- RPC: answer the question the crier shows (the welcome question once, or today's question once a day).
create or replace function public.questions_answer(action_id uuid, question_code text, body text, place text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := talk.require_writer();
  today date := common.calgary_day(now());
  prompt text;
  r jsonb;
begin
  select b.prompt into prompt from questions.bank b where b.code = question_code;
  if prompt is null then
    raise exception 'unknown question' using errcode = '22023';
  end if;
  -- A replayed action returns the earlier answer (idempotent).
  if talk.action_seen(uid, action_id) then
    return talk.add_answer(uid, action_id, question_code, prompt, body, null)
      || jsonb_build_object('lanterns', questions.streak_of(uid));
  end if;
  if question_code = 'WELCOME' then
    if talk.has_answered(uid, 'WELCOME', null) then
      raise exception 'you answered the welcome question already' using errcode = '22023';
    end if;
  else
    if question_code <> questions.code_for(today) then
      raise exception 'that is not today''s question' using errcode = '22023';
    end if;
    if talk.has_answered(uid, question_code, today) then
      raise exception 'you answered today''s question already' using errcode = '22023';
    end if;
  end if;
  r := talk.add_answer(uid, action_id, question_code, prompt, body, questions.clean_place(place));
  return r || jsonb_build_object('lanterns', questions.streak_of(uid));
end
$$;

-- RPC: Resident picks for a question (all of Calgary, or one community).
create or replace function public.questions_picks(question_code text, community text default null)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'code', question_code,
    'prompt', (select prompt from questions.bank b where b.code = questions_picks.question_code),
    'answers', talk.answers_to(question_code, community, auth.uid(), 10)
  )
$$;

revoke all on all functions in schema questions from public;
revoke all on function public.questions_today() from public;
revoke all on function public.questions_answer(uuid, text, text, text) from public;
revoke all on function public.questions_picks(text, text) from public;
grant execute on function public.questions_today() to anon, authenticated;
grant execute on function public.questions_answer(uuid, text, text, text) to authenticated;
grant execute on function public.questions_picks(text, text) to anon, authenticated;
