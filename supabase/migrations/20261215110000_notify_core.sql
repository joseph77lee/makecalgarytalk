-- Module: notify — email notifications (requirement.md v2.6 §14, §18): a new guestbook entry on my
-- house, and trade appointment reminders the day before and one hour before. Each kind can be
-- turned off; at most 3 emails a Calgary day per resident. Emails are queued here and sent by the
-- Edge Function `notify-send` (scheduled; docs/launch.md) through the transactional email service.
-- The sign-in email is used only for these service notifications (§18).

create schema if not exists notify;
revoke all on schema notify from public;

create or replace function notify.kinds()
returns text[]
language sql
immutable
set search_path = ''
as $$ select array['guestbook', 'trade_reminder'] $$;

create or replace function notify.daily_cap()
returns integer
language sql
immutable
set search_path = ''
as $$ select 3 $$;

-- Only switched-off kinds are stored (everything is on by default).
create table notify.prefs (
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null,
  enabled boolean not null,
  primary key (user_id, kind)
);
alter table notify.prefs enable row level security;

create table notify.outbox (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null,
  -- What it is about (guestbook entry, trade); with send_after it makes each email unique.
  ref uuid not null,
  send_after timestamptz not null,
  subject text not null,
  body text not null,
  -- Path on the site the email links to.
  link text not null default '/',
  status text not null default 'pending' check (status in ('pending', 'sending', 'sent', 'skipped', 'failed')),
  reason text,
  attempts integer not null default 0,
  sent_day date,
  created_at timestamptz not null default now(),
  unique (user_id, kind, ref, send_after)
);
alter table notify.outbox enable row level security;
create index outbox_due on notify.outbox (send_after) where status = 'pending';

create or replace function notify.enabled(p_user uuid, p_kind text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$ select coalesce((select p.enabled from notify.prefs p where p.user_id = p_user and p.kind = p_kind), true) $$;

create or replace function notify.enqueue(p_user uuid, p_kind text, p_ref uuid, p_send_after timestamptz,
                                          p_subject text, p_body text, p_link text)
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  insert into notify.outbox (user_id, kind, ref, send_after, subject, body, link)
  select p_user, p_kind, p_ref, p_send_after, p_subject, p_body, coalesce(p_link, '/')
  where p_user is not null and notify.enabled(p_user, p_kind)
  on conflict (user_id, kind, ref, send_after) do nothing
$$;

-- ---------------------------------------------------------------------------------------------
-- Producers (triggers on the other modules' tables: they need no change)

-- A new guestbook entry on someone else's house.
create or replace function notify.on_guestbook()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  owner uuid := houses.owner_of(new.house_id);
  who text := coalesce(accounts.display_name_of(new.author_id), 'A neighbour');
begin
  if owner is not null and owner <> new.author_id then
    perform notify.enqueue(owner, 'guestbook', new.id, now(),
      who || ' wrote in your guestbook',
      who || ' wrote in your guestbook on MakeCalgaryTalk:' || chr(10) || chr(10) || '“' || left(new.body, 140)
        || case when char_length(new.body) > 140 then '…' else '' end || '”',
      '/');
  end if;
  return new;
end
$$;

create trigger notify_guestbook after insert on social.guestbook
for each row execute function notify.on_guestbook();

-- Trade reminders: queued when a trade is confirmed (day before and 1 hour before, if still ahead);
-- dropped when it is cancelled, completed or a no-show.
create or replace function notify.on_trade()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  spot text;
  title text;
  meet text := to_char(new.meet_at at time zone 'America/Edmonton', 'Dy Mon FMDD at FMHH12:MI AM');
  u uuid;
  w uuid;
  t timestamptz;
  label text;
begin
  if new.status = 'confirmed' and old.status is distinct from 'confirmed' then
    select s.name || ', ' || s.address into spot from market.spots s where s.id = new.spot_id;
    select l.title into title from market.listings l where l.id = new.listing_id;
    foreach u in array array[new.owner_id, new.other_id] loop
      w := case when u = new.owner_id then new.other_id else new.owner_id end;
      foreach t in array array[new.meet_at - interval '1 day', new.meet_at - interval '1 hour'] loop
        continue when t <= now();
        label := case when t = new.meet_at - interval '1 hour' then 'in one hour' else 'tomorrow' end;
        perform notify.enqueue(u, 'trade_reminder', new.id, t,
          'Reminder: trade ' || label || ' — ' || coalesce(title, 'your trade'),
          'You are meeting ' || coalesce(accounts.display_name_of(w), 'a neighbour') || ' ' || label || ' (' || meet || ', Calgary time)'
            || ' at ' || coalesce(spot, 'the safe spot you chose') || '.' || chr(10) || chr(10)
            || 'Meet in public, check the item before paying, and never pay in advance. If plans change, cancel the trade on the site.',
          '/');
      end loop;
    end loop;
  elsif new.status in ('cancelled', 'completed', 'no_show') and old.status is distinct from new.status then
    update notify.outbox set status = 'skipped', reason = 'trade ' || new.status
    where kind = 'trade_reminder' and ref = new.id and status = 'pending';
  end if;
  return new;
end
$$;

create trigger notify_trade after update of status on market.trades
for each row execute function notify.on_trade();

-- ---------------------------------------------------------------------------------------------
-- Resident settings

create or replace function public.notify_prefs()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then raise exception 'sign in first' using errcode = '42501'; end if;
  return (select jsonb_object_agg(k, notify.enabled(uid, k)) from unnest(notify.kinds()) k)
    || jsonb_build_object('daily_cap', notify.daily_cap());
end
$$;

create or replace function public.notify_set(kind text, enabled boolean)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  uid uuid := auth.uid();
begin
  if uid is null then raise exception 'sign in first' using errcode = '42501'; end if;
  if not (notify_set.kind = any (notify.kinds())) or notify_set.enabled is null then raise exception 'unknown notification' using errcode = '22023'; end if;
  insert into notify.prefs (user_id, kind, enabled) values (uid, notify_set.kind, notify_set.enabled)
  on conflict (user_id, kind) do update set enabled = excluded.enabled;
  -- Turning a kind off also drops what is already queued.
  if not notify_set.enabled then
    update notify.outbox o set status = 'skipped', reason = 'turned off'
    where o.user_id = uid and o.kind = notify_set.kind and o.status = 'pending';
  end if;
  return public.notify_prefs();
end
$$;

-- ---------------------------------------------------------------------------------------------
-- The sender (service role only): claim due emails, then report each result.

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
    -- Stale: a reminder more than 2 hours late is no longer useful.
    if o.kind = 'trade_reminder' and o.send_after < now() - interval '2 hours' then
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
    out := out || jsonb_build_array(jsonb_build_object('id', o.id, 'to', email, 'subject', o.subject, 'body', o.body, 'link', o.link, 'kind', o.kind));
  end loop;
  return out;
end
$$;

create or replace function public.notify_done(outbox_id uuid, ok boolean, error text default null)
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  update notify.outbox set
    status = case when ok then 'sent' when attempts >= 3 then 'failed' else 'pending' end,
    sent_day = case when ok then sent_day end,
    reason = case when ok then null else left(error, 300) end,
    -- Retry a failed send a little later.
    send_after = case when ok then send_after else now() + interval '10 minutes' end
  where id = outbox_id and status = 'sending'
$$;

revoke all on function notify.kinds() from public;
revoke all on function notify.daily_cap() from public;
revoke all on function notify.enabled(uuid, text) from public;
revoke all on function notify.enqueue(uuid, text, uuid, timestamptz, text, text, text) from public;
revoke all on function notify.on_guestbook() from public;
revoke all on function notify.on_trade() from public;
revoke all on function public.notify_prefs() from public;
revoke all on function public.notify_set(text, boolean) from public;
revoke all on function public.notify_claim(integer) from public;
revoke all on function public.notify_done(uuid, boolean, text) from public;
grant execute on function public.notify_prefs() to authenticated;
grant execute on function public.notify_set(text, boolean) to authenticated;
grant execute on function public.notify_claim(integer) to service_role;
grant execute on function public.notify_done(uuid, boolean, text) to service_role;
