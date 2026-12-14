-- Moderation, part 2 (requirement.md v2.7 §12.1): reports on comments (talk) and guestbook entries
-- (social) with the same auto-hide rule as posts; the operator can lift a suspension or ban
-- (accounts, ops); a banned resident's house fades over 30 Calgary days (houses).
--
-- A hidden comment or entry is taken off the site at once (`removed_at`) and marked `hidden_at`
-- while it waits for the operator: restore clears both, remove keeps it gone. (Every existing read
-- already skips removed rows, so nothing else needs to change.)

-- ---------------------------------------------------------------------------------------------
-- talk: comment reports

alter table talk.comments add column if not exists hidden_at timestamptz;

create table talk.comment_reports (
  comment_id uuid not null references talk.comments (id) on delete cascade,
  reporter_id uuid not null references auth.users (id) on delete cascade,
  reason text not null check (reason in ('spam', 'personal_info', 'hate', 'other')),
  qualified boolean not null,
  calgary_day date not null,
  primary key (comment_id, reporter_id)
);
alter table talk.comment_reports enable row level security;

-- Who counts toward auto-hide (same rule as posts: verified, or Lv3+ and 7+ days old).
create or replace function talk.qualified_reporter(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select accounts.is_verified(p_user)
      or (talk.is_established(p_user) and accounts.created_at_of(p_user) <= now() - interval '7 days')
$$;

create or replace function public.talk_report_comment(comment_id uuid, reason text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  c talk.comments;
  today date := common.calgary_day(now());
  lim record;
begin
  if uid is null then raise exception 'sign in first' using errcode = '42501'; end if;
  if reason is null or reason not in ('spam', 'personal_info', 'hate', 'other') then
    raise exception 'unknown reason' using errcode = '22023';
  end if;
  select * into lim from talk.limits();
  select * into c from talk.comments x where x.id = talk_report_comment.comment_id;
  if not found or c.removed_at is not null then raise exception 'comment not found' using errcode = 'P0002'; end if;
  if c.author_id = uid then raise exception 'you cannot report your own comment' using errcode = '22023'; end if;
  if (select count(*) from talk.reports r where r.reporter_id = uid and r.calgary_day = today)
     + (select count(*) from talk.comment_reports r where r.reporter_id = uid and r.calgary_day = today) >= lim.reports_per_day then
    raise exception 'that is enough reports for today' using errcode = '54000';
  end if;
  insert into talk.comment_reports (comment_id, reporter_id, reason, qualified, calgary_day)
  values (c.id, uid, talk_report_comment.reason, talk.qualified_reporter(uid), today)
  on conflict do nothing;
  if (select count(*) from talk.comment_reports r where r.comment_id = c.id and r.qualified) >= lim.hide_reports then
    update talk.comments set hidden_at = now(), removed_at = now() where id = c.id and removed_at is null;
  end if;
  return jsonb_build_object('reported', true);
end
$$;

create or replace function talk.comment_author(p_comment uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$ select author_id from talk.comments where id = p_comment $$;

create or replace function talk.restore_comment(p_comment uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  update talk.comments set hidden_at = null, removed_at = null where id = p_comment and hidden_at is not null;
  if not found then raise exception 'comment not found' using errcode = 'P0002'; end if;
  update talk.comment_reports set qualified = false where comment_id = p_comment;
end
$$;

-- Removed for good: the comment's Materials are revoked (§11).
create or replace function talk.remove_comment(p_comment uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  c talk.comments;
begin
  update talk.comments set removed_at = coalesce(removed_at, now()), hidden_at = null where id = p_comment returning * into c;
  if not found then raise exception 'comment not found' using errcode = 'P0002'; end if;
  perform materials.revoke(c.author_id, 'comment', c.id);
end
$$;

-- Internal (operator): comments waiting for review, or reported.
create or replace function talk.comment_queue()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(q order by (q ->> 'hidden')::boolean desc, (q ->> 'reports')::int desc), '[]'::jsonb)
  from (
    select jsonb_build_object(
      'kind', 'comment', 'id', c.id, 'body', c.body,
      'author_name', accounts.display_name_of(c.author_id), 'author_key', common.public_key(c.author_id),
      'community_name', communities.name_of(accounts.community_of(c.author_id)), 'day', c.calgary_day,
      'hidden', c.hidden_at is not null,
      'reports', (select count(*) from talk.comment_reports r where r.comment_id = c.id and r.qualified),
      'reasons', (select coalesce(jsonb_agg(distinct r.reason), '[]'::jsonb) from talk.comment_reports r where r.comment_id = c.id)
    ) as q
    from talk.comments c
    where c.hidden_at is not null
       or (c.removed_at is null and exists (select 1 from talk.comment_reports r where r.comment_id = c.id and r.qualified))
    limit 200
  ) x
$$;

-- ---------------------------------------------------------------------------------------------
-- social: guestbook entry reports

alter table social.guestbook add column if not exists hidden_at timestamptz;

create table social.guestbook_reports (
  entry_id uuid not null references social.guestbook (id) on delete cascade,
  reporter_id uuid not null references auth.users (id) on delete cascade,
  reason text not null check (reason in ('spam', 'personal_info', 'hate', 'other')),
  qualified boolean not null,
  calgary_day date not null,
  primary key (entry_id, reporter_id)
);
alter table social.guestbook_reports enable row level security;

create or replace function public.social_report_entry(entry_id uuid, reason text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  g social.guestbook;
  today date := common.calgary_day(now());
begin
  if uid is null then raise exception 'sign in first' using errcode = '42501'; end if;
  if reason is null or reason not in ('spam', 'personal_info', 'hate', 'other') then
    raise exception 'unknown reason' using errcode = '22023';
  end if;
  select * into g from social.guestbook x where x.id = social_report_entry.entry_id;
  if not found or g.removed_at is not null then raise exception 'entry not found' using errcode = 'P0002'; end if;
  if g.author_id = uid then raise exception 'you cannot report your own entry' using errcode = '22023'; end if;
  if (select count(*) from social.guestbook_reports r where r.reporter_id = uid and r.calgary_day = today) >= 20 then
    raise exception 'that is enough reports for today' using errcode = '54000';
  end if;
  insert into social.guestbook_reports (entry_id, reporter_id, reason, qualified, calgary_day)
  values (g.id, uid, social_report_entry.reason, talk.qualified_reporter(uid), today)
  on conflict do nothing;
  if (select count(*) from social.guestbook_reports r where r.entry_id = g.id and r.qualified) >= 3 then
    update social.guestbook set hidden_at = now(), removed_at = now() where id = g.id and removed_at is null;
  end if;
  return jsonb_build_object('reported', true);
end
$$;

create or replace function social.entry_author(p_entry uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$ select author_id from social.guestbook where id = p_entry $$;

create or replace function social.restore_entry(p_entry uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  update social.guestbook set hidden_at = null, removed_at = null where id = p_entry and hidden_at is not null;
  if not found then raise exception 'entry not found' using errcode = 'P0002'; end if;
  update social.guestbook_reports set qualified = false where entry_id = p_entry;
end
$$;

create or replace function social.remove_entry(p_entry uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  g social.guestbook;
begin
  update social.guestbook set removed_at = coalesce(removed_at, now()), hidden_at = null where id = p_entry returning * into g;
  if not found then raise exception 'entry not found' using errcode = 'P0002'; end if;
  -- The guestbook Materials of both writer and owner for this entry (§11).
  perform materials.revoke(g.author_id, 'guestbook', g.id);
  perform materials.revoke(houses.owner_of(g.house_id), 'guestbook', md5('guestbook-owner:' || g.id::text)::uuid);
end
$$;

create or replace function social.entry_queue()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(q order by (q ->> 'hidden')::boolean desc, (q ->> 'reports')::int desc), '[]'::jsonb)
  from (
    select jsonb_build_object(
      'kind', 'entry', 'id', g.id, 'body', g.body,
      'author_name', accounts.display_name_of(g.author_id), 'author_key', common.public_key(g.author_id),
      'community_name', communities.name_of(accounts.community_of(g.author_id)), 'day', g.calgary_day,
      'hidden', g.hidden_at is not null,
      'reports', (select count(*) from social.guestbook_reports r where r.entry_id = g.id and r.qualified),
      'reasons', (select coalesce(jsonb_agg(distinct r.reason), '[]'::jsonb) from social.guestbook_reports r where r.entry_id = g.id)
    ) as q
    from social.guestbook g
    where g.hidden_at is not null
       or (g.removed_at is null and exists (select 1 from social.guestbook_reports r where r.entry_id = g.id and r.qualified))
    limit 200
  ) x
$$;

-- ---------------------------------------------------------------------------------------------
-- accounts: the active ban's Calgary day, and the operator's list of sanctions in force

create or replace function accounts.ban_day(p_user uuid)
returns date
language sql
stable
security definer
set search_path = ''
as $$
  select min(s.calgary_day) from accounts.sanctions s
  where s.user_id = p_user and s.kind = 'ban' and s.lifted_at is null
$$;

create or replace function accounts.sanctions_in_force()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', s.id, 'kind', s.kind, 'reason', s.reason, 'until_day', s.until_day, 'day', s.calgary_day,
           'author_name', accounts.display_name_of(s.user_id), 'author_key', common.public_key(s.user_id))
         order by s.created_at desc), '[]'::jsonb)
  from accounts.sanctions s
  where s.lifted_at is null
    and (s.kind = 'ban' or (s.kind = 'suspend' and s.until_day > common.calgary_day(now())))
$$;

-- ---------------------------------------------------------------------------------------------
-- houses: a banned resident's house fades over 30 Calgary days (0 = not fading, 1 = gone; the lot
-- stays in the list so no other house moves).

create or replace function houses.fade_of(p_user uuid)
returns numeric
language sql
stable
security definer
set search_path = ''
as $$
  select case when d is null then 0 else least(1, greatest(0, (common.calgary_day(now()) - d + 1)::numeric / 30)) end
  from (select accounts.ban_day(p_user) as d) x
$$;

create or replace function public.houses_settlement()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  r record;
begin
  insert into houses.houses (user_id)
  select p.user_id from accounts.profiles p
  where p.community_code is not null and p.display_name is not null
    and not exists (select 1 from houses.houses h where h.user_id = p.user_id)
  on conflict (user_id) do nothing;
  for r in select user_id from houses.houses loop
    perform houses.note_level(r.user_id);
  end loop;

  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', h.id,
      'community_code', p.community_code,
      'owner_name', p.display_name,
      'owner_key', common.public_key(h.user_id),
      'level', houses.level_of(h.user_id),
      'colour', case when houses.level_of(h.user_id) >= 3 then h.colour end,
      'dormant', houses.is_dormant(h.user_id),
      'lanterns', questions.streak_of(h.user_id),
      'housewarming', h.max_level >= 2 and h.level_up_day = common.calgary_day(now()),
      'slot_seed', houses.slot_seed(h.id),
      'mine', coalesce(h.user_id = auth.uid(), false),
      'fade', houses.fade_of(h.user_id)
    ) order by h.created_at, h.id)
    from houses.houses h
    join accounts.profiles p on p.user_id = h.user_id
    where p.community_code is not null and p.display_name is not null
  ), '[]'::jsonb);
end
$$;

-- ---------------------------------------------------------------------------------------------
-- ops: the queue covers comments and guestbook entries; sanctions in force; lifting

create or replace function public.ops_queue()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform ops.require_operator();
  return jsonb_build_object('posts', talk.moderation_queue(), 'listings', market.moderation_queue(),
                            'comments', talk.comment_queue(), 'entries', social.entry_queue());
end
$$;

create or replace function ops.author_of(p_kind text, p_item uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select case p_kind when 'post' then talk.author_of(p_item) when 'listing' then market.seller_of(p_item)
                     when 'comment' then talk.comment_author(p_item) when 'entry' then social.entry_author(p_item) end
$$;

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
  if kind not in ('post', 'listing', 'comment', 'entry') or action not in ('restore', 'remove') then
    raise exception 'unknown moderation action' using errcode = '22023';
  end if;
  case kind
    when 'post' then if action = 'restore' then perform talk.restore_post(item_id); else perform talk.remove_post(item_id); end if;
    when 'listing' then if action = 'restore' then perform market.restore_listing(item_id); else perform market.remove_listing(item_id); end if;
    when 'comment' then if action = 'restore' then perform talk.restore_comment(item_id); else perform talk.remove_comment(item_id); end if;
    else if action = 'restore' then perform social.restore_entry(item_id); else perform social.remove_entry(item_id); end if;
  end case;
  perform ops.note(uid, kind || '.' || action, item_id::text, null);
  return public.ops_queue();
end
$$;

create or replace function public.ops_sanction(kind text, item_id uuid, sanction text, reason text, days integer default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := ops.require_operator();
  who uuid := ops.author_of(kind, item_id);
  sid uuid;
begin
  if who is null then raise exception 'item not found' using errcode = 'P0002'; end if;
  if who = talk.crier_id() or ops.is_operator(who) then raise exception 'operators and the Town Crier cannot be sanctioned here' using errcode = '22023'; end if;
  sid := accounts.add_sanction(who, sanction, reason, days);
  perform ops.note(uid, 'sanction.' || sanction, kind || ':' || item_id::text, jsonb_build_object('days', days, 'reason', reason));
  return jsonb_build_object('sanction_id', sid, 'author_name', accounts.display_name_of(who));
end
$$;

create or replace function public.ops_sanctions()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform ops.require_operator();
  return accounts.sanctions_in_force();
end
$$;

create or replace function public.ops_lift(sanction_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := ops.require_operator();
begin
  perform accounts.lift_sanction(sanction_id);
  perform ops.note(uid, 'sanction.lift', sanction_id::text, null);
  return accounts.sanctions_in_force();
end
$$;

revoke all on function talk.qualified_reporter(uuid) from public;
revoke all on function talk.comment_author(uuid) from public;
revoke all on function talk.restore_comment(uuid) from public;
revoke all on function talk.remove_comment(uuid) from public;
revoke all on function talk.comment_queue() from public;
revoke all on function social.entry_author(uuid) from public;
revoke all on function social.restore_entry(uuid) from public;
revoke all on function social.remove_entry(uuid) from public;
revoke all on function social.entry_queue() from public;
revoke all on function accounts.ban_day(uuid) from public;
revoke all on function accounts.sanctions_in_force() from public;
revoke all on function houses.fade_of(uuid) from public;
revoke all on function ops.author_of(text, uuid) from public;
revoke all on function public.talk_report_comment(uuid, text) from public;
revoke all on function public.social_report_entry(uuid, text) from public;
revoke all on function public.ops_sanctions() from public;
revoke all on function public.ops_lift(uuid) from public;
grant execute on function public.talk_report_comment(uuid, text) to authenticated;
grant execute on function public.social_report_entry(uuid, text) to authenticated;
grant execute on function public.ops_sanctions() to authenticated;
grant execute on function public.ops_lift(uuid) to authenticated;
