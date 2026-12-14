-- Module: accounts — the operator's warnings, suspensions and bans (requirement.md v2.6 §12.1, §20.1).
-- A warning is shown to the resident once; a suspension blocks writing until a Calgary day; a ban
-- blocks writing for good. Writing everywhere goes through talk.require_writer (posts, comments,
-- answers, guestbook, polls, votes, market), which now refuses a blocked account.

create table accounts.sanctions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('warn', 'suspend', 'ban')),
  reason text not null check (char_length(reason) between 1 and 300),
  -- Suspensions end at the start of this Calgary day; null for warnings and bans.
  until_day date,
  calgary_day date not null,
  -- clock_timestamp: sanctions given in one transaction keep their order.
  created_at timestamptz not null default clock_timestamp(),
  -- The resident has seen the warning / suspension notice.
  seen_at timestamptz,
  lifted_at timestamptz,
  check ((kind = 'suspend') = (until_day is not null))
);
alter table accounts.sanctions enable row level security;
create index sanctions_user on accounts.sanctions (user_id, created_at desc);

-- Internal: the sanction that blocks writing now, if any (a ban, or a suspension not yet over).
create or replace function accounts.blocking(p_user uuid)
returns accounts.sanctions
language sql
stable
security definer
set search_path = ''
as $$
  select s.* from accounts.sanctions s
  where s.user_id = p_user and s.lifted_at is null
    and (s.kind = 'ban' or (s.kind = 'suspend' and s.until_day > common.calgary_day(now())))
  order by (s.kind = 'ban') desc, s.until_day desc nulls last
  limit 1
$$;

-- Internal (operator, ops module): add a sanction.
create or replace function accounts.add_sanction(p_user uuid, p_kind text, p_reason text, p_days integer)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  sid uuid;
  why text := btrim(coalesce(p_reason, ''));
begin
  if p_kind not in ('warn', 'suspend', 'ban') then raise exception 'unknown sanction' using errcode = '22023'; end if;
  if char_length(why) not between 1 and 300 then raise exception 'give a reason (1 to 300 characters)' using errcode = '22023'; end if;
  if p_kind = 'suspend' and (p_days is null or p_days not between 1 and 365) then
    raise exception 'a suspension is 1 to 365 days' using errcode = '22023';
  end if;
  insert into accounts.sanctions (user_id, kind, reason, until_day, calgary_day)
  values (p_user, p_kind, why,
          case when p_kind = 'suspend' then common.calgary_day(now()) + p_days end,
          common.calgary_day(now()))
  returning id into sid;
  return sid;
end
$$;

-- Internal (operator): lift a suspension or a ban.
create or replace function accounts.lift_sanction(p_id uuid)
returns void
language sql
volatile
security definer
set search_path = ''
as $$ update accounts.sanctions set lifted_at = coalesce(lifted_at, now()) where id = p_id $$;

-- My standing: a notice not seen yet (warning, suspension or ban) and whether I can write.
create or replace function public.accounts_standing()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  b accounts.sanctions;
  n accounts.sanctions;
begin
  if uid is null then return jsonb_build_object('blocked', false, 'notice', null); end if;
  b := accounts.blocking(uid);
  select * into n from accounts.sanctions s
  where s.user_id = uid and s.seen_at is null and s.lifted_at is null
  order by s.created_at desc limit 1;
  return jsonb_build_object(
    'blocked', b.id is not null,
    'blocked_kind', b.kind,
    'until_day', b.until_day,
    'notice', case when n.id is null then null else jsonb_build_object(
      'id', n.id, 'kind', n.kind, 'reason', n.reason, 'until_day', n.until_day, 'day', n.calgary_day) end
  );
end
$$;

create or replace function public.accounts_ack_notice(notice_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then raise exception 'sign in first' using errcode = '42501'; end if;
  update accounts.sanctions set seen_at = coalesce(seen_at, now()) where id = notice_id and user_id = uid;
  return public.accounts_standing();
end
$$;

-- talk: every write path checks the writer; a suspended or banned account is refused.
create or replace function talk.require_writer()
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  b accounts.sanctions;
begin
  if uid is null then
    raise exception 'sign in first' using errcode = '42501';
  end if;
  b := accounts.blocking(uid);
  if b.id is not null then
    if b.kind = 'ban' then
      raise exception 'this account can no longer post' using errcode = '42501';
    end if;
    raise exception 'this account is suspended until %', to_char(b.until_day, 'Mon FMDD') using errcode = '42501';
  end if;
  if accounts.display_name_of(uid) is null then
    raise exception 'choose your name first' using errcode = '22023';
  end if;
  if accounts.community_of(uid) is null then
    raise exception 'choose your community first' using errcode = '22023';
  end if;
  return uid;
end
$$;

revoke all on function accounts.blocking(uuid) from public;
revoke all on function accounts.add_sanction(uuid, text, text, integer) from public;
revoke all on function accounts.lift_sanction(uuid) from public;
revoke all on function public.accounts_standing() from public;
revoke all on function public.accounts_ack_notice(uuid) from public;
grant execute on function public.accounts_standing() to anon, authenticated;
grant execute on function public.accounts_ack_notice(uuid) to authenticated;
