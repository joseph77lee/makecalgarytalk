-- Module: notify — trade emails for the three-step flow (requirement.md v2.13 §13.3, §14).
--   * Meeting reminders (day before, hour before) once a Deal & meet card is agreed.
--   * At most two after-meeting check-ins per trade and resident ("How did the trade go?"): one hour after
--     the meeting time and at 10 a.m. Calgary time the next day. A resident's check-ins stop once they
--     answer; everyone's stop when the trade is cancelled, ends in a no-show or the meeting changes.
--   * Check-ins (outbox kind `trade_checkin`) follow the resident's "trade reminders" setting and the
--     daily email limit (3).

create or replace function notify.pref_kind(p_kind text)
returns text
language sql
immutable
set search_path = ''
as $$ select case when p_kind in ('trade_checkin', 'trade_cancelled') then 'trade_reminder' else p_kind end $$;
revoke all on function notify.pref_kind(text) from public;

create or replace function notify.enabled(p_user uuid, p_kind text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$ select coalesce((select p.enabled from notify.prefs p where p.user_id = p_user and p.kind = notify.pref_kind(p_kind)), true) $$;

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
  -- Turning a kind off also drops what is already queued (trade reminders include the check-ins).
  if not notify_set.enabled then
    update notify.outbox o set status = 'skipped', reason = 'turned off'
    where o.user_id = uid and notify.pref_kind(o.kind) = notify_set.kind and o.status = 'pending';
  end if;
  return public.notify_prefs();
end
$$;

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
    out := out || jsonb_build_array(jsonb_build_object('id', o.id, 'to', email, 'subject', o.subject, 'body', o.body, 'link', o.link, 'kind', o.kind));
  end loop;
  return out;
end
$$;

-- When the after-meeting check-ins go out for a meeting time.
create or replace function notify.checkin_times(p_meet timestamptz)
returns timestamptz[]
language sql
stable
set search_path = ''
as $$
  select array[p_meet + interval '1 hour',
               ((common.calgary_day(p_meet) + 1) + time '10:00') at time zone 'America/Edmonton']
$$;
revoke all on function notify.checkin_times(timestamptz) from public;

create or replace function notify.on_trade()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  spot text;
  title text;
  meet text;
  u uuid;
  w uuid;
  t timestamptz;
  label text;
  who text;
  was_agreed boolean := old.status = 'confirmed' and old.deal_agreed_at is not null and old.meet_at is not null;
  is_agreed boolean := new.status = 'confirmed' and new.deal_agreed_at is not null and new.meet_at is not null;
begin
  if new.status in ('cancelled', 'no_show') then
    if old.status is distinct from new.status then
      update notify.outbox set status = 'skipped', reason = 'trade ' || new.status
      where kind in ('trade_reminder', 'trade_checkin') and ref = new.id and status = 'pending';
      -- An agreed meeting cancelled by one side: tell the other side at once so nobody goes for nothing (v2.15).
      if new.status = 'cancelled' and was_agreed and new.cancelled_by is not null and old.meet_at > now() then
        w := case when new.cancelled_by = new.owner_id then new.other_id else new.owner_id end;
        who := coalesce(accounts.display_name_of(new.cancelled_by), 'Your neighbour');
        select l.title into title from market.listings l where l.id = new.listing_id;
        meet := to_char(old.meet_at at time zone 'America/Edmonton', 'Dy Mon FMDD at FMHH12:MI AM');
        perform notify.enqueue(w, 'trade_cancelled', new.id, now(),
          'Trade cancelled — ' || coalesce(title, 'your trade'),
          who || ' cancelled your meeting (' || meet || ', Calgary time). You do not need to go.' || chr(10) || chr(10)
            || 'Any pickup address was removed. See the trade chat for details.',
          '/');
      end if;
    end if;
    return new;
  end if;
  -- Closed by a first answer or by time: the meeting is over; the other side's check-ins stay.
  if new.status = 'completed' then
    if old.status is distinct from new.status then
      update notify.outbox set status = 'skipped', reason = 'trade completed'
      where kind = 'trade_reminder' and ref = new.id and status = 'pending';
    end if;
    return new;
  end if;
  -- Reopened after an undo or an objection: nothing new to send.
  if old.status = 'completed' then
    return new;
  end if;

  -- Agreement replaced by a new card or the meeting time moved: drop what was queued for the old time.
  if was_agreed and (not is_agreed or old.meet_at is distinct from new.meet_at) then
    update notify.outbox set status = 'skipped', reason = 'meeting changed'
    where kind in ('trade_reminder', 'trade_checkin') and ref = new.id and status = 'pending';
  end if;

  if is_agreed and (not was_agreed or old.meet_at is distinct from new.meet_at) then
    meet := to_char(new.meet_at at time zone 'America/Edmonton', 'Dy Mon FMDD at FMHH12:MI AM');
    select s.name || ', ' || s.address into spot from market.spots s where s.id = new.spot_id;
    select l.title into title from market.listings l where l.id = new.listing_id;
    foreach u in array array[new.owner_id, new.other_id] loop
      w := case when u = new.owner_id then new.other_id else new.owner_id end;
      who := coalesce(accounts.display_name_of(w), 'your neighbour');
      foreach t in array array[new.meet_at - interval '1 day', new.meet_at - interval '1 hour'] loop
        continue when t <= now();
        label := case when t = new.meet_at - interval '1 hour' then 'in one hour' else 'tomorrow' end;
        perform notify.enqueue(u, 'trade_reminder', new.id, t,
          'Reminder: trade ' || label || ' — ' || coalesce(title, 'your trade'),
          'You are meeting ' || who || ' ' || label || ' (' || meet || ', Calgary time)'
            || case when spot is not null then ' at ' || spot else ' (see your trade chat for pickup details)' end || '.' || chr(10) || chr(10)
            || 'Check the item before paying, and never pay in advance. If plans change, cancel the trade on the site.',
          '/');
      end loop;
      foreach t in array notify.checkin_times(new.meet_at) loop
        continue when t <= now();
        perform notify.enqueue(u, 'trade_checkin', new.id, t,
          'How did the trade go? — ' || coalesce(title, 'your trade'),
          'Did you meet ' || who || ' (' || meet || ', Calgary time)? Answer in one tap on the site: '
            || 'Went well, Had a problem, or Didn''t meet.' || chr(10) || chr(10)
            || 'When you both confirm, the trade counts for your trust and you can each earn Materials.',
          '/');
      end loop;
    end loop;
    -- A re-agreed time that matches an earlier skipped row is revived (enqueue ignores the conflict).
    update notify.outbox set status = 'pending', reason = null
    where ref = new.id and status = 'skipped' and reason = 'meeting changed' and send_after > now()
      and ((kind = 'trade_reminder' and send_after in (new.meet_at - interval '1 day', new.meet_at - interval '1 hour'))
           or (kind = 'trade_checkin' and send_after = any (notify.checkin_times(new.meet_at))));
  end if;
  return new;
end
$$;
revoke all on function notify.on_trade() from public;

drop trigger if exists notify_trade on market.trades;
create trigger notify_trade after update of status, meet_at, deal_agreed_at on market.trades
for each row execute function notify.on_trade();

-- Once a resident answers the after-meeting question, their check-ins for that trade stop.
create or replace function notify.on_trade_answer()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update notify.outbox set status = 'skipped', reason = 'answered'
  where kind = 'trade_checkin' and ref = new.trade_id and user_id = new.author_id and status = 'pending';
  return null;
end
$$;
revoke all on function notify.on_trade_answer() from public;

drop trigger if exists notify_trade_answer on market.reviews;
create trigger notify_trade_answer after insert on market.reviews
for each row execute function notify.on_trade_answer();
