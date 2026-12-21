-- Module: notify — trade reminders for the two-sided workflow (requirement §13.3).
-- The two-sided flow sets status = 'confirmed' when the buyer accepts the deal (no meeting time yet);
-- the meeting time is proposed and confirmed later without touching status. The old trigger only fired
-- on `update of status`, so reminders were never queued in that flow. Now:
--   * reminders are queued once a meeting is agreed: confirmed, a time is set, and the time is not
--     merely proposed (a proposed time needs the buyer's pickup confirmation first);
--   * pending reminders are skipped when the meeting time changes, the agreement is withdrawn
--     (other place/time requested or re-proposed), or the trade ends (cancelled, completed, no-show).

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
  was_agreed boolean := old.status = 'confirmed' and old.meet_at is not null
    and not (old.pickup_proposed_at is not null and old.pickup_confirmed_at is null);
  is_agreed boolean := new.status = 'confirmed' and new.meet_at is not null
    and not (new.pickup_proposed_at is not null and new.pickup_confirmed_at is null);
begin
  if new.status in ('cancelled', 'completed', 'no_show') then
    if old.status is distinct from new.status then
      update notify.outbox set status = 'skipped', reason = 'trade ' || new.status
      where kind = 'trade_reminder' and ref = new.id and status = 'pending';
    end if;
    return new;
  end if;

  -- Agreement withdrawn or meeting time moved: drop reminders for the old time.
  if was_agreed and (not is_agreed or old.meet_at is distinct from new.meet_at) then
    update notify.outbox set status = 'skipped', reason = 'meeting changed'
    where kind = 'trade_reminder' and ref = new.id and status = 'pending';
  end if;

  if is_agreed and (not was_agreed or old.meet_at is distinct from new.meet_at) then
    meet := to_char(new.meet_at at time zone 'America/Edmonton', 'Dy Mon FMDD at FMHH12:MI AM');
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
            || case when spot is not null then ' at ' || spot else ' (see your trade chat for pickup details)' end || '.' || chr(10) || chr(10)
            || 'Check the item before paying, and never pay in advance. If plans change, cancel the trade on the site.',
          '/');
      end loop;
    end loop;
    -- A re-agreed time that matches an earlier skipped row is revived (enqueue ignores the conflict).
    update notify.outbox set status = 'pending', reason = null
    where kind = 'trade_reminder' and ref = new.id and status = 'skipped' and reason = 'meeting changed'
      and send_after in (new.meet_at - interval '1 day', new.meet_at - interval '1 hour') and send_after > now();
  end if;
  return new;
end
$$;
revoke all on function notify.on_trade() from public;

drop trigger if exists notify_trade on market.trades;
create trigger notify_trade after update of status, meet_at, pickup_proposed_at, pickup_confirmed_at on market.trades
for each row execute function notify.on_trade();
