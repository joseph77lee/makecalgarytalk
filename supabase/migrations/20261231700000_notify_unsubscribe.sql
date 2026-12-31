-- Module: notify — unsubscribe without signing in (requirement v2.45 §14). Every email carries the
-- resident's own unguessable token: it opens a page that can turn one kind or every kind off, and the
-- mail app's own Unsubscribe button uses it too (Edge Function `notify-unsubscribe`). The token can
-- only turn emails off and read which kinds are on; it never expires, so old emails keep working.

create table notify.unsubscribe (
  user_id uuid primary key references auth.users (id) on delete cascade,
  token uuid not null unique default gen_random_uuid()
);
alter table notify.unsubscribe enable row level security;

create function notify.unsubscribe_token(p_user uuid)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  t uuid;
begin
  insert into notify.unsubscribe (user_id) values (p_user) on conflict (user_id) do nothing;
  select u.token into t from notify.unsubscribe u where u.user_id = p_user;
  return t;
end
$$;
revoke all on function notify.unsubscribe_token(uuid) from public;

-- One place that turns a kind on or off (settings and unsubscribe links).
create function notify.set_enabled(p_user uuid, p_kind text, p_enabled boolean)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if p_kind is null or not (p_kind = any (notify.kinds())) or p_enabled is null then raise exception 'unknown notification' using errcode = '22023'; end if;
  insert into notify.prefs (user_id, kind, enabled) values (p_user, p_kind, p_enabled)
  on conflict (user_id, kind) do update set enabled = excluded.enabled;
  -- Turning a kind off also drops what is already queued (trade reminders include the check-ins).
  if not p_enabled then
    update notify.outbox o set status = 'skipped', reason = 'turned off'
    where o.user_id = p_user and notify.pref_kind(o.kind) = p_kind and o.status = 'pending';
  end if;
end
$$;
revoke all on function notify.set_enabled(uuid, text, boolean) from public;

create or replace function public.notify_set(kind text, enabled boolean)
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
  perform notify.set_enabled(uid, notify_set.kind, notify_set.enabled);
  return public.notify_prefs();
end
$$;

-- Which kinds are on for this link; null for an unknown link. Says nothing about whose it is.
create function public.notify_unsubscribe_info(token uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select (select jsonb_object_agg(k, notify.enabled(u.user_id, k)) from unnest(notify.kinds()) k)
  from notify.unsubscribe u where u.token = notify_unsubscribe_info.token
$$;

-- Turns one kind off, or every kind (`kind` null); returns what is on now, null for an unknown link.
create function public.notify_unsubscribe(token uuid, kind text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  owner uuid;
  k text;
begin
  select u.user_id into owner from notify.unsubscribe u where u.token = notify_unsubscribe.token;
  if owner is null then return null; end if;
  foreach k in array case when kind is null then notify.kinds() else array[kind] end loop
    perform notify.set_enabled(owner, k, false);
  end loop;
  return public.notify_unsubscribe_info(notify_unsubscribe.token);
end
$$;
revoke all on function public.notify_unsubscribe_info(uuid) from public;
revoke all on function public.notify_unsubscribe(uuid, text) from public;
grant execute on function public.notify_unsubscribe_info(uuid) to anon, authenticated;
grant execute on function public.notify_unsubscribe(uuid, text) to anon, authenticated;

-- The sender also gets the token and the settings kind of each email (otherwise unchanged).
create or replace function public.notify_claim(max_count integer default 20)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  today date := common.calgary_day(now());
  o notify.outbox;
  out jsonb := '[]'::jsonb;
  email text;
begin
  for o in
    select * from notify.outbox
    where status = 'pending' and send_after <= now()
    order by send_after
    limit greatest(1, least(coalesce(max_count, 20), 100))
    for update skip locked
  loop
    -- Stale: a reminder more than 2 hours late, or a check-in more than 12 hours late, is no longer useful.
    if (o.kind = 'trade_reminder' and o.send_after < now() - interval '2 hours')
       or (o.kind in ('trade_checkin', 'trade_cancelled') and o.send_after < now() - interval '12 hours') then
      update notify.outbox set status = 'skipped', reason = 'too late' where id = o.id;
      continue;
    end if;
    if not notify.enabled(o.user_id, o.kind) then
      update notify.outbox set status = 'skipped', reason = 'turned off' where id = o.id;
      continue;
    end if;
    -- At most 3 a Calgary day (counting this run's claims).
    if (select count(*) from notify.outbox x where x.user_id = o.user_id and x.sent_day = today and x.status in ('sent', 'sending')) >= notify.daily_cap() then
      update notify.outbox set status = 'skipped', reason = 'daily cap' where id = o.id;
      continue;
    end if;
    select u.email into email from auth.users u where u.id = o.user_id;
    if email is null or email = '' then
      update notify.outbox set status = 'skipped', reason = 'no email' where id = o.id;
      continue;
    end if;
    update notify.outbox set status = 'sending', attempts = attempts + 1, sent_day = today where id = o.id;
    out := out || jsonb_build_array(jsonb_build_object('id', o.id, 'to', email, 'subject', o.subject, 'body', o.body, 'link', o.link, 'kind', o.kind,
      'unsubscribe_token', notify.unsubscribe_token(o.user_id), 'unsubscribe_kind', notify.pref_kind(o.kind)));
  end loop;
  return out;
end
$$;
