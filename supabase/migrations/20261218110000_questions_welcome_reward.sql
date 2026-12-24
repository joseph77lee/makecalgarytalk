-- Modules: materials & talk — separate the one-time Welcome question reward (`welcome_answer`, +5)
-- from the daily question (`daily_answer`, +5, 1/day) so newcomers earn Materials on both Welcome
-- and Today's question on day one (requirement.md v2.9 §11).

alter table materials.entries drop constraint if exists entries_reason_check;
alter table materials.entries add constraint entries_reason_check check (reason in (
  'post', 'event_post', 'helpful_received', 'helpful_given', 'comment',
  'welcome_answer', 'daily_answer', 'market_post', 'trade', 'guestbook', 'invite'
));

create or replace function materials.rule(p_reason text, out amount integer, out daily_cap integer)
language sql
immutable
set search_path = ''
as $$
  select r.amount, r.cap
  from (values
    ('post', 3, 3),
    ('event_post', 5, 1),
    ('helpful_received', 1, 30),
    ('helpful_given', 1, 5),
    ('comment', 1, 10),
    ('welcome_answer', 5, 1),
    ('daily_answer', 5, 1),
    ('market_post', 3, 2),
    ('trade', 10, 3),
    ('guestbook', 1, 5),
    ('invite', 20, 10)
  ) as r(reason, amount, cap)
  where r.reason = p_reason
$$;

create or replace function talk.add_answer(p_user uuid, p_action_id uuid, p_question_code text,
                                           p_prompt text, p_body text, p_place text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  lim record;
  today date := common.calgary_day(now());
  cleaned text := btrim(coalesce(p_body, ''));
  existing talk.posts;
  p talk.posts;
  earned integer := 0;
  reward_reason text := case when p_question_code = 'WELCOME' then 'welcome_answer' else 'daily_answer' end;
begin
  select * into lim from talk.limits();
  select * into existing from talk.posts where author_id = p_user and action_id = p_action_id;
  if found then
    return jsonb_build_object('post', talk.post_json(existing, p_user), 'earned', 0);
  end if;
  if char_length(cleaned) < 1 or char_length(cleaned) > 2000 then
    raise exception 'an answer is 1 to 2000 characters' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('talk:' || p_user::text, 0));
  if (select count(*) from talk.posts where author_id = p_user and calgary_day = today) >= lim.posts_per_day then
    raise exception 'that is enough posts for today' using errcode = '54000';
  end if;
  insert into talk.posts (author_id, action_id, category, community_code, body, ip_hash, calgary_day,
                          question_code, prompt, place_name)
  values (p_user, p_action_id, 'general', accounts.community_of(p_user), cleaned, common.request_ip_hash(), today,
          p_question_code, p_prompt, p_place)
  returning * into p;
  if char_length(cleaned) >= lim.min_earning_chars then
    earned := materials.grant(p_user, reward_reason, p.id);
  end if;
  return jsonb_build_object('post', talk.post_json(p, p_user), 'earned', earned);
end
$$;
