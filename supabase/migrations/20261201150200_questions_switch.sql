-- Module: questions — today's question is an operator setting, off at launch
-- (requirement.md v1.55 §14.1). When off, nothing of it shows: no card, no newspaper result,
-- and answers are refused.

create table questions.settings (
  key text primary key,
  value integer not null,
  note text not null default ''
);
alter table questions.settings enable row level security;
revoke all on questions.settings from public, anon, authenticated;
insert into questions.settings (key, value, note) values
  ('enabled', 0, 'Today''s question (v1.55 §14.1): 1 = on, 0 = off (off at launch). Change it with SQL.');

create function questions.enabled()
returns boolean
language sql stable set search_path = ''
as $$
  select coalesce((select s.value from questions.settings s where s.key = 'enabled'), 0) = 1
$$;
revoke all on function questions.enabled() from public, anon, authenticated;

create or replace function questions.today_at(p_community_id uuid, p_now timestamptz, p_uid uuid)
returns jsonb
language plpgsql set search_path = ''
as $$
declare
  v_day date := common.calgary_day(p_now);
  v_q questions.questions;
  v_home uuid;
  v_answer smallint;
  v_reason text;
begin
  if not questions.enabled() then
    return null;
  end if;
  v_q := questions.question_on(v_day);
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
  v_q questions.questions;
  v_home uuid;
  v_existing smallint;
begin
  if p_uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  if not questions.enabled() then
    return jsonb_build_object('ok', false, 'problem', 'off');
  end if;
  v_q := questions.question_on(v_day);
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

create or replace function questions.yesterday_at(p_community_id uuid, p_now timestamptz)
returns jsonb
language plpgsql stable set search_path = ''
as $$
declare
  v_day date := common.calgary_day(p_now) - 1;
  v_q questions.questions;
  v_counts jsonb;
begin
  if not questions.enabled() then
    return null;
  end if;
  v_q := questions.stored_on(v_day);
  if v_q.id is null then
    return null;
  end if;
  v_counts := questions.counts(p_community_id, v_day, jsonb_array_length(v_q.choices));
  if (v_counts ->> 'total')::integer = 0 then
    return null;
  end if;
  return jsonb_build_object('question', questions.question_json(v_q), 'counts', v_counts);
end;
$$;
