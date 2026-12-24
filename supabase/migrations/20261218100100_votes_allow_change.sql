-- Modules: construction & polls — allow residents to change their vote while a vote/poll is still
-- open (requirement.md v2.8 §12.2). Still strictly one vote per account per vote/poll.

create or replace function public.construction_vote(vote_id uuid, option text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := talk.require_writer();
  v construction.votes;
begin
  select * into v from construction.votes x where x.id = vote_id;
  if v.id is null then
    raise exception 'no such vote' using errcode = '22023';
  end if;
  if v.closed_at is not null or v.closes_at <= now() then
    raise exception 'this vote has closed' using errcode = '22023';
  end if;
  if communities.polity_of(accounts.community_of(uid)) <> v.polity then
    raise exception 'only residents who build here can vote' using errcode = '42501';
  end if;
  if not exists (select 1 from jsonb_array_elements(v.options) o where o ->> 'key' = option) then
    raise exception 'not an option of this vote' using errcode = '22023';
  end if;
  insert into construction.ballots (vote_id, user_id, option) values (v.id, uid, option)
  on conflict on constraint ballots_pkey do update set option = excluded.option, created_at = now();
  return construction.vote_json(v, uid);
end
$$;

create or replace function public.polls_vote(poll_id uuid, option integer)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := talk.require_writer();
  p polls.polls;
begin
  select * into p from polls.polls x where x.id = poll_id and x.removed_at is null;
  if p.id is null then
    raise exception 'no such poll' using errcode = '22023';
  end if;
  if common.calgary_day(now()) >= p.calgary_day + polls.open_days() then
    raise exception 'this poll has closed' using errcode = '22023';
  end if;
  if option is null or option < 0 or option >= array_length(p.options, 1) then
    raise exception 'not an answer of this poll' using errcode = '22023';
  end if;
  insert into polls.votes (poll_id, user_id, option) values (p.id, uid, option)
  on conflict on constraint votes_pkey do update set option = excluded.option, created_at = now();
  return polls.poll_json(p, uid);
end
$$;
