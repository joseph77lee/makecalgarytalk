-- Module: market — handover and pickup address rework (requirement.md v2.18 §13.3).
--   * A listing ticks pickup at the giver's place ('home') and/or meeting somewhere else ('meet') —
--     stored as handover home / meet / either — and, for sale listings, the payment accepted (cash, e-Transfer).
--   * No safe-spot list any more: the preferred spot, market.spots and its calls are gone. An appointment's
--     place is "<giver>'s place" (pickup_kind 'home') or a typed place (pickup_kind 'meet', 2–80 characters).
--   * The pickup address: only the giver sends it, only after reserving for that chat, shown at once (no
--     1-hour lock), removed 48 hours after sending unless done (24 hours after Done), kept when the
--     appointment changes.

drop function if exists public.market_create_listing(uuid, text, text, text, integer, text, text);
drop function if exists public.market_propose_appointment(uuid, text, text, timestamp);
drop function if exists public.market_share_pickup_address(uuid, text, text);
drop function if exists public.market_my_spots();
drop function if exists public.market_spots();
drop function if exists market.spots_near(text, integer);
drop function if exists market.spot_json(text);

-- ---------------------------------------------------------------------------------------------
-- Schema

alter table market.listings drop constraint if exists listings_handover_check;
update market.listings set handover = 'home' where handover = 'porch';
update market.listings set handover = 'either' where kind = 'looking';
alter table market.listings
  alter column handover set default 'home',
  add constraint listings_handover_check check (handover in ('home', 'meet', 'either')),
  add column if not exists pay_cash boolean not null default true,
  add column if not exists pay_etransfer boolean not null default false,
  drop column if exists spot_id;
-- A sale accepts at least one way to pay; other kinds ignore the ticks.
alter table market.listings add constraint listings_payment_check check (kind <> 'sell' or pay_cash or pay_etransfer);

alter table market.trades drop constraint if exists trades_pickup_kind_check;
alter table market.trades add column if not exists place text;
update market.trades t set place = s.name from market.spots s where s.id = t.spot_id;
update market.trades set pickup_kind = case pickup_kind when 'porch' then 'home' else 'meet' end;
alter table market.trades
  alter column pickup_kind set default 'meet',
  add constraint trades_pickup_kind_check check (pickup_kind in ('home', 'meet')),
  add constraint trades_place_check check (place is null or char_length(place) between 2 and 80),
  -- When the pickup address was sent (it is removed 48 hours later unless the item is done).
  add column if not exists pickup_note_at timestamptz,
  drop column if exists spot_id,
  drop column if exists pickup_reveal_mode;
update market.trades set pickup_note_at = now() where pickup_note is not null;
drop table if exists market.spots;


create or replace function market.release_listing(p_listing uuid)
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  update market.trades set pickup_note = null, pickup_note_at = null, picked_up_at = null
   where id = (select reserved_trade_id from market.listings where id = p_listing);
  update market.listings set reserved_trade_id = null, reserved_at = null, reserve_checked_at = null
   where id = p_listing;
$$;

create or replace function market.listing_json(l market.listings, p_viewer uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', l.id,
    'kind', l.kind,
    'title', l.title,
    'body', l.body,
    'price_cents', l.price_cents,
    'status', l.status,
    'handover', l.handover,
    'pay_cash', l.kind = 'sell' and l.pay_cash,
    'pay_etransfer', l.kind = 'sell' and l.pay_etransfer,
    'reserved', l.status = 'open' and l.reserved_trade_id is not null,
    'done', l.done_at is not null,
    'done_outside', l.done_outside,
    'watching', exists (select 1 from market.watchers w where w.listing_id = l.id and w.user_id = p_viewer),
    'seller_name', accounts.display_name_of(l.seller_id),
    'seller_key', common.public_key(l.seller_id),
    'seller_trust', market.trust_json(l.seller_id),
    'seller_reply_bucket', market.reply_bucket(l.seller_id),
    'mine', coalesce(l.seller_id = p_viewer, false),
    'community_code', l.community_code,
    'community_name', communities.name_of(l.community_code),
    'day', l.calgary_day,
    'days_ago', common.calgary_day(now()) - l.calgary_day,
    'warnings', to_jsonb(market.scam_warnings(l.title || ' ' || l.body)),
    'hidden', l.hidden_at is not null
  )
$$;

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
    or (t.status = 'proposed' and t.appt_proposed_at > v.read_at and t.appt_by is distinct from p_viewer and t.appt_ok_at is null)
    or (t.status = 'proposed' and t.appt_ok_at > v.read_at and t.appt_by = p_viewer)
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
      when k.appt_ok and not k.meet_passed and (k.l).reserved_trade_id is null and (k.l).hidden_at is null then 'reserve'
    end,
    'can_propose', k.open_chat and (k.l).hidden_at is null and not k.reserved_other and k.them is not null,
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

-- ---------------------------------------------------------------------------------------------
-- Listings

create or replace function public.market_create_listing(action_id uuid, kind text, title text, body text,
                                                        price_cents integer default null, handover text default 'home',
                                                        pay_cash boolean default true, pay_etransfer boolean default false)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := market.require_trader();
  r record;
  today date := common.calgary_day(now());
  t text := btrim(coalesce(title, ''));
  b text := btrim(coalesce(body, ''));
  h text := case when kind = 'looking' then 'either' else coalesce(nullif(btrim(handover), ''), 'home') end;
  cash boolean := kind = 'sell' and coalesce(pay_cash, false);
  etr boolean := kind = 'sell' and coalesce(pay_etransfer, false);
  existing market.listings;
  l market.listings;
begin
  select * into r from market.rules();
  if action_id is null then raise exception 'action id required' using errcode = '22023'; end if;
  select * into existing from market.listings q where q.seller_id = uid and q.action_id = market_create_listing.action_id;
  if found then
    return jsonb_build_object('listing', market.listing_json(existing, uid));
  end if;
  if kind is null or kind not in ('sell', 'free', 'swap', 'looking') then
    raise exception 'unknown kind' using errcode = '22023';
  end if;
  if char_length(t) not between 3 and 80 then raise exception 'a title is 3 to 80 characters' using errcode = '22023'; end if;
  if char_length(b) > 1000 then raise exception 'a description is at most 1000 characters' using errcode = '22023'; end if;
  if kind = 'sell' and (price_cents is null or price_cents not between 1 and r.max_price_cents) then
    raise exception 'a price is required to sell' using errcode = '22023';
  end if;
  if kind <> 'sell' and price_cents is not null then
    raise exception 'only sale listings have a price' using errcode = '22023';
  end if;
  if h not in ('home', 'meet', 'either') then
    raise exception 'choose pickup at your place, meeting somewhere else, or both' using errcode = '22023';
  end if;
  if kind = 'sell' and not (cash or etr) then
    raise exception 'choose cash, e-Transfer or both' using errcode = '22023';
  end if;
  if market.prohibited(t || ' ' || b) then
    raise exception 'this item cannot be listed (weapons, drugs, alcohol, tobacco/cannabis, animals, recalled items)' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('market:' || uid::text, 0));
  if (select count(*) from market.listings q where q.seller_id = uid and q.calgary_day = today) >= r.listings_per_day then
    raise exception 'that is enough listings for today' using errcode = '54000';
  end if;
  insert into market.listings (seller_id, action_id, kind, title, body, price_cents, community_code, calgary_day, ip_hash,
                               handover, pay_cash, pay_etransfer)
  values (uid, market_create_listing.action_id, kind, t, b, price_cents, accounts.community_of(uid), today, common.request_ip_hash(),
          h, cash, etr)
  returning * into l;
  -- A market post still counts as Talk activity (active resident), but earns no Materials (v2.17).
  perform talk.note_activity(uid);
  return jsonb_build_object('listing', market.listing_json(l, uid));
end
$$;

create or replace function public.market_listing(listing_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  l market.listings;
begin
  if not eras.market_open() then
    raise exception 'the market opens when the railway arrives' using errcode = '22023';
  end if;
  select * into l from market.listings where id = listing_id;
  if not found or not market.visible(l, uid) or market.blocked(uid, l.seller_id) then
    raise exception 'listing not found' using errcode = 'P0002';
  end if;
  return jsonb_build_object(
    'listing', market.listing_json(l, uid),
    'trades', coalesce((select jsonb_agg(market.trade_json(t, uid) order by (t.status = 'proposed') desc, t.created_at desc)
                        from market.trades t where t.listing_id = l.id and uid in (t.owner_id, t.other_id)), '[]'::jsonb)
  );
end
$$;

create or replace function public.market_start_trade(action_id uuid, listing_id uuid, message text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := market.require_trader();
  r record;
  l market.listings;
  t market.trades;
  cleaned text := btrim(coalesce(message, ''));
  today date := common.calgary_day(now());
begin
  select * into r from market.rules();
  if action_id is null then raise exception 'action id required' using errcode = '22023'; end if;
  if char_length(cleaned) not between 1 and 1000 then
    raise exception 'a message is 1 to 1000 characters' using errcode = '22023';
  end if;
  select * into l from market.listings q where q.id = market_start_trade.listing_id;
  if not found or not market.visible(l, uid) or l.status <> 'open' or market.blocked(uid, l.seller_id) then
    raise exception 'listing not found' using errcode = 'P0002';
  end if;
  if l.seller_id = uid then raise exception 'this is your own listing' using errcode = '22023'; end if;

  select * into t from market.trades x where x.listing_id = l.id and x.other_id = uid and x.status = 'proposed';
  if not found then
    if l.reserved_trade_id is not null then
      raise exception 'this listing is reserved for another neighbour' using errcode = '22023';
    end if;
    if l.hidden_at is not null then raise exception 'listing not found' using errcode = 'P0002'; end if;
    perform pg_advisory_xact_lock(hashtextextended('market:' || uid::text, 0));
    if (select count(*) from market.trades x where x.other_id = uid and x.calgary_day = today) >= r.proposals_per_day then
      raise exception 'that is enough chats for today' using errcode = '54000';
    end if;
    insert into market.trades (listing_id, owner_id, other_id, action_id, meet_at, calgary_day, owner_read_at, other_read_at)
    values (l.id, l.seller_id, uid, market_start_trade.action_id, null, today, clock_timestamp() - interval '1 second', clock_timestamp())
    returning * into t;
  end if;

  insert into market.messages (trade_id, sender_id, action_id, body, calgary_day)
  values (t.id, uid, market_start_trade.action_id, cleaned, today)
  on conflict on constraint messages_sender_id_action_id_key do nothing;

  t := market.touch(t.id, uid);
  return market.trade_json(t, uid);
end
$$;

-- ---------------------------------------------------------------------------------------------
-- Appointments (optional): "<giver>'s place" or a typed place.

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
  if l.reserved_trade_id is not null and l.reserved_trade_id <> t.id then
    raise exception 'this listing is reserved for another neighbour' using errcode = '22023';
  end if;
  if t.other_id is null then raise exception 'this neighbour left' using errcode = '22023'; end if;
  if pickup_kind is null or pickup_kind not in ('home', 'meet') then
    raise exception 'choose home or meet' using errcode = '22023';
  end if;
  if pickup_kind = 'home' then
    if not (l.kind = 'looking' or l.handover in ('home', 'either')) then
      raise exception 'this listing is for meeting somewhere else' using errcode = '22023';
    end if;
    -- The giver's own place: only the giver chooses it (the other side may keep it while changing the time).
    if market.giver(t) <> uid and not (t.pickup_kind = 'home' and t.appt_proposed_at is not null) then
      raise exception 'only the person handing over the item can choose their place' using errcode = '42501';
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
  -- The pickup address belongs to the reservation, so a new time or place keeps it.
  update market.trades
     set appt_by = uid,
         appt_proposed_at = clock_timestamp(),
         appt_ok_at = null,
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
  if t.appt_proposed_at is null then raise exception 'there is no appointment to cancel' using errcode = '22023'; end if;
  update market.trades
     set appt_by = null, appt_proposed_at = null, appt_ok_at = null, meet_at = null, place = null,
         appt_cancelled_by = uid, appt_cancelled_at = clock_timestamp()
   where id = t.id;
  t := market.touch(t.id, uid);
  return market.trade_json(t, uid);
end
$$;

-- The giver sends the pickup address to the chat partner the listing is reserved for (reserve first).
-- It shows at once and is removed 48 hours after sending unless the item is done; sending again restarts that.
create or replace function public.market_share_pickup_address(trade_id uuid, pickup_note text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := market.require_party();
  t market.trades := market.live_chat(trade_id, uid);
  l market.listings;
  v_note text := nullif(btrim(coalesce(pickup_note, '')), '');
begin
  if market.giver(t) <> uid then raise exception 'only the person handing over the item sends the address' using errcode = '42501'; end if;
  if t.other_id is null then raise exception 'this neighbour left' using errcode = '22023'; end if;
  select * into l from market.listings q where q.id = t.listing_id;
  if l.reserved_trade_id is distinct from t.id then
    raise exception 'reserve the listing for this neighbour first' using errcode = '22023';
  end if;
  if not (l.kind = 'looking' or l.handover in ('home', 'either')) then
    raise exception 'this listing is for meeting somewhere else' using errcode = '22023';
  end if;
  if v_note is null or char_length(v_note) > 300 then
    raise exception 'pickup details are 1 to 300 characters' using errcode = '22023';
  end if;
  update market.trades set pickup_note = v_note, pickup_note_at = clock_timestamp() where id = t.id;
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
  update market.trades set released_by = uid, released_at = clock_timestamp() where id = t.id;
  if market.receiver(t) = uid and t.appt_proposed_at is not null then
    update market.trades
       set appt_by = null, appt_proposed_at = null, appt_ok_at = null, meet_at = null, place = null,
           appt_cancelled_by = uid, appt_cancelled_at = clock_timestamp()
     where id = t.id;
  end if;
  t := market.touch(t.id, uid);
  return market.trade_json(t, uid);
end
$$;

create or replace function public.market_didnt_happen(trade_id uuid)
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
  if market.giver(t) <> uid then raise exception 'only the person handing over the item answers this' using errcode = '42501'; end if;
  if exists (select 1 from market.listings l where l.id = t.listing_id and l.reserved_trade_id = t.id) then
    perform market.release_listing(t.listing_id);
    update market.trades set released_by = uid, released_at = clock_timestamp() where id = t.id;
  end if;
  update market.trades
     set appt_by = null, appt_proposed_at = null, appt_ok_at = null, meet_at = null, place = null,
         pickup_note = null, picked_up_at = null,
         appt_cancelled_by = case when meet_at > now() then uid else appt_cancelled_by end,
         appt_cancelled_at = case when meet_at > now() then clock_timestamp() else appt_cancelled_at end
   where id = t.id;
  t := market.touch(t.id, uid);
  return market.trade_json(t, uid);
end
$$;

-- Hourly: quiet chats end, pickup addresses are erased (24 hours after the chat ends, 48 hours after
-- sending on a live chat), old messages go.
create or replace function market.purge_expired_data()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  x market.trades;
  quiet integer := 0;
  erased_notes integer;
  deleted_msgs integer;
begin
  -- A chat with no message for 30 days ends by itself, unless its listing is reserved for it.
  for x in
    select * from market.trades t
    where t.status = 'proposed'
      and greatest(t.created_at, coalesce((select max(m.created_at) from market.messages m where m.trade_id = t.id), t.created_at),
                   coalesce(t.appt_proposed_at, t.created_at), coalesce(t.meet_at, t.created_at)) < now() - interval '30 days'
      and not exists (select 1 from market.listings l where l.id = t.listing_id and l.reserved_trade_id = t.id)
    for update skip locked
  loop
    perform market.end_chat(x.id, 'quiet', null);
    quiet := quiet + 1;
  end loop;

  update market.trades
     set pickup_note = null
   where pickup_note is not null
     and (ended_at is not null and ended_at < now() - interval '24 hours'
          or status = 'proposed' and pickup_note_at < now() - interval '48 hours');
  get diagnostics erased_notes = row_count;

  -- Held: chats with a no-show report and reported listings.
  delete from market.messages m
  using market.trades t
  where m.trade_id = t.id
    and t.status in ('completed', 'cancelled')
    and t.ended_at is not null
    and t.ended_at < now() - interval '30 days'
    and not exists (select 1 from market.no_shows n where n.trade_id = t.id)
    and not exists (select 1 from market.reports r where r.listing_id = t.listing_id);
  get diagnostics deleted_msgs = row_count;

  return jsonb_build_object('quiet_ended', quiet, 'erased_notes', erased_notes, 'deleted_messages', deleted_msgs);
end
$$;

-- ---------------------------------------------------------------------------------------------
-- Grants

do $$
declare f text;
begin
  foreach f in array array[
    'public.market_create_listing(uuid, text, text, text, integer, text, boolean, boolean)',
    'public.market_propose_appointment(uuid, text, text, timestamp)',
    'public.market_share_pickup_address(uuid, text)'
  ] loop
    execute format('revoke all on function %s from public', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

