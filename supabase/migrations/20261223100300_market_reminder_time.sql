-- Module: market — three-step flow with a reminder time (requirement.md v2.20 §13.3).
--   * The appointment with an OK step becomes an optional reminder time: only for the chat the listing is
--     reserved for, set by either side, OK'd at once (reminders to both), changed or removed by either side.
--   * Removing the time removes only the time (v2.19's release-on-cancel is withdrawn); opening the listing
--     again (giver) or "I can't make it" (receiver) also removes the time.
--   * The app's "Reserve this for <name>?" question goes (reserving is the deal bar's main button).

drop function if exists public.market_ok_appointment(uuid);


create or replace function market.trade_unread(t market.trades, p_viewer uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  with v as (
    select case when t.owner_id = p_viewer then t.owner_read_at else t.other_read_at end as read_at,
           market.giver(t) = p_viewer as i_give,
           l
    from market.listings l where l.id = t.listing_id
  )
  -- coalesce: a comparison with a missing time is unknown, and unknown is not news.
  select coalesce(
    exists (select 1 from market.messages m where m.trade_id = t.id and m.sender_id is distinct from p_viewer and m.created_at > v.read_at)
    or (t.status = 'proposed' and t.owner_id = p_viewer and t.created_at > v.read_at)
    or (t.status = 'proposed' and t.appt_proposed_at > v.read_at and t.appt_by is distinct from p_viewer)
    or (t.appt_cancelled_at > v.read_at and t.appt_cancelled_by is distinct from p_viewer)
    or (t.status = 'cancelled' and t.ended_at > v.read_at and t.ended_by is distinct from p_viewer and t.end_reason <> 'blocked')
    or (t.released_at > v.read_at and t.released_by is distinct from p_viewer)
    or ((v.l).reserved_trade_id = t.id and (v.l).reserved_at > v.read_at and not v.i_give)
    or ((v.l).done_trade_id = t.id and (v.l).done_at > v.read_at and not v.i_give)
    or (t.status = 'proposed' and v.i_give and (v.l).reserved_trade_id = t.id and t.appt_ok_at is not null
        and t.meet_at <= now() and t.meet_at > v.read_at)
    or (t.picked_up_at > v.read_at and v.i_give)
    or (t.pickup_note is not null and t.pickup_note_at > v.read_at and not v.i_give)
    or (t.not_me_at > v.read_at and v.i_give), false)
  from v
$$;

create or replace function market.trade_json(t market.trades, p_viewer uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with f as (
    select l,
           market.giver(t) as giver,
           case when t.owner_id = p_viewer then t.other_id else t.owner_id end as them,
           (select r from market.reviews r where r.trade_id = t.id and r.author_id = p_viewer) as mine,
           (select r from market.reviews r where r.trade_id = t.id and r.author_id is distinct from p_viewer) as theirs
    from market.listings l where l.id = t.listing_id
  ),
  g as (
    select f.*,
      f.giver = p_viewer as i_give,
      coalesce((f.l).reserved_trade_id = t.id, false) as reserved_me,
      ((f.l).reserved_trade_id is not null and (f.l).reserved_trade_id <> t.id) as reserved_other,
      coalesce((f.l).done_trade_id = t.id, false) as done_me,
      ((f.l).done_at is not null and (f.l).done_trade_id is distinct from t.id) as done_other,
      (t.appt_ok_at is not null and t.meet_at is not null) as appt_ok,
      (t.meet_at is not null and t.meet_at <= now()) as meet_passed,
      ((f.mine).author_id is not null) as i_reviewed,
      ((f.theirs).author_id is not null) as they_reviewed
    from f
  ),
  h as (
    select g.*,
      ((g.l).kind = 'looking' or (g.l).handover in ('home', 'either')) as home_ok,
      -- The address shows to both while reserved for this chat (48 hours from sending), and for 24 hours after Done.
      (t.pickup_note is not null
        and t.pickup_note_at > coalesce(case when g.done_me then (g.l).done_at end, now()) - interval '48 hours'
        and (g.reserved_me and t.status = 'proposed' or g.done_me and (g.l).done_at > now() - interval '24 hours')) as note_visible,
      (g.done_me and (g.i_reviewed and g.they_reviewed or (g.l).done_at < now() - interval '7 days')) as revealed,
      (t.status = 'proposed' and (g.l).status = 'open' and (g.l).done_at is null and (g.l).removed_at is null) as open_chat
    from g
  ),
  k as (
    select h.*,
      null::boolean as unused
    from h
  )
  select jsonb_build_object(
    'id', t.id,
    'listing_id', t.listing_id,
    'listing_title', (k.l).title,
    'listing_kind', (k.l).kind,
    'listing_price_cents', (k.l).price_cents,
    'listing_handover', (k.l).handover,
    'listing_pay_cash', (k.l).kind = 'sell' and (k.l).pay_cash,
    'listing_pay_etransfer', (k.l).kind = 'sell' and (k.l).pay_etransfer,
    'listing_under_review', (k.l).hidden_at is not null,
    'listing_state', case
      when (k.l).removed_at is not null then 'removed'
      when k.done_me then 'done_me'
      when k.done_other then 'done_other'
      when (k.l).status = 'closed' then 'closed'
      when k.reserved_me then 'reserved_me'
      when k.reserved_other then 'reserved_other'
      else 'open' end,
    -- Only the giver learns who the listing is reserved for; others just see "Reserved".
    'reserved_with_name', case when k.reserved_other and k.i_give then
      (select accounts.display_name_of(market.receiver(x)) from market.trades x where x.id = (k.l).reserved_trade_id) end,
    'done_outside', (k.l).done_outside,
    'role', case when t.owner_id = p_viewer then 'owner' else 'other' end,
    'i_give', k.i_give,
    'with_name', accounts.display_name_of(k.them),
    'with_left', k.them is null,
    'with_trust', market.trust_json(k.them),
    'with_reply_bucket', market.reply_bucket(k.them),
    'status', case t.status when 'proposed' then 'live' when 'completed' then 'done' else 'ended' end,
    'end_reason', t.end_reason,
    'ended_by_me', t.ended_by is not distinct from p_viewer and t.ended_by is not null,
    'ended_by_them', t.ended_by is not distinct from k.them and t.ended_by is not null,
    'ended_local', case when t.ended_at is not null then to_char(t.ended_at at time zone 'America/Edmonton', 'Dy Mon FMDD, FMHH12:MI AM') end
  ) || jsonb_build_object(
    -- (split in two: jsonb_build_object takes at most 100 arguments)
    'appointment', case when t.appt_proposed_at is null or t.meet_at is null then null else jsonb_build_object(
      'by_me', t.appt_by is not distinct from p_viewer,
      'ok', k.appt_ok,
      'pickup_kind', t.pickup_kind,
      'place', t.place,
      'meet_local', to_char(t.meet_at at time zone 'America/Edmonton', 'Dy Mon FMDD, FMHH12:MI AM'),
      'meet_day', common.calgary_day(t.meet_at),
      'passed', k.meet_passed,
      'expired', not k.appt_ok and k.meet_passed) end,
    'appt_cancelled_by_them', t.appt_cancelled_at is not null and t.appt_cancelled_by is not distinct from k.them and t.appt_proposed_at is null,
    'released_by_them', t.released_at is not null and t.released_by is not distinct from k.them and not k.reserved_me,
    'home_allowed', k.home_ok,
    'meet_allowed', (k.l).kind = 'looking' or (k.l).handover in ('meet', 'either'),
    'pickup_note', case when k.note_visible then t.pickup_note end,
    'address_sent', k.i_give and k.note_visible,
    'address_until_local', case when k.note_visible and t.status = 'proposed' then
      to_char((t.pickup_note_at + interval '48 hours') at time zone 'America/Edmonton', 'Dy Mon FMDD, FMHH12:MI AM') end,
    'can_share_address', k.open_chat and k.i_give and k.reserved_me and k.home_ok and k.them is not null,
    'picked_up', t.picked_up_at is not null,
    'prompt', case
      when not k.open_chat or not k.i_give then null
      when k.reserved_me and k.appt_ok and k.meet_passed then 'after_meet'
      when k.reserved_me and t.picked_up_at is not null then 'picked_up'
      when k.reserved_me and (k.l).reserved_at < now() - interval '7 days' and (k.l).reserve_checked_at is null
           and not (k.appt_ok and not k.meet_passed) then 'still_reserved'
    end,
    'can_propose', k.open_chat and k.reserved_me and (k.l).hidden_at is null and k.them is not null,
    'can_reserve', k.open_chat and k.i_give and (k.l).reserved_trade_id is null and (k.l).hidden_at is null and k.them is not null,
    'can_release', k.open_chat and k.reserved_me,
    'can_complete', k.open_chat and k.i_give and k.them is not null,
    'can_not_me', k.done_me and not k.i_give and t.not_me_at is null and (k.l).done_at > now() - interval '7 days',
    'my_review', case when not k.i_reviewed then null when (k.mine).good then 'good' else 'problem' end,
    'my_note', case when k.i_reviewed then nullif((k.mine).note, '') end,
    'they_reviewed', k.they_reviewed,
    'reviews_revealed', k.revealed,
    'their_review', case when k.revealed and k.they_reviewed then case when (k.theirs).good then 'good' else 'problem' end end,
    -- A 😕 note goes to the operator only, never to the person it is about.
    'their_note', case when k.revealed and k.they_reviewed and (k.theirs).good then nullif((k.theirs).note, '') end,
    'can_review', k.done_me and t.not_me_at is null and not k.i_reviewed and k.them is not null
      and (k.l).done_at > now() - interval '30 days',
    'review_until_local', case when k.done_me then to_char(((k.l).done_at + interval '30 days') at time zone 'America/Edmonton', 'Dy Mon FMDD') end,
    'i_reported_no_show', exists (select 1 from market.no_shows n where n.trade_id = t.id and n.reporter_id = p_viewer),
    'can_report_no_show', k.appt_ok and k.meet_passed and t.meet_at > now() - interval '30 days' and k.them is not null
      and not exists (select 1 from market.no_shows n where n.trade_id = t.id and n.reporter_id = p_viewer),
    'watching', exists (select 1 from market.watchers w where w.listing_id = t.listing_id and w.user_id = p_viewer),
    -- A changed appointment starts from its own time while it is ahead; otherwise the server's suggestion.
    'suggest_day', to_char(case when t.meet_at > now() then t.meet_at at time zone 'America/Edmonton' else market.suggest_meet() end, 'YYYY-MM-DD'),
    'suggest_time', to_char(case when t.meet_at > now() then t.meet_at at time zone 'America/Edmonton' else market.suggest_meet() end, 'HH24:MI'),
    'message_count', (select count(*) from market.messages m where m.trade_id = t.id),
    'last_message', (select m.body from market.messages m where m.trade_id = t.id order by m.created_at desc, m.id desc limit 1),
    'unread', market.trade_unread(t, p_viewer)
  )
  from k
$$;

-- Set or change the reminder time of the reserved chat (either side).
create or replace function public.market_propose_appointment(trade_id uuid, pickup_kind text, place text default null,
                                                             meet_local timestamp default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := market.require_trader();
  t market.trades := market.live_chat(trade_id, uid);
  r record;
  l market.listings;
  v_meet timestamptz := meet_local at time zone 'America/Edmonton';
  v_place text := case when pickup_kind = 'meet' then nullif(btrim(regexp_replace(coalesce(place, ''), '\s+', ' ', 'g')), '') end;
begin
  select * into r from market.rules();
  select * into l from market.listings q where q.id = t.listing_id;
  if l.status <> 'open' or l.removed_at is not null or l.hidden_at is not null or l.done_at is not null then
    raise exception 'this listing is not open for new appointments' using errcode = '22023';
  end if;
  if l.reserved_trade_id is distinct from t.id then
    raise exception 'reserve the listing for this chat first' using errcode = '22023';
  end if;
  if t.other_id is null then raise exception 'this neighbour left' using errcode = '22023'; end if;
  if pickup_kind is null or pickup_kind not in ('home', 'meet') then
    raise exception 'choose home or meet' using errcode = '22023';
  end if;
  if pickup_kind = 'home' then
    if not (l.kind = 'looking' or l.handover in ('home', 'either')) then
      raise exception 'this listing is for meeting somewhere else' using errcode = '22023';
    end if;
  else
    if not (l.kind = 'looking' or l.handover in ('meet', 'either')) then
      raise exception 'this listing is for pickup at the giver''s place' using errcode = '22023';
    end if;
    if v_place is null or char_length(v_place) not between 2 and 80 then
      raise exception 'a place is 2 to 80 characters' using errcode = '22023';
    end if;
  end if;
  if v_meet is null or v_meet <= now() then
    raise exception 'that time has already passed — pick a later time' using errcode = '22023';
  end if;
  if v_meet > now() + make_interval(days => r.meet_within_days) then
    raise exception 'choose a time within the next 30 days' using errcode = '22023';
  end if;
  -- No OK step (v2.20): the time counts at once. The pickup address belongs to the reservation, so a new
  -- time or place keeps it.
  update market.trades
     set appt_by = uid,
         appt_proposed_at = clock_timestamp(),
         appt_ok_at = clock_timestamp(),
         appt_cancelled_by = null,
         appt_cancelled_at = null,
         pickup_kind = market_propose_appointment.pickup_kind,
         place = v_place,
         meet_at = v_meet
   where id = t.id;
  t := market.touch(t.id, uid);
  return market.trade_json(t, uid);
end
$$;

-- Remove the reminder time (either side); the reservation and the address stay. The other side is told
-- (deal bar, and one email for a time still ahead).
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
begin
  if t.appt_proposed_at is null then raise exception 'there is no reminder time to remove' using errcode = '22023'; end if;
  update market.trades
     set appt_by = null, appt_proposed_at = null, appt_ok_at = null, meet_at = null, place = null,
         appt_cancelled_by = uid, appt_cancelled_at = clock_timestamp()
   where id = t.id;
  t := market.touch(t.id, uid);
  return market.trade_json(t, uid);
end
$$;

create or replace function public.market_release(trade_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := market.require_party();
  t market.trades := market.live_chat(trade_id, uid);
begin
  if not exists (select 1 from market.listings l where l.id = t.listing_id and l.reserved_trade_id = t.id) then
    raise exception 'this listing is not reserved for this chat' using errcode = '22023';
  end if;
  perform market.release_listing(t.listing_id);
  -- The reminder time belongs to the reservation: it goes too (one update, so the email trigger sees both).
  update market.trades
     set released_by = uid, released_at = clock_timestamp(),
         appt_by = null, appt_proposed_at = null, appt_ok_at = null, meet_at = null, place = null,
         appt_cancelled_by = case when appt_proposed_at is not null then uid else appt_cancelled_by end,
         appt_cancelled_at = case when appt_proposed_at is not null then clock_timestamp() else appt_cancelled_at end
   where id = t.id;
  t := market.touch(t.id, uid);
  return market.trade_json(t, uid);
end
$$;

revoke all on function public.market_propose_appointment(uuid, text, text, timestamp) from public;
grant execute on function public.market_propose_appointment(uuid, text, text, timestamp) to authenticated;
revoke all on function public.market_cancel_appointment(uuid) from public;
grant execute on function public.market_cancel_appointment(uuid) to authenticated;

