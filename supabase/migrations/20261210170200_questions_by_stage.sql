-- The daily question by stage (requirement.md v2.1 §7.6): one Calgary-wide question until a
-- community reaches the alley stage, then its own question each day (the same bank and season,
-- rotated from a per-community offset so neighbouring halls ask different things).

-- 'community' when the community is at the alley stage or beyond (or in a union village).
create or replace function questions.scope_of(p_community text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case when p_community is not null and communities.stage_of(p_community) <> 'flag' then 'community' else 'calgary' end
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
       where code <> 'WELCOME' and season in (common.season(p_day), 'any')
     ) b
     where b.i = ((p_day - date '2026-01-01') + (hashtext('community:' || p_community)::bigint + 2147483648)) % b.n)
  )
$$;

-- Today's question for a viewer: their community's once it has its own, else Calgary's.
create or replace function questions.code_for_user(p_user uuid, p_day date)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when questions.scope_of(accounts.community_of(p_user)) = 'community'
      then questions.code_for_community(p_day, accounts.community_of(p_user))
    else questions.code_for(p_day)
  end
$$;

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
  my_code text := case when uid is null then null else accounts.community_of(uid) end;
  scope text := questions.scope_of(my_code);
  code text := questions.code_for_user(uid, today);
  welcome_pending boolean := uid is not null and not talk.has_answered(uid, 'WELCOME', null);
  shown text := case when welcome_pending then 'WELCOME' else code end;
begin
  return jsonb_build_object(
    'code', shown,
    'prompt', (select prompt from questions.bank where bank.code = shown),
    'welcome', welcome_pending,
    'answered', coalesce(uid is not null and talk.has_answered(uid, shown, case when welcome_pending then null else today end), false),
    'answer_count', talk.answer_count(shown, today),
    'lanterns', case when uid is null then 0 else questions.streak_of(uid) end,
    -- 'community' once my community reaches the alley stage (requirement.md v2.1 §7.6).
    'scope', scope,
    'community_name', case when scope = 'community' then communities.name_of(my_code) end
  );
end
$$;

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
    if question_code <> questions.code_for_user(uid, today) then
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


revoke all on all functions in schema questions from public;
revoke all on function public.questions_today() from public;
revoke all on function public.questions_answer(uuid, text, text, text) from public;
grant execute on function public.questions_today() to anon, authenticated;
grant execute on function public.questions_answer(uuid, text, text, text) to authenticated;
