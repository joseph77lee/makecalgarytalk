-- Module: questions — Verified Residents answer (requirement.md v1.54 §14.1, §14 step 1).
--
--   * Only Verified Residents answer, in the community they are verified in
--     (residency.community_on; during a move that is still the old community, §6.4).
--   * Visitors (including players who picked the community but are not verified yet) see the
--     question and today's counts with reason `not_resident`.

create or replace function questions.today_at(p_community_id uuid, p_now timestamptz, p_uid uuid)
returns jsonb
language plpgsql set search_path = ''
as $$
declare
  v_day date := common.calgary_day(p_now);
  v_q questions.questions := questions.question_on(v_day);
  v_home uuid;
  v_answer smallint;
  v_reason text;
begin
  if v_q.id is null then
    return null;
  end if;
  if p_uid is not null then
    v_home := residency.community_on(p_uid, v_day);
    select a.choice into v_answer from questions.answers a where a.user_id = p_uid and a.calgary_day = v_day;
  end if;
  v_reason := case
    when p_uid is null then 'not_signed_in'
    when v_answer is not null then 'answered'
    when v_home is null then 'not_resident'
    when v_home <> p_community_id then 'other_community'
  end;
  return jsonb_build_object(
    'calgary_day', v_day,
    'question', questions.question_json(v_q),
    'can_answer', v_reason is null,
    'reason', v_reason,
    'answered', v_answer,
    'counts', case when v_reason is null then null
                   else questions.counts(p_community_id, v_day, jsonb_array_length(v_q.choices)) end
  );
end;
$$;

create or replace function questions.answer_at(p_uid uuid, p_choice integer, p_now timestamptz)
returns jsonb
language plpgsql set search_path = ''
as $$
declare
  v_day date := common.calgary_day(p_now);
  v_q questions.questions := questions.question_on(v_day);
  v_home uuid;
  v_existing smallint;
begin
  if p_uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  select a.choice into v_existing from questions.answers a where a.user_id = p_uid and a.calgary_day = v_day;
  if v_existing is not null then
    return case when v_existing = p_choice then jsonb_build_object('ok', true, 'choice', v_existing)
                else jsonb_build_object('ok', false, 'problem', 'answered', 'choice', v_existing) end;
  end if;
  v_home := residency.community_on(p_uid, v_day);
  if v_home is null then
    return jsonb_build_object('ok', false, 'problem', 'not_resident');
  end if;
  if v_q.id is null or p_choice is null or p_choice < 1 or p_choice > jsonb_array_length(v_q.choices) then
    return jsonb_build_object('ok', false, 'problem', 'choice');
  end if;
  insert into questions.answers (user_id, calgary_day, community_id, choice, created_at)
  values (p_uid, v_day, v_home, p_choice, p_now)
  on conflict (user_id, calgary_day) do nothing;
  select a.choice into v_existing from questions.answers a where a.user_id = p_uid and a.calgary_day = v_day;
  return case when v_existing = p_choice then jsonb_build_object('ok', true, 'choice', v_existing)
              else jsonb_build_object('ok', false, 'problem', 'answered', 'choice', v_existing) end;
end;
$$;

revoke all on all functions in schema questions from public, anon, authenticated;

comment on function public.questions_answer(integer) is
  'Answer today''s question (1-based choice) in the community I am a Verified Resident of; once per Calgary day, final; the same answer again is ok. {ok, choice} or {ok: false, problem: not_resident|choice|answered, choice?}.';
