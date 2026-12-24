-- Module: notify — trade emails for the Karrot-style flow (requirement.md v2.17 §13.3, §14).
--   * Appointment reminders (day before, hour before) to both sides once an appointment is OK'd.
--   * One "appointment cancelled" email to the other side when an OK'd appointment still ahead is cancelled,
--     or its chat ends (ended, listing closed, sold to someone else, removed). Not for blocks or quiet chats.
--   * No after-meeting check-ins any more (the app asks the giver in the chat, never by email).
--   * A chat deleted with its listing (an owner deleted their account) drops what was queued for it.

drop trigger if exists notify_trade_answer on market.reviews;
drop function if exists notify.on_trade_answer();
drop function if exists notify.checkin_times(timestamptz);

update notify.outbox set status = 'skipped', reason = 'check-ins removed'
 where kind = 'trade_checkin' and status = 'pending';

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
  giver uuid;
  why text;
  was_ok boolean := old.status = 'proposed' and old.appt_ok_at is not null and old.meet_at is not null;
  is_ok boolean := new.status = 'proposed' and new.appt_ok_at is not null and new.meet_at is not null;
begin
  select l.title into title from market.listings l where l.id = new.listing_id;

  -- Anything that ends an OK'd appointment drops what was queued for it.
  if was_ok and (not is_ok or old.meet_at is distinct from new.meet_at) then
    update notify.outbox set status = 'skipped',
           reason = case when new.status <> 'proposed' then 'trade ' || new.status else 'meeting changed' end
     where kind = 'trade_reminder' and ref = new.id and status = 'pending';
  end if;

  -- An OK'd appointment still ahead is off: tell the other side at once so nobody goes for nothing.
  if was_ok and not is_ok and old.meet_at > now()
     and (new.status = 'cancelled' and coalesce(new.end_reason, '') not in ('blocked', 'quiet', 'left')
          or (new.status = 'proposed' and new.appt_proposed_at is null and new.appt_cancelled_by is not null)) then
    meet := to_char(old.meet_at at time zone 'America/Edmonton', 'Dy Mon FMDD at FMHH12:MI AM');
    who := case
      when new.status = 'cancelled' and new.end_reason = 'removed' then 'The MakeCalgaryTalk team removed the listing, so'
      when new.status = 'cancelled' and new.end_reason = 'sold_elsewhere' then 'The item went to another neighbour, so'
      when new.status = 'cancelled' and new.end_reason = 'listing_closed' then
        coalesce(accounts.display_name_of(new.ended_by), 'Your neighbour') || ' closed the listing, so'
      when new.status = 'cancelled' then coalesce(accounts.display_name_of(new.ended_by), 'Your neighbour') || ' ended the chat, so'
      else coalesce(accounts.display_name_of(new.appt_cancelled_by), 'Your neighbour') || ' cancelled, so'
    end;
    foreach u in array array[new.owner_id, new.other_id] loop
      continue when u is null or u is not distinct from coalesce(new.appt_cancelled_by, new.ended_by);
      continue when new.status = 'proposed' and u is not distinct from new.appt_cancelled_by;
      -- The giver who marked it done with someone else knows already.
      continue when new.status = 'cancelled' and new.end_reason = 'sold_elsewhere' and u is not distinct from market.giver(new);
      -- clock_timestamp(): two cancellations of one chat are two emails (send_after is part of the key).
      perform notify.enqueue(u, 'trade_cancelled', new.id, clock_timestamp(),
        'Meeting cancelled — ' || coalesce(title, 'your trade'),
        who || ' your meeting (' || meet || ', Calgary time) is off. You do not need to go.' || chr(10) || chr(10)
          || 'Any pickup address was removed. See the trade chat for details.',
        '/');
    end loop;
  end if;

  -- A newly OK'd appointment (or a new time): reminders to both.
  if is_ok and (not was_ok or old.meet_at is distinct from new.meet_at) then
    meet := to_char(new.meet_at at time zone 'America/Edmonton', 'Dy Mon FMDD at FMHH12:MI AM');
    select s.name || ', ' || s.address into spot from market.spots s where s.id = new.spot_id;
    giver := market.giver(new);
    foreach u in array array[new.owner_id, new.other_id] loop
      continue when u is null;
      w := case when u = new.owner_id then new.other_id else new.owner_id end;
      who := coalesce(accounts.display_name_of(w), 'your neighbour');
      why := case
        when new.pickup_kind = 'porch' and u = giver then
          ' at your front door.' || chr(10) || chr(10)
          || 'If you have not shared the one-time pickup address yet, share it in the trade chat. Leave the item out before the time.'
        when new.pickup_kind = 'porch' then
          ' at ' || who || '''s front door (the address is in the trade chat).' || chr(10) || chr(10)
          || 'Pay once you have the item: leave the cash where ' || who || ' asks, or send the e-Transfer after you pick it up.'
        else
          coalesce(' at ' || spot, '') || '.' || chr(10) || chr(10)
          || 'Check the item before paying, and never pay in advance.'
      end;
      foreach t in array array[new.meet_at - interval '1 day', new.meet_at - interval '1 hour'] loop
        continue when t <= now();
        label := case when t = new.meet_at - interval '1 hour' then 'in one hour' else 'tomorrow' end;
        perform notify.enqueue(u, 'trade_reminder', new.id, t,
          'Reminder: trade ' || label || ' — ' || coalesce(title, 'your trade'),
          'Your trade with ' || who || ' is ' || label || ' (' || meet || ', Calgary time)' || why || chr(10) || chr(10)
            || 'If plans change, cancel the appointment in the trade chat.',
          '/');
      end loop;
    end loop;
    -- A re-agreed time that matches an earlier skipped row is revived (enqueue ignores the conflict).
    update notify.outbox set status = 'pending', reason = null
     where ref = new.id and kind = 'trade_reminder' and status = 'skipped' and reason = 'meeting changed' and send_after > now()
       and send_after in (new.meet_at - interval '1 day', new.meet_at - interval '1 hour');
  end if;
  return new;
end
$$;
revoke all on function notify.on_trade() from public;

drop trigger if exists notify_trade on market.trades;
create trigger notify_trade after update of status, meet_at, appt_ok_at, appt_proposed_at on market.trades
for each row execute function notify.on_trade();

-- A chat deleted with its listing: nothing queued for it goes out.
create or replace function notify.on_trade_gone()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update notify.outbox set status = 'skipped', reason = 'trade deleted'
   where ref = old.id and kind in ('trade_reminder', 'trade_cancelled') and status = 'pending';
  return null;
end
$$;
revoke all on function notify.on_trade_gone() from public;

drop trigger if exists notify_trade_gone on market.trades;
create trigger notify_trade_gone after delete on market.trades
for each row execute function notify.on_trade_gone();
