-- Module: materials — the append-only Materials ledger (requirement.md v2.0 §11, §19.3).
--
-- Every grant and every revocation is a new row; nothing is updated. Totals for a resident, a
-- community or Calgary are sums on read. Each entry keeps the earner's community at the time,
-- so one Material counts for me, my community and Calgary at once.
-- Daily caps count grants (not net amounts), so revoking never frees room under a cap.

create schema if not exists materials;
revoke all on schema materials from public;

create table materials.entries (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  amount integer not null check (amount <> 0),
  reason text not null check (reason in (
    'post', 'event_post', 'helpful_received', 'helpful_given', 'comment',
    'daily_answer', 'market_post', 'trade', 'guestbook', 'invite'
  )),
  -- What earned it (post, comment or reaction id); grants are unique per (user, reason, ref).
  ref uuid not null,
  community_code text,
  calgary_day date not null,
  created_at timestamptz not null default now()
);
alter table materials.entries enable row level security;

create unique index entries_one_grant on materials.entries (user_id, reason, ref) where amount > 0;
create unique index entries_one_revoke on materials.entries (user_id, reason, ref) where amount < 0;
create index entries_user_day on materials.entries (user_id, calgary_day, reason);
create index entries_community on materials.entries (community_code);

-- Daily caps and amounts (requirement.md §11; starting values).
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
    ('daily_answer', 5, 1),
    ('market_post', 3, 2),
    ('trade', 10, 3),
    ('guestbook', 1, 5)
  ) as r(reason, amount, cap)
  where r.reason = p_reason
$$;

-- Internal: grant Materials for one action, if the daily cap allows and it was not granted
-- before. Returns the amount granted (0 when capped or already granted).
create or replace function materials.grant(p_user uuid, p_reason text, p_ref uuid)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  r record;
  today date := common.calgary_day(now());
  granted_today integer;
  n integer;
begin
  select * into r from materials.rule(p_reason);
  if r.amount is null then
    raise exception 'unknown materials reason %', p_reason;
  end if;
  -- Serialise grants per user so two requests cannot both pass the cap.
  perform pg_advisory_xact_lock(hashtextextended('materials:' || p_user::text, 0));
  select count(*) into granted_today
  from materials.entries
  where user_id = p_user and reason = p_reason and calgary_day = today and amount > 0;
  if granted_today >= r.daily_cap then
    return 0;
  end if;
  insert into materials.entries (user_id, amount, reason, ref, community_code, calgary_day)
  values (p_user, r.amount, p_reason, p_ref, accounts.community_of(p_user), today)
  on conflict do nothing;
  get diagnostics n = row_count;
  return case when n = 1 then r.amount else 0 end;
end
$$;

-- Internal: revoke an earlier grant (e.g. the post was removed, the Helpful was taken back).
-- Returns the amount revoked (0 when there was no grant or it was already revoked).
create or replace function materials.revoke(p_user uuid, p_reason text, p_ref uuid)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  g materials.entries;
  n integer;
begin
  select * into g from materials.entries
  where user_id = p_user and reason = p_reason and ref = p_ref and amount > 0;
  if not found then
    return 0;
  end if;
  insert into materials.entries (user_id, amount, reason, ref, community_code, calgary_day)
  values (p_user, -g.amount, p_reason, p_ref, g.community_code, common.calgary_day(now()))
  on conflict do nothing;
  get diagnostics n = row_count;
  return case when n = 1 then g.amount else 0 end;
end
$$;

-- Internal: a resident's cumulative Materials.
create or replace function materials.total_of(p_user uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$ select coalesce(sum(amount), 0)::integer from materials.entries where user_id = p_user $$;

-- RPC: my Materials: total and what I earned today per reason (with each cap).
create or replace function public.materials_me()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  today date := common.calgary_day(now());
begin
  if uid is null then
    raise exception 'sign in first' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'total', materials.total_of(uid),
    'today', coalesce((
      select jsonb_object_agg(e.reason, e.earned)
      from (
        select reason, sum(amount)::integer as earned
        from materials.entries
        where user_id = uid and calgary_day = today and amount > 0
        group by reason
      ) e
    ), '{}'::jsonb)
  );
end
$$;

comment on function public.materials_me() is 'My cumulative Materials and today''s grants by reason.';

revoke all on function materials.rule(text) from public;
revoke all on function materials.grant(uuid, text, uuid) from public;
revoke all on function materials.revoke(uuid, text, uuid) from public;
revoke all on function materials.total_of(uuid) from public;
grant execute on function materials.grant(uuid, text, uuid) to service_role;
grant execute on function materials.revoke(uuid, text, uuid) to service_role;
grant execute on function materials.total_of(uuid) to service_role;
revoke all on function public.materials_me() from public;
grant execute on function public.materials_me() to authenticated;
