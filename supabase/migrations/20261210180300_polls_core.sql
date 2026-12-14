-- Module: polls — one-line polls on the Fort Calgary board (requirement.md v2.1 §12.2).
-- No rewards: polls never grant Materials. One vote per account; open for 7 Calgary days.
-- Results show once I voted, on my own poll, and after it closes.

create schema if not exists polls;
revoke all on schema polls from public;

create table polls.polls (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references auth.users (id) on delete cascade,
  action_id uuid not null,
  question text not null check (char_length(question) between 5 and 120),
  options text[] not null check (array_length(options, 1) between 2 and 4),
  community_code text,
  calgary_day date not null,
  created_at timestamptz not null default clock_timestamp(),
  removed_at timestamptz,
  unique (author_id, action_id)
);
alter table polls.polls enable row level security;
create index polls_recent on polls.polls (created_at desc) where removed_at is null;

create table polls.votes (
  poll_id uuid not null references polls.polls (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  option integer not null,
  created_at timestamptz not null default now(),
  primary key (poll_id, user_id)
);
alter table polls.votes enable row level security;

-- Days a poll stays open (the day it was asked plus six).
create or replace function polls.open_days()
returns integer
language sql
immutable
set search_path = ''
as $$ select 7 $$;

create or replace function polls.poll_json(p polls.polls, p_viewer uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with mine as (select v.option from polls.votes v where v.poll_id = p.id and v.user_id = p_viewer),
  closed as (select common.calgary_day(now()) >= p.calgary_day + polls.open_days() as c),
  show as (select (exists (select 1 from mine)) or coalesce(p.author_id = p_viewer, false) or (select c from closed) as s)
  select jsonb_build_object(
    'id', p.id,
    'question', p.question,
    'author_name', accounts.display_name_of(p.author_id),
    'community_name', communities.name_of(p.community_code),
    'mine', coalesce(p.author_id = p_viewer, false),
    'day', p.calgary_day,
    'days_ago', common.calgary_day(now()) - p.calgary_day,
    'closed', (select c from closed),
    'my_vote', (select option from mine),
    'total', (select count(*) from polls.votes v where v.poll_id = p.id),
    'options', (
      select jsonb_agg(jsonb_build_object(
        'label', o.label,
        'votes', case when (select s from show) then (select count(*) from polls.votes v where v.poll_id = p.id and v.option = o.i - 1) end
      ) order by o.i)
      from unnest(p.options) with ordinality as o(label, i))
  )
$$;

revoke all on all functions in schema polls from public;

-- RPC: ask a poll (writers only; one a day; idempotent by action id).
create or replace function public.polls_create(action_id uuid, question text, options text[])
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := talk.require_writer();
  p polls.polls;
  q text := btrim(regexp_replace(coalesce(question, ''), '\s+', ' ', 'g'));
  opts text[];
begin
  select * into p from polls.polls x where x.author_id = uid and x.action_id = polls_create.action_id;
  if p.id is not null then
    return polls.poll_json(p, uid);
  end if;
  select array_agg(btrim(o) order by i) into opts
  from unnest(coalesce(options, '{}')) with ordinality as t(o, i)
  where btrim(o) <> '';
  if char_length(q) < 5 or char_length(q) > 120 then
    raise exception 'a poll question is 5 to 120 characters' using errcode = '22023';
  end if;
  if coalesce(array_length(opts, 1), 0) not between 2 and 4 then
    raise exception 'a poll has 2 to 4 answers' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(opts) o where char_length(o) > 40) then
    raise exception 'answers are up to 40 characters' using errcode = '22023';
  end if;
  if (select count(distinct lower(o)) from unnest(opts) o) < array_length(opts, 1) then
    raise exception 'answers must differ' using errcode = '22023';
  end if;
  if exists (select 1 from polls.polls x where x.author_id = uid and x.calgary_day = common.calgary_day(now()) and x.removed_at is null) then
    raise exception 'one poll a day' using errcode = '22023';
  end if;
  insert into polls.polls (author_id, action_id, question, options, community_code, calgary_day)
  values (uid, polls_create.action_id, q, opts, accounts.community_of(uid), common.calgary_day(now()))
  returning * into p;
  return polls.poll_json(p, uid);
end
$$;

-- RPC: the latest polls (open ones first), newest first.
create or replace function public.polls_list(page_size integer default 3)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(polls.poll_json(p, auth.uid())
           order by (common.calgary_day(now()) >= p.calgary_day + polls.open_days()), p.created_at desc), '[]'::jsonb)
  from polls.polls p
  where p.id in (
    select x.id from polls.polls x
    where x.removed_at is null and x.calgary_day > common.calgary_day(now()) - 30
    order by (common.calgary_day(now()) >= x.calgary_day + polls.open_days()), x.created_at desc
    limit least(greatest(coalesce(page_size, 3), 1), 20)
  )
$$;

-- RPC: one vote per account while the poll is open.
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
  insert into polls.votes (poll_id, user_id, option) values (p.id, uid, option) on conflict do nothing;
  if not found then
    raise exception 'you voted already' using errcode = '22023';
  end if;
  return polls.poll_json(p, uid);
end
$$;

-- RPC: the author removes their poll.
create or replace function public.polls_remove(poll_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  update polls.polls set removed_at = now()
  where id = poll_id and author_id = auth.uid() and removed_at is null;
  if not found then
    raise exception 'only the author can remove this poll' using errcode = '42501';
  end if;
end
$$;

revoke all on function public.polls_create(uuid, text, text[]) from public;
revoke all on function public.polls_list(integer) from public;
revoke all on function public.polls_vote(uuid, integer) from public;
revoke all on function public.polls_remove(uuid) from public;
grant execute on function public.polls_create(uuid, text, text[]) to authenticated;
grant execute on function public.polls_list(integer) to anon, authenticated;
grant execute on function public.polls_vote(uuid, integer) to authenticated;
grant execute on function public.polls_remove(uuid) to authenticated;
