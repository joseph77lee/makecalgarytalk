-- Module: market — cancelling the appointment of a reserved chat also opens the listing again
-- (requirement.md v2.19 §13.3). Either side may cancel; the reservation is released (which removes the
-- pickup address and "picked up") and the other side is told in the chat and, for an OK'd appointment
-- still ahead, by one email that says the listing is open again. Changing the appointment keeps both.

create or replace function public.market_cancel_appointment(trade_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := market.require_party();
  t market.trades := market.live_chat(trade_id, uid);
  v_reserved boolean;
begin
  if t.appt_proposed_at is null then raise exception 'there is no appointment to cancel' using errcode = '22023'; end if;
  v_reserved := exists (select 1 from market.listings l where l.id = t.listing_id and l.reserved_trade_id = t.id);
  if v_reserved then
    perform market.release_listing(t.listing_id);
  end if;
  -- One update, so the email trigger sees the cancel and the release together.
  update market.trades
     set appt_by = null, appt_proposed_at = null, appt_ok_at = null, meet_at = null, place = null,
         appt_cancelled_by = uid, appt_cancelled_at = clock_timestamp(),
         released_by = case when v_reserved then uid else released_by end,
         released_at = case when v_reserved then clock_timestamp() else released_at end
   where id = t.id;
  t := market.touch(t.id, uid);
  return market.trade_json(t, uid);
end
$$;

create or replace function notify.on_trade()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  place text;
  title text;
  meet text;
  u uuid;
  w uuid;
  t timestamptz;
  label text;
  who text;
  giver uuid;
  why text;
  released boolean := new.released_at is not null and new.released_at is distinct from old.released_at;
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
          || case when new.status = 'proposed' and released and u is not distinct from market.giver(new)
                  then 'Your listing is open again for other neighbours. '
                when new.status = 'proposed' and released then 'It is no longer reserved for you. ' else '' end
          || case when new.status = 'cancelled' or released then 'Any pickup address was removed. ' else '' end
          || 'See the trade chat for details.',
        '/');
    end loop;
  end if;

  -- A newly OK'd appointment (or a new time): reminders to both.
  if is_ok and (not was_ok or old.meet_at is distinct from new.meet_at) then
    meet := to_char(new.meet_at at time zone 'America/Edmonton', 'Dy Mon FMDD at FMHH12:MI AM');
    place := new.place;
    giver := market.giver(new);
    foreach u in array array[new.owner_id, new.other_id] loop
      continue when u is null;
      w := case when u = new.owner_id then new.other_id else new.owner_id end;
      who := coalesce(accounts.display_name_of(w), 'your neighbour');
      why := case
        when new.pickup_kind = 'home' and u = giver then
          ' at your place.' || chr(10) || chr(10)
          -- Written when the time is OK'd, so it cannot know whether the address is sent by then.
          || 'If you have not sent your address yet, reserve the item for ' || who || ' and send it in the trade chat'
          || ' (it is removed 48 hours after you send it).'
        when new.pickup_kind = 'home' then
          ' at ' || who || '''s place (the address is in the trade chat once ' || who || ' sends it).' || chr(10) || chr(10)
          || 'Check the item and pay once you have it, as you agreed in the chat. Never pay in advance.'
        else
          coalesce(' at ' || place, '') || '.' || chr(10) || chr(10)
          || 'Check the item and pay once you have it, as you agreed in the chat. Never pay in advance.'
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
