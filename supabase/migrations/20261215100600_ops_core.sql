-- Module: ops — the operator's admin screen (requirement.md v2.6 §20): reports queue and actions,
-- the marketplace switch, daily question scheduling, Calgary Today and notices, the building
-- catalogue, and day-level metrics from the site's own data and its own analytics counters.
--
-- Operators are listed in ops.operators (added by hand in the SQL editor; docs/launch.md). Every
-- operator action is written to ops.log. Analytics are counters per Calgary day and kind only:
-- no user ids, no times, no IP addresses.

create schema if not exists ops;
revoke all on schema ops from public;

create table ops.operators (
  user_id uuid primary key references auth.users (id) on delete cascade,
  added_day date not null default (now() at time zone 'America/Edmonton')::date
);
alter table ops.operators enable row level security;

create table ops.log (
  id bigint generated always as identity primary key,
  operator_id uuid references auth.users (id) on delete set null,
  action text not null,
  target text,
  detail jsonb,
  calgary_day date not null,
  created_at timestamptz not null default now()
);
alter table ops.log enable row level security;

-- Own analytics: one counter per Calgary day and kind (requirement §20.3: day-level only).
create table ops.events (
  calgary_day date not null,
  kind text not null check (kind in ('visit')),
  n integer not null default 0,
  primary key (calgary_day, kind)
);
alter table ops.events enable row level security;

create or replace function ops.is_operator(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$ select exists (select 1 from ops.operators o where o.user_id = p_user) $$;

create or replace function ops.require_operator()
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null or not ops.is_operator(uid) then
    raise exception 'operators only' using errcode = '42501';
  end if;
  return uid;
end
$$;

create or replace function ops.note(p_operator uuid, p_action text, p_target text, p_detail jsonb)
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  insert into ops.log (operator_id, action, target, detail, calgary_day)
  values (p_operator, p_action, p_target, p_detail, common.calgary_day(now()))
$$;

-- ---------------------------------------------------------------------------------------------
-- Analytics counter (anyone; the client sends one visit per browser and Calgary day)

create or replace function public.ops_track(kind text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if ops_track.kind is distinct from 'visit' then raise exception 'unknown event' using errcode = '22023'; end if;
  insert into ops.events (calgary_day, kind, n) values (common.calgary_day(now()), ops_track.kind, 1)
  on conflict (calgary_day, kind) do update set n = ops.events.n + 1;
end
$$;

-- Am I an operator? (Shows the admin entry on Home.)
create or replace function public.ops_me()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$ select jsonb_build_object('operator', coalesce(ops.is_operator(auth.uid()), false)) $$;

-- ---------------------------------------------------------------------------------------------
-- Reports queue

create or replace function public.ops_queue()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform ops.require_operator();
  return jsonb_build_object('posts', talk.moderation_queue(), 'listings', market.moderation_queue());
end
$$;

-- action: restore | remove. kind: post | listing.
create or replace function public.ops_moderate(kind text, item_id uuid, action text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := ops.require_operator();
begin
  if kind not in ('post', 'listing') or action not in ('restore', 'remove') then
    raise exception 'unknown moderation action' using errcode = '22023';
  end if;
  if kind = 'post' then
    if action = 'restore' then perform talk.restore_post(item_id); else perform talk.remove_post(item_id); end if;
  else
    if action = 'restore' then perform market.restore_listing(item_id); else perform market.remove_listing(item_id); end if;
  end if;
  perform ops.note(uid, kind || '.' || action, item_id::text, null);
  return public.ops_queue();
end
$$;

-- Warn, suspend or ban the author of a post or listing (the operator never needs their user id).
create or replace function public.ops_sanction(kind text, item_id uuid, sanction text, reason text, days integer default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := ops.require_operator();
  who uuid;
  sid uuid;
begin
  who := case kind when 'post' then talk.author_of(item_id) when 'listing' then market.seller_of(item_id) end;
  if who is null then raise exception 'item not found' using errcode = 'P0002'; end if;
  if who = talk.crier_id() or ops.is_operator(who) then raise exception 'operators and the Town Crier cannot be sanctioned here' using errcode = '22023'; end if;
  sid := accounts.add_sanction(who, sanction, reason, days);
  perform ops.note(uid, 'sanction.' || sanction, kind || ':' || item_id::text, jsonb_build_object('days', days, 'reason', reason));
  return jsonb_build_object('sanction_id', sid, 'author_name', accounts.display_name_of(who));
end
$$;

-- ---------------------------------------------------------------------------------------------
-- Marketplace switch

create or replace function public.ops_market(mode text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := ops.require_operator();
begin
  if mode is not null then
    perform eras.set_market(mode);
    perform ops.note(uid, 'market.' || mode, null, null);
  end if;
  return jsonb_build_object('mode', eras.market_mode(), 'open', eras.market_open(), 'railway_reached', eras.current() >= 2);
end
$$;

-- ---------------------------------------------------------------------------------------------
-- Daily questions

create or replace function public.ops_questions(days integer default 14)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform ops.require_operator();
  return jsonb_build_object('upcoming', questions.upcoming(days), 'bank', questions.bank_list());
end
$$;

create or replace function public.ops_import_questions(rows jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := ops.require_operator();
  r jsonb;
begin
  r := questions.import(rows);
  perform ops.note(uid, 'questions.import', null, r);
  return r || public.ops_questions(14);
end
$$;

create or replace function public.ops_schedule_question(day date, code text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := ops.require_operator();
begin
  perform questions.schedule_day(day, code);
  perform ops.note(uid, 'questions.schedule', day::text, jsonb_build_object('code', code));
  return public.ops_questions(14);
end
$$;

-- ---------------------------------------------------------------------------------------------
-- Calgary Today and notices

create or replace function public.ops_post_today(body text, source_url text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := ops.require_operator();
  pid uuid;
begin
  pid := talk.post_today(body, source_url);
  perform ops.note(uid, 'today.post', pid::text, jsonb_build_object('source_url', source_url));
  return jsonb_build_object('post_id', pid);
end
$$;

create or replace function public.ops_post_notice(body text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := ops.require_operator();
  nid uuid;
begin
  nid := talk.post_notice(body);
  perform ops.note(uid, 'notice.post', nid::text, null);
  return jsonb_build_object('notice_id', nid);
end
$$;

create or replace function public.ops_remove_notice(notice_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := ops.require_operator();
begin
  perform talk.remove_notice(notice_id);
  perform ops.note(uid, 'notice.remove', notice_id::text, null);
  return jsonb_build_object('removed', true);
end
$$;

-- ---------------------------------------------------------------------------------------------
-- Building catalogue

create or replace function public.ops_catalogue()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform ops.require_operator();
  return construction.catalogue_list();
end
$$;

create or replace function public.ops_catalogue_update(key text, name text, goal integer, active boolean)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := ops.require_operator();
begin
  perform construction.catalogue_update(key, name, goal, active);
  perform ops.note(uid, 'catalogue.update', key, jsonb_build_object('name', name, 'goal', goal, 'active', active));
  return construction.catalogue_list();
end
$$;

-- ---------------------------------------------------------------------------------------------
-- Metrics (§20.3), day-level

create or replace function public.ops_metrics(days integer default 14)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  today date := common.calgary_day(now());
  n integer := greatest(1, least(coalesce(days, 14), 90));
  crier uuid := talk.crier_id();
begin
  perform ops.require_operator();
  return jsonb_build_object(
    'today', today,
    'residents', public.accounts_resident_count(),
    -- Sign-ups (30 days, not today) who answered the first question.
    'first_talk', (
      select jsonb_build_object('signups', count(*),
                                'answered', count(*) filter (where exists (
                                  select 1 from talk.posts q where q.author_id = p.user_id and q.question_code = 'WELCOME' and q.removed_at is null)))
      from accounts.profiles p
      where p.community_code is not null and p.user_id <> crier
        and common.calgary_day(p.created_at) between today - 30 and today - 1),
    -- Residents who signed up 8–37 days ago and came back 7 or more days later.
    'return_7', (
      select jsonb_build_object('cohort', count(*),
                                'returned', count(*) filter (where exists (
                                  select 1 from accounts.seen s where s.user_id = p.user_id
                                    and s.calgary_day >= common.calgary_day(p.created_at) + 7)))
      from accounts.profiles p
      where p.community_code is not null and p.user_id <> crier
        and common.calgary_day(p.created_at) between today - 37 and today - 8),
    'independent_villages', (select count(*) from communities.stages s where s.stage not in ('flag', 'alley')),
    'paying', null,
    'days', (
      select jsonb_agg(jsonb_build_object(
        'day', d.day,
        'visits', coalesce((select e.n from ops.events e where e.calgary_day = d.day and e.kind = 'visit'), 0),
        'signups', (select count(*) from accounts.profiles p where p.community_code is not null and p.user_id <> crier and common.calgary_day(p.created_at) = d.day),
        'seen', (select count(*) from accounts.seen s where s.calgary_day = d.day),
        'posts', (select count(*) from talk.posts q where q.calgary_day = d.day and q.question_code is null and q.author_id <> crier and q.removed_at is null),
        'answers', (select count(*) from talk.posts q where q.calgary_day = d.day and q.question_code is not null and q.removed_at is null),
        'comments', (select count(*) from talk.comments c where c.calgary_day = d.day and c.removed_at is null),
        'market_posts', (select count(*) from market.listings l where l.calgary_day = d.day and l.removed_at is null),
        'trades', (select count(*) from market.trades t where t.completed_day = d.day
                     and (select count(*) from market.reviews r where r.trade_id = t.id) = 2),
        'writers', (select count(*) from talk.activity a where a.calgary_day = d.day)
      ) order by d.day desc)
      from (select today - i as day from generate_series(0, n - 1) i) d
    )
  );
end
$$;

-- Development and the operator's own setup only: who is an operator is set in SQL (docs/launch.md).

revoke all on function ops.is_operator(uuid) from public;
revoke all on function ops.require_operator() from public;
revoke all on function ops.note(uuid, text, text, jsonb) from public;
revoke all on function public.ops_track(text) from public;
revoke all on function public.ops_me() from public;
revoke all on function public.ops_queue() from public;
revoke all on function public.ops_moderate(text, uuid, text) from public;
revoke all on function public.ops_sanction(text, uuid, text, text, integer) from public;
revoke all on function public.ops_market(text) from public;
revoke all on function public.ops_questions(integer) from public;
revoke all on function public.ops_import_questions(jsonb) from public;
revoke all on function public.ops_schedule_question(date, text) from public;
revoke all on function public.ops_post_today(text, text) from public;
revoke all on function public.ops_post_notice(text) from public;
revoke all on function public.ops_remove_notice(uuid) from public;
revoke all on function public.ops_catalogue() from public;
revoke all on function public.ops_catalogue_update(text, text, integer, boolean) from public;
revoke all on function public.ops_metrics(integer) from public;

grant execute on function public.ops_track(text) to anon, authenticated;
grant execute on function public.ops_me() to anon, authenticated;
grant execute on function public.ops_queue() to authenticated;
grant execute on function public.ops_moderate(text, uuid, text) to authenticated;
grant execute on function public.ops_sanction(text, uuid, text, text, integer) to authenticated;
grant execute on function public.ops_market(text) to authenticated;
grant execute on function public.ops_questions(integer) to authenticated;
grant execute on function public.ops_import_questions(jsonb) to authenticated;
grant execute on function public.ops_schedule_question(date, text) to authenticated;
grant execute on function public.ops_post_today(text, text) to authenticated;
grant execute on function public.ops_post_notice(text) to authenticated;
grant execute on function public.ops_remove_notice(uuid) to authenticated;
grant execute on function public.ops_catalogue() to authenticated;
grant execute on function public.ops_catalogue_update(text, text, integer, boolean) to authenticated;
grant execute on function public.ops_metrics(integer) to authenticated;
