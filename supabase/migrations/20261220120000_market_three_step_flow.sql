-- Module: market — three-step trade flow and both-confirm credit (requirement.md v2.13 §13.3, §11, §20).
--
--   1. Chat (free text, quick replies, offers).
--   2. One Deal & meet card: price + place (public safe spot or porch, no address) + Calgary time. Either
--      side proposes, the other accepts or sends a changed card. Acceptance = agreed (status 'confirmed'):
--      the listing shows Pending, reminders are queued, and the porch address may be shared by the giver.
--   3. After the meeting time, one question: good / problem (both confirm and rate) or didn't meet.
--
-- Closing vs credit: the first answer closes the trade (status 'completed'); the other side can object and
-- the answerer can undo until 48 hours after the meeting time; with no answer at all the trade auto-closes
-- 48 hours after the meeting time. Materials and trust count only when both sides answer by 7 days after
-- the meeting time, at most once per 30 days for the same two residents (`credited_at`). Ratings stay
-- hidden until both answered or 7 days passed. A no-show report against someone who already answered is a
-- dispute without a penalty.

-- ---------------------------------------------------------------------------------------------
-- Rules

create or replace function market.flow_rules(out close_hours integer, out answer_days integer, out pair_days integer)
language sql
immutable
set search_path = ''
as $$ select 48, 7, 30 $$;
revoke all on function market.flow_rules() from public;

-- ---------------------------------------------------------------------------------------------
-- Schema

alter table market.trades
  add column if not exists deal_by uuid references auth.users (id) on delete set null,
  add column if not exists deal_price_cents integer check (deal_price_cents is null or deal_price_cents between 1 and 100000000),
  add column if not exists deal_proposed_at timestamptz,
  add column if not exists deal_agreed_at timestamptz,
  add column if not exists closed_by uuid references auth.users (id) on delete set null,
  add column if not exists auto_closed boolean not null default false,
  add column if not exists disputed_at timestamptz,
  add column if not exists credited_at timestamptz,
  -- Who ended the trade by cancelling (or marking a time-closed trade as not happened); the other side is told.
  add column if not exists cancelled_by uuid references auth.users (id) on delete set null;

-- When each side answered (unread "they confirmed", the reminder stop).
alter table market.reviews add column if not exists created_at timestamptz not null default clock_timestamp();

-- Disputes: an objection to the other side's confirmation, or a no-show claim against someone who had
-- already confirmed. No penalty; the operator sees repeats.
create table if not exists market.disputes (
  id uuid primary key default gen_random_uuid(),
  trade_id uuid not null references market.trades (id) on delete cascade,
  reporter_id uuid not null references auth.users (id) on delete cascade,
  subject_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('objection', 'no_show_claim')),
  calgary_day date not null,
  created_at timestamptz not null default now(),
  unique (trade_id, reporter_id, kind)
);
alter table market.disputes enable row level security;
create index if not exists market_disputes_day on market.disputes (calgary_day);

-- Move existing trades to the new model (pre-launch data; dev seeds are re-run afterwards).
update market.trades t
   set deal_by = t.owner_id,
       deal_price_cents = (select l.price_cents from market.listings l where l.id = t.listing_id),
       deal_proposed_at = coalesce(t.pickup_proposed_at, t.deal_requested_at, t.created_at),
       deal_agreed_at = t.pickup_confirmed_at
 where t.status in ('confirmed', 'completed') and t.meet_at is not null and t.pickup_confirmed_at is not null;
update market.trades t
   set deal_by = t.owner_id,
       deal_price_cents = (select l.price_cents from market.listings l where l.id = t.listing_id),
       deal_proposed_at = t.pickup_proposed_at,
       status = 'proposed'
 where t.status = 'confirmed' and t.pickup_confirmed_at is null and t.pickup_proposed_at is not null and t.meet_at is not null;
update market.trades t
   set status = 'proposed', spot_id = null, meet_at = null, pickup_note = null
 where t.status = 'confirmed' and t.deal_agreed_at is null and t.deal_proposed_at is null;
update market.trades t
   set credited_at = coalesce(t.ended_at, now())
 where t.status = 'completed' and (select count(*) from market.reviews r where r.trade_id = t.id) = 2;

-- The old two-step columns and calls go away.
drop trigger if exists notify_trade on market.trades;
drop function if exists public.market_request_deal(uuid);
drop function if exists public.market_propose_pickup(uuid, text, text, timestamp);
drop function if exists public.market_confirm_pickup(uuid);
drop function if exists public.market_reject_pickup(uuid);
drop function if exists public.market_confirm(uuid);
drop function if exists public.market_set_pickup(uuid, text, text, timestamp, text);
drop function if exists public.market_propose(uuid, uuid, text, timestamp);
drop function if exists public.market_done(uuid);
drop function if exists public.market_review(uuid, boolean, text);
drop function if exists market.auto_complete_trades();
alter table market.trades
  drop column if exists deal_requested_at,
  drop column if exists deal_accepted_at,
  drop column if exists pickup_proposed_at,
  drop column if exists pickup_confirmed_at,
  drop column if exists owner_done,
  drop column if exists other_done;

-- ---------------------------------------------------------------------------------------------
-- Helpers

-- Who hands the item over (and may share a porch address): the listing's owner, except on a
-- "looking for" listing, where the other side brings the item.
create or replace function market.giver(t market.trades)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select case when (select l.kind from market.listings l where l.id = t.listing_id) = 'looking' then t.other_id else t.owner_id end
$$;

create or replace function market.answer_of(p_trade uuid, p_user uuid)
returns market.reviews
language sql
stable
security definer
set search_path = ''
as $$ select r from market.reviews r where r.trade_id = p_trade and r.author_id = p_user $$;

-- The same two residents already earned trade credit within the pair window.
create or replace function market.pair_limited(t market.trades)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from market.trades x
    where x.id <> t.id and x.credited_at is not null
      and x.credited_at > now() - make_interval(days => (select pair_days from market.flow_rules()))
      and ((x.owner_id = t.owner_id and x.other_id = t.other_id) or (x.owner_id = t.other_id and x.other_id = t.owner_id))
  )
$$;

-- Close a trade on its listing: listing closed, the other live inquiries end.
create or replace function market.close_listing_for(t market.trades)
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  update market.listings set status = 'closed' where id = t.listing_id;
  update market.trades set status = 'cancelled', ended_at = now()
   where listing_id = t.listing_id and id <> t.id and status in ('proposed', 'confirmed');
$$;

-- Reopen a closed trade as agreed (undo, objection): the listing is open again (Pending through this trade).
create or replace function market.reopen(p_trade uuid, p_disputed boolean)
returns market.trades
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  t market.trades;
begin
  update market.trades
     set status = 'confirmed', closed_by = null, auto_closed = false, completed_day = null, ended_at = null,
         disputed_at = case when p_disputed then now() else disputed_at end
   where id = p_trade
   returning * into t;
  update market.listings set status = 'open' where id = t.listing_id and removed_at is null;
  return t;
end
$$;

-- Trust (§13.3): only trades both sides confirmed in time and outside the pair limit count, with the
-- number of different neighbours; ratings from those trades; no-shows.
create or replace function market.trust_json(p_user uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with c as (
    select x.id, case when x.owner_id = p_user then x.other_id else x.owner_id end as partner
    from market.trades x
    where p_user in (x.owner_id, x.other_id) and x.credited_at is not null
  ),
  t as (
    select
      (select count(*) from c) as confirmed,
      (select count(distinct partner) from c) as neighbours,
      (select count(*) from market.reviews r where r.subject_id = p_user and r.good and r.trade_id in (select id from c)) as good,
      (select count(*) from market.reviews r where r.subject_id = p_user and not r.good and r.trade_id in (select id from c)) as bad,
      (select count(*) from market.no_shows n where n.subject_id = p_user) as no_shows
  )
  select jsonb_build_object(
    'confirmed', t.confirmed, 'neighbours', t.neighbours, 'good', t.good, 'bad', t.bad, 'no_shows', t.no_shows,
    'score', greatest(0, least(100, 50 + 5 * t.confirmed + 5 * t.good - 10 * t.bad - 25 * t.no_shows)),
    'verified', accounts.is_verified(p_user)
  ) from t
$$;

-- Unread for a viewer: incoming messages, a new inquiry, a card waiting for me, my card accepted, a
-- meeting that just passed without my answer, or the other side's answer.
create or replace function market.trade_unread(t market.trades, p_viewer uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  with v as (
    select case when t.owner_id = p_viewer then t.owner_read_at else t.other_read_at end as read_at,
           exists (select 1 from market.reviews r where r.trade_id = t.id and r.author_id = p_viewer) as answered,
           (t.meet_at is not null and t.meet_at + make_interval(days => (select answer_days from market.flow_rules())) > now()) as answer_open
  )
  select
    (t.status in ('proposed', 'confirmed') and (
      exists (select 1 from market.messages m where m.trade_id = t.id and m.sender_id <> p_viewer and m.created_at > v.read_at)
      or (t.owner_id = p_viewer and t.status = 'proposed' and t.created_at > v.read_at)
      or (t.deal_proposed_at is not null and t.deal_agreed_at is null and t.deal_by is distinct from p_viewer and t.deal_proposed_at > v.read_at)
      or (t.deal_agreed_at is not null and t.deal_by = p_viewer and t.deal_agreed_at > v.read_at)
    ))
    or (t.status = 'cancelled' and t.cancelled_by is not null and t.cancelled_by <> p_viewer and t.ended_at > v.read_at)
    or (t.status in ('confirmed', 'completed') and t.deal_agreed_at is not null and not v.answered and v.answer_open and (
      (t.meet_at <= now() and t.meet_at > v.read_at)
      or exists (select 1 from market.reviews r where r.trade_id = t.id and r.author_id <> p_viewer and r.created_at > v.read_at)
    ))
  from v
$$;

-- The meeting time a new card starts from (Calgary wall time): at least two hours ahead on the hour, between
-- 9 a.m. and 9 p.m., otherwise noon on the next sensible day. Computed here so the client never does Calgary dates.
create or replace function market.suggest_meet()
returns timestamp
language sql
stable
set search_path = ''
as $$
  with c as (select date_trunc('hour', (now() at time zone 'America/Edmonton') + interval '2 hours 59 minutes') as x)
  select case
    when extract(hour from c.x) >= 21 then (c.x::date + 1) + time '12:00'
    when extract(hour from c.x) < 9 then c.x::date + time '12:00'
    else c.x
  end
  from c
$$;
revoke all on function market.suggest_meet() from public;

create or replace function market.trade_json(t market.trades, p_viewer uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with f as (
    select
      case when t.owner_id = p_viewer then t.other_id else t.owner_id end as them,
      market.answer_of(t.id, p_viewer) as mine,
      market.answer_of(t.id, case when t.owner_id = p_viewer then t.other_id else t.owner_id end) as theirs,
      market.giver(t) as giver,
      (select l from market.listings l where l.id = t.listing_id) as l,
      r.close_hours, r.answer_days
    from market.flow_rules() r
  ),
  g as (
    select f.*,
      (t.status = 'confirmed' and t.deal_agreed_at is not null and t.pickup_note is not null and f.giver <> p_viewer
        and t.pickup_reveal_mode = '1h_before' and (t.meet_at is null or now() < t.meet_at - interval '1 hour')) as note_locked,
      exists (select 1 from market.trades x where x.listing_id = t.listing_id and x.id <> t.id and x.status = 'confirmed') as pending_other,
      (t.meet_at is not null and now() <= t.meet_at + make_interval(hours => f.close_hours)) as in_close_window,
      (t.meet_at is not null and now() <= t.meet_at + make_interval(days => f.answer_days)) as in_answer_window,
      ((f.mine).author_id is not null) as i_answered,
      ((f.theirs).author_id is not null) as they_answered
    from f
  )
  select jsonb_build_object(
    'id', t.id,
    'listing_id', t.listing_id,
    'listing_title', (g.l).title,
    'listing_kind', (g.l).kind,
    'listing_price_cents', (g.l).price_cents,
    'listing_pending_other', g.pending_other,
    -- Only the seller learns who the listing is pending with; buyers just see "Pending".
    'pending_with_name', case when g.pending_other and t.owner_id = p_viewer then
      (select accounts.display_name_of(x.other_id) from market.trades x
        where x.listing_id = t.listing_id and x.id <> t.id and x.status = 'confirmed' order by x.created_at limit 1) end,
    'role', case when t.owner_id = p_viewer then 'owner' else 'other' end,
    'i_give', g.giver = p_viewer,
    'with_name', accounts.display_name_of(g.them),
    'with_trust', market.trust_json(g.them),
    'with_reply_bucket', market.reply_bucket(g.them),
    'deal', case when t.deal_proposed_at is null then null else jsonb_build_object(
      'by_me', t.deal_by = p_viewer,
      'price_cents', t.deal_price_cents,
      'agreed', t.deal_agreed_at is not null) end,
    'spot', case when t.spot_id is not null then
      (select jsonb_build_object('id', s.id, 'name', s.name, 'address', s.address, 'hours', s.hours)
       from market.spots s where s.id = t.spot_id)
      else null end,
    'meet_at', t.meet_at,
    'meet_local', case when t.meet_at is not null then to_char(t.meet_at at time zone 'America/Edmonton', 'Dy Mon FMDD, FMHH12:MI AM') end,
    'meet_day', case when t.meet_at is not null then common.calgary_day(t.meet_at) end,
    'meet_passed', (t.meet_at is not null and t.meet_at <= now()),
    'pickup_kind', t.pickup_kind,
    'pickup_reveal_mode', t.pickup_reveal_mode,
    'pickup_note_locked', g.note_locked,
    'pickup_unlock_local', case when g.note_locked and t.meet_at is not null then
      to_char((t.meet_at - interval '1 hour') at time zone 'America/Edmonton', 'Dy Mon FMDD, FMHH12:MI AM') end,
    'pickup_note', case when t.status = 'confirmed' and t.deal_agreed_at is not null and not g.note_locked then t.pickup_note end,
    'status', t.status,
    'stage', case
      when t.status in ('cancelled', 'no_show') then t.status
      when t.status = 'completed' then 'closed'
      when t.deal_agreed_at is not null and t.meet_at <= now() then 'check_in'
      when t.deal_agreed_at is not null then 'agreed'
      when t.deal_proposed_at is not null then 'card'
      else 'chatting'
    end,
    'my_answer', case when not g.i_answered then null when (g.mine).good then 'good' else 'problem' end,
    'they_answered', g.they_answered,
    'ratings_revealed', (g.i_answered and g.they_answered) or (t.meet_at is not null and not g.in_answer_window),
    'their_answer', case when g.they_answered and ((g.i_answered and g.they_answered) or not g.in_answer_window)
      then case when (g.theirs).good then 'good' else 'problem' end end,
    -- A 😕 note goes to the operator and the trust record only, never to the person it is about (v2.14).
    'their_note', case when g.they_answered and (g.theirs).good and ((g.i_answered and g.they_answered) or not g.in_answer_window)
      then nullif((g.theirs).note, '') end,
    'closed_by_me', t.closed_by is not distinct from p_viewer and t.closed_by is not null,
    'closed_by_them', t.closed_by is not distinct from g.them and t.closed_by is not null,
    'auto_closed', t.auto_closed,
    'can_answer', t.status in ('confirmed', 'completed') and t.deal_agreed_at is not null and t.meet_at <= now()
      and g.in_answer_window and not g.i_answered,
    'can_undo', t.status in ('confirmed', 'completed') and g.i_answered and not g.they_answered and g.in_close_window,
    'can_object', t.status = 'completed' and t.closed_by is not distinct from g.them and t.closed_by is not null
      and not g.i_answered and g.in_close_window,
    'can_relist', t.status = 'completed' and t.auto_closed and not g.i_answered and not g.they_answered and g.in_answer_window,
    'answer_until_local', case when t.meet_at is not null then
      to_char((t.meet_at + make_interval(days => g.answer_days)) at time zone 'America/Edmonton', 'Dy Mon FMDD') end,
    'disputed', t.disputed_at is not null,
    'credited', t.credited_at is not null,
    'cancelled_by_me', t.status = 'cancelled' and t.cancelled_by is not distinct from p_viewer and t.cancelled_by is not null,
    'cancelled_by_them', t.status = 'cancelled' and t.cancelled_by is not distinct from g.them and t.cancelled_by is not null,
    'ended_local', case when t.ended_at is not null then to_char(t.ended_at at time zone 'America/Edmonton', 'Dy Mon FMDD, FMHH12:MI AM') end,
    -- A changed card starts from the card's own meeting while it is still ahead; otherwise the suggestion.
    'suggest_day', to_char(case when t.deal_proposed_at is not null and t.meet_at > now()
      then t.meet_at at time zone 'America/Edmonton' else market.suggest_meet() end, 'YYYY-MM-DD'),
    'suggest_time', to_char(case when t.deal_proposed_at is not null and t.meet_at > now()
      then t.meet_at at time zone 'America/Edmonton' else market.suggest_meet() end, 'HH24:MI'),
    'pair_limited', t.credited_at is null and market.pair_limited(t),
    'i_reported_no_show', exists (select 1 from market.no_shows n where n.trade_id = t.id and n.reporter_id = p_viewer),
    'message_count', (select count(*) from market.messages m where m.trade_id = t.id),
    'last_message', (select m.body from market.messages m where m.trade_id = t.id order by m.created_at desc, m.id desc limit 1),
    'unread', market.trade_unread(t, p_viewer)
  )
  from g
$$;

-- ---------------------------------------------------------------------------------------------
-- Step 2: the Deal & meet card

create or replace function public.market_propose_deal(trade_id uuid, price_cents integer, pickup_kind text,
                                                      spot_id text default null, meet_local timestamp default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := market.require_trader();
  t market.trades := market.party(trade_id, uid);
  r record;
  l market.listings;
  v_meet timestamptz := meet_local at time zone 'America/Edmonton';
  v_spot text := case when pickup_kind = 'safe_spot' then market_propose_deal.spot_id end;
begin
  select * into r from market.rules();
  perform pg_advisory_xact_lock(hashtextextended('trade:' || t.id::text, 0));
  select * into t from market.trades x where x.id = t.id;
  if t.status not in ('proposed', 'confirmed') then raise exception 'this trade is already finished' using errcode = '22023'; end if;
  select * into l from market.listings q where q.id = t.listing_id;
  if l.status <> 'open' or l.removed_at is not null then raise exception 'listing not found' using errcode = 'P0002'; end if;
  if t.status = 'proposed' and exists (select 1 from market.trades x where x.listing_id = t.listing_id and x.id <> t.id and x.status = 'confirmed') then
    raise exception 'this listing is pending pickup with another neighbour' using errcode = '22023';
  end if;
  -- v2.16: the person handing the item over sends the first card; the other side asks for one.
  if t.deal_proposed_at is null and market.giver(t) <> uid then
    raise exception 'the person handing over the item sends the first Deal & meet card — ask them for one' using errcode = '42501';
  end if;
  if l.kind = 'sell' and (price_cents is null or price_cents not between 1 and r.max_price_cents) then
    raise exception 'a price is required for this listing' using errcode = '22023';
  end if;
  if price_cents is not null and price_cents not between 1 and r.max_price_cents then
    raise exception 'a price is 1 cent to 1,000,000 dollars' using errcode = '22023';
  end if;
  if pickup_kind is null or pickup_kind not in ('safe_spot', 'porch') then
    raise exception 'choose safe_spot or porch' using errcode = '22023';
  end if;
  -- Front-door pickup means the giver's own door: only the giver can choose it (the other side may keep it).
  if pickup_kind = 'porch' and market.giver(t) <> uid and t.pickup_kind is distinct from 'porch' then
    raise exception 'only the person handing over the item can choose front-door pickup' using errcode = '42501';
  end if;
  if pickup_kind = 'safe_spot' and (v_spot is null or not exists (select 1 from market.spots s where s.id = v_spot)) then
    raise exception 'choose a safe exchange spot' using errcode = '22023';
  end if;
  if v_meet is null or v_meet <= now() then
    raise exception 'that time has already passed — pick a later time' using errcode = '22023';
  end if;
  if v_meet > now() + make_interval(days => r.meet_within_days) then
    raise exception 'choose a time within the next 30 days' using errcode = '22023';
  end if;
  -- A new card replaces the earlier meeting: answers about it no longer apply.
  delete from market.reviews x where x.trade_id = t.id;
  update market.trades
     set deal_by = uid,
         deal_price_cents = market_propose_deal.price_cents,
         pickup_kind = market_propose_deal.pickup_kind,
         spot_id = v_spot,
         meet_at = v_meet,
         pickup_note = null,
         pickup_reveal_mode = 'now',
         deal_proposed_at = clock_timestamp(),
         deal_agreed_at = null,
         disputed_at = null,
         owner_read_at = case when owner_id = uid then clock_timestamp() else owner_read_at end,
         other_read_at = case when other_id = uid then clock_timestamp() else other_read_at end
   where id = t.id
   returning * into t;
  return market.trade_json(t, uid);
end
$$;

-- The other side accepts the card: the trade is agreed.
create or replace function public.market_accept_deal(trade_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := market.require_trader();
  t market.trades := market.party(trade_id, uid);
begin
  perform pg_advisory_xact_lock(hashtextextended('trade:' || t.id::text, 0));
  -- Two buyers accepting at once on the same listing: one wins.
  perform pg_advisory_xact_lock(hashtextextended('listing:' || t.listing_id::text, 0));
  select * into t from market.trades x where x.id = t.id;
  if t.status not in ('proposed', 'confirmed') then raise exception 'this trade is already finished' using errcode = '22023'; end if;
  if t.deal_proposed_at is null or t.deal_agreed_at is not null then
    raise exception 'there is no card to accept' using errcode = '22023';
  end if;
  if t.deal_by = uid then raise exception 'the other side accepts your card' using errcode = '22023'; end if;
  if t.meet_at <= now() then raise exception 'that time has passed; send a new card' using errcode = '22023'; end if;
  if exists (select 1 from market.trades x where x.listing_id = t.listing_id and x.id <> t.id and x.status = 'confirmed') then
    raise exception 'another trade is already confirmed on this listing' using errcode = '22023';
  end if;
  if not exists (select 1 from market.listings l where l.id = t.listing_id and l.status = 'open' and l.removed_at is null) then
    raise exception 'listing not found' using errcode = 'P0002';
  end if;
  update market.trades
     set status = 'confirmed',
         deal_agreed_at = clock_timestamp(),
         owner_read_at = case when owner_id = uid then clock_timestamp() else owner_read_at end,
         other_read_at = case when other_id = uid then clock_timestamp() else other_read_at end
   where id = t.id
   returning * into t;
  return market.trade_json(t, uid);
end
$$;

-- The giver shares a one-time porch address once the card is agreed.
create or replace function public.market_share_pickup_address(trade_id uuid, pickup_note text, reveal_mode text default 'now')
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := market.require_trader();
  t market.trades := market.party(trade_id, uid);
  v_note text := nullif(btrim(coalesce(pickup_note, '')), '');
  v_mode text := coalesce(nullif(btrim(reveal_mode), ''), 'now');
begin
  if market.giver(t) <> uid then raise exception 'only the person handing over the item shares a porch address' using errcode = '42501'; end if;
  if t.status <> 'confirmed' or t.deal_agreed_at is null then
    raise exception 'agree on the card before sharing a pickup address' using errcode = '22023';
  end if;
  if t.pickup_kind <> 'porch' then raise exception 'pickup address is only for porch pickup' using errcode = '22023'; end if;
  if v_mode not in ('now', '1h_before') then raise exception 'choose now or 1h_before' using errcode = '22023'; end if;
  if v_note is null or char_length(v_note) > 300 then
    raise exception 'pickup details are 1 to 300 characters' using errcode = '22023';
  end if;
  update market.trades
     set pickup_note = v_note,
         pickup_reveal_mode = v_mode,
         owner_read_at = case when owner_id = uid then clock_timestamp() else owner_read_at end,
         other_read_at = case when other_id = uid then clock_timestamp() else other_read_at end
   where id = t.id
   returning * into t;
  return market.trade_json(t, uid);
end
$$;

-- ---------------------------------------------------------------------------------------------
-- Step 3: the after-meeting question

-- good | problem: confirms (and rates). The first answer closes the trade; both answers in time credit it.
create or replace function public.market_answer(trade_id uuid, answer text, note text default '')
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := market.require_trader();
  t market.trades := market.party(trade_id, uid);
  rr record;
  them uuid := case when t.owner_id = uid then t.other_id else t.owner_id end;
  n text := btrim(coalesce(note, ''));
  inserted integer;
  earned integer := 0;
begin
  select * into rr from market.flow_rules();
  if answer is null or answer not in ('good', 'problem') then raise exception 'answer good or problem' using errcode = '22023'; end if;
  if char_length(n) > 200 then raise exception 'a note is at most 200 characters' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended('trade:' || t.id::text, 0));
  select * into t from market.trades x where x.id = t.id;
  if t.status not in ('confirmed', 'completed') or t.deal_agreed_at is null or t.meet_at is null then
    raise exception 'there is no agreed meeting to answer about' using errcode = '22023';
  end if;
  if now() < t.meet_at then raise exception 'you can answer after the meeting time' using errcode = '22023'; end if;
  if now() > t.meet_at + make_interval(days => rr.answer_days) then
    raise exception 'the answer window for this trade has closed' using errcode = '22023';
  end if;
  insert into market.reviews (trade_id, author_id, subject_id, good, note, calgary_day)
  values (t.id, uid, them, market_answer.answer = 'good', n, common.calgary_day(now()))
  on conflict do nothing;
  get diagnostics inserted = row_count;
  if inserted = 1 then
    perform talk.note_activity(uid);
    if t.status = 'confirmed' then
      update market.trades
         set status = 'completed', closed_by = uid, auto_closed = false,
             completed_day = common.calgary_day(now()), ended_at = now()
       where id = t.id
       returning * into t;
      perform market.close_listing_for(t);
    end if;
    if t.credited_at is null and (select count(*) from market.reviews x where x.trade_id = t.id) = 2 then
      perform pg_advisory_xact_lock(hashtextextended('pair:' || least(t.owner_id, t.other_id)::text || greatest(t.owner_id, t.other_id)::text, 0));
      if not market.pair_limited(t) then
        update market.trades set credited_at = now() where id = t.id returning * into t;
        earned := materials.grant(uid, 'trade', t.id);
        perform materials.grant(them, 'trade', t.id);
      end if;
    end if;
  end if;
  update market.trades
     set owner_read_at = case when owner_id = uid then clock_timestamp() else owner_read_at end,
         other_read_at = case when other_id = uid then clock_timestamp() else other_read_at end
   where id = t.id
   returning * into t;
  return market.trade_json(t, uid) || jsonb_build_object('earned', earned);
end
$$;

-- Take back my answer while the other side has not answered, until 48 hours after the meeting time.
create or replace function public.market_undo_answer(trade_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := market.require_trader();
  t market.trades := market.party(trade_id, uid);
begin
  perform pg_advisory_xact_lock(hashtextextended('trade:' || t.id::text, 0));
  select * into t from market.trades x where x.id = t.id;
  if market.answer_of(t.id, uid) is null then raise exception 'there is no answer to undo' using errcode = '22023'; end if;
  if (select count(*) from market.reviews x where x.trade_id = t.id) = 2 then
    raise exception 'both sides have answered; this trade is final' using errcode = '22023';
  end if;
  if t.status not in ('confirmed', 'completed') or now() > t.meet_at + make_interval(hours => (select close_hours from market.flow_rules())) then
    raise exception 'the undo window has closed' using errcode = '22023';
  end if;
  delete from market.reviews x where x.trade_id = t.id and x.author_id = uid;
  if t.status = 'completed' and t.closed_by = uid then
    t := market.reopen(t.id, false);
  end if;
  return market.trade_json(t, uid);
end
$$;

-- "Didn't meet" on a closed trade: object to the other side's confirmation (reopens as agreed, a dispute),
-- or, on a trade closed by time with no answers, end it and reopen the listing ("relist").
create or replace function public.market_didnt_meet(trade_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := market.require_trader();
  t market.trades := market.party(trade_id, uid);
  rr record;
  them uuid := case when t.owner_id = uid then t.other_id else t.owner_id end;
begin
  select * into rr from market.flow_rules();
  perform pg_advisory_xact_lock(hashtextextended('trade:' || t.id::text, 0));
  select * into t from market.trades x where x.id = t.id;
  if t.status <> 'completed' or market.answer_of(t.id, uid) is not null then
    raise exception 'nothing to change on this trade' using errcode = '22023';
  end if;
  if t.closed_by = them and now() <= t.meet_at + make_interval(hours => rr.close_hours) then
    insert into market.disputes (trade_id, reporter_id, subject_id, kind, calgary_day)
    values (t.id, uid, them, 'objection', common.calgary_day(now())) on conflict do nothing;
    t := market.reopen(t.id, true);
  elsif t.auto_closed and market.answer_of(t.id, them) is null and now() <= t.meet_at + make_interval(days => rr.answer_days) then
    update market.trades set status = 'cancelled', ended_at = clock_timestamp(), cancelled_by = uid where id = t.id returning * into t;
    update market.listings set status = 'open' where id = t.listing_id and removed_at is null;
  elsif t.auto_closed and market.answer_of(t.id, them) is not null then
    insert into market.disputes (trade_id, reporter_id, subject_id, kind, calgary_day)
    values (t.id, uid, them, 'objection', common.calgary_day(now())) on conflict do nothing;
    update market.trades set disputed_at = coalesce(disputed_at, now()) where id = t.id returning * into t;
  else
    raise exception 'the time to object has passed' using errcode = '22023';
  end if;
  return market.trade_json(t, uid);
end
$$;

-- No-show (§13.3): after the meeting time of an agreed trade. Against someone who already answered, it
-- is a dispute without a penalty and the trade ends.
create or replace function public.market_no_show(trade_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := market.require_trader();
  t market.trades := market.party(trade_id, uid);
  them uuid := case when t.owner_id = uid then t.other_id else t.owner_id end;
begin
  perform pg_advisory_xact_lock(hashtextextended('trade:' || t.id::text, 0));
  select * into t from market.trades x where x.id = t.id;
  if t.status <> 'confirmed' or t.deal_agreed_at is null then
    raise exception 'only an agreed trade can have a no-show' using errcode = '22023';
  end if;
  if t.meet_at > now() then raise exception 'wait until the meeting time has passed' using errcode = '22023'; end if;
  if market.answer_of(t.id, them) is not null then
    insert into market.disputes (trade_id, reporter_id, subject_id, kind, calgary_day)
    values (t.id, uid, them, 'no_show_claim', common.calgary_day(now())) on conflict do nothing;
    update market.trades set status = 'cancelled', disputed_at = coalesce(disputed_at, now()), ended_at = now()
     where id = t.id returning * into t;
  else
    insert into market.no_shows (trade_id, reporter_id, subject_id, calgary_day)
    values (t.id, uid, them, common.calgary_day(now())) on conflict do nothing;
    update market.trades set status = 'no_show', ended_at = now() where id = t.id returning * into t;
  end if;
  return market.trade_json(t, uid);
end
$$;

-- ---------------------------------------------------------------------------------------------
-- Time: 48 hours after the meeting, agreed trades nobody answered close by themselves; disputed or
-- never-agreed changed cards end.

create or replace function market.auto_close_trades()
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  t market.trades;
  n integer := 0;
begin
  for t in
    select * from market.trades x
    where x.status = 'confirmed' and x.meet_at is not null
      and x.meet_at < now() - make_interval(hours => (select close_hours from market.flow_rules()))
    for update skip locked
  loop
    if t.deal_agreed_at is not null and t.disputed_at is null then
      update market.trades
         set status = 'completed', auto_closed = true, closed_by = null,
             completed_day = common.calgary_day(now()), ended_at = now()
       where id = t.id
       returning * into t;
      perform market.close_listing_for(t);
    else
      update market.trades set status = 'cancelled', ended_at = now() where id = t.id;
    end if;
    n := n + 1;
  end loop;
  return n;
end
$$;
revoke all on function market.auto_close_trades() from public;

create or replace function market.purge_expired_data()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  auto_closed integer;
  erased_notes integer;
  deleted_msgs integer;
begin
  auto_closed := market.auto_close_trades();

  update market.trades
     set pickup_note = null
   where pickup_note is not null
     and ended_at is not null
     and ended_at < now() - interval '24 hours';
  get diagnostics erased_notes = row_count;

  -- Held: no-shows, disputes and reported listings.
  delete from market.messages m
  using market.trades t
  where m.trade_id = t.id
    and t.ended_at is not null
    and t.ended_at < now() - interval '30 days'
    and not exists (select 1 from market.no_shows n where n.trade_id = t.id)
    and not exists (select 1 from market.disputes d where d.trade_id = t.id)
    and not exists (select 1 from market.reports r where r.listing_id = t.listing_id);
  get diagnostics deleted_msgs = row_count;

  return jsonb_build_object('auto_closed', auto_closed, 'erased_notes', erased_notes, 'deleted_messages', deleted_msgs);
end
$$;
revoke all on function market.purge_expired_data() from public;

-- ---------------------------------------------------------------------------------------------
-- Cancel (either side, before the trade is closed): remembers who cancelled so the other side is told
-- (chat line, unread mark; an email for an agreed trade, notify module).
create or replace function public.market_cancel(trade_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  t market.trades;
begin
  if uid is null then raise exception 'sign in first' using errcode = '42501'; end if;
  t := market.party(trade_id, uid);
  perform pg_advisory_xact_lock(hashtextextended('trade:' || t.id::text, 0));
  select * into t from market.trades x where x.id = t.id;
  if t.status not in ('proposed', 'confirmed') then raise exception 'this trade is already finished' using errcode = '22023'; end if;
  update market.trades set status = 'cancelled', ended_at = clock_timestamp(), cancelled_by = uid where id = t.id returning * into t;
  return market.trade_json(t, uid);
end
$$;

-- My listings (§13.3 v2.15): open ones first, then closed ones from the last 30 days, each with its state.
create or replace function public.market_my_listings()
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
  return coalesce((
    select jsonb_agg(market.listing_json(l, uid) || jsonb_build_object(
             'live_chats', (select count(*) from market.trades x where x.listing_id = l.id and x.status in ('proposed', 'confirmed')),
             -- Done: a trade closed by an answer (or by time with an answer since). Unconfirmed: closed by time, nobody answered.
             'sold', exists (select 1 from market.trades x where x.listing_id = l.id and x.status = 'completed'
                             and (not x.auto_closed or exists (select 1 from market.reviews r where r.trade_id = x.id))),
             'unconfirmed', exists (select 1 from market.trades x where x.listing_id = l.id and x.status = 'completed' and x.auto_closed
                                    and not exists (select 1 from market.reviews r where r.trade_id = x.id)))
           order by (l.status = 'open') desc, l.created_at desc)
    from market.listings l
    where l.seller_id = uid and l.removed_at is null
      and (l.status = 'open' or l.created_at > now() - interval '30 days'
           or exists (select 1 from market.trades x where x.listing_id = l.id and x.ended_at > now() - interval '30 days'))
  ), '[]'::jsonb);
end
$$;

-- Stalls, relationships, operator numbers

-- Both sides answered (a real, confirmed trade).
create or replace function market.both_confirmed(p_trade uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$ select (select count(*) from market.reviews r where r.trade_id = p_trade) = 2 $$;

create or replace function public.market_stalls()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('key', common.public_key(s.u), 'name', accounts.display_name_of(s.u),
                                               'community_code', accounts.community_of(s.u), 'trades', s.n,
                                               'tier', case when s.n >= 15 then 3 when s.n >= 5 then 2 else 1 end)
                            order by s.n desc, common.public_key(s.u)), '[]'::jsonb)
  from (
    select u, count(*) as n
    from (select owner_id as u from market.trades where credited_at is not null
          union all select other_id from market.trades where credited_at is not null) x
    group by u
    order by count(*) desc
    limit 24
  ) s
  where eras.market_open()
$$;

create or replace function social.related(a uuid, b uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (exists (select 1 from social.guestbook g where g.author_id = a and g.house_id = houses.house_of(b) and g.removed_at is null)
          and exists (select 1 from social.guestbook g where g.author_id = b and g.house_id = houses.house_of(a) and g.removed_at is null))
      or exists (select 1 from market.trades t where t.status = 'completed' and market.both_confirmed(t.id)
                 and ((t.owner_id = a and t.other_id = b) or (t.owner_id = b and t.other_id = a)))
$$;

-- Per Calgary day: trades closed that day, and trades whose second answer came that day.
create or replace function market.trade_day_counts(p_day date)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'closed', (select count(*) from market.trades t where t.completed_day = p_day),
    'confirmed', (select count(*) from market.trades t
                  where (select count(*) from market.reviews r where r.trade_id = t.id) = 2
                    and (select max(r.calgary_day) from market.reviews r where r.trade_id = t.id) = p_day)
  )
$$;

-- Operator flags (last 30 days): residents in 2+ disputes, and residents with 4+ confirmed trades among
-- at most 2 different neighbours (a small group trading among themselves).
create or replace function market.trade_flags()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with d as (
    select u, count(*) as n from (
      select reporter_id as u from market.disputes where created_at > now() - interval '30 days'
      union all select subject_id from market.disputes where created_at > now() - interval '30 days'
    ) x group by u having count(*) >= 2
  ),
  c as (
    select u, count(*) as n, count(distinct p) as partners from (
      select t.owner_id as u, t.other_id as p from market.trades t
      where t.completed_day > common.calgary_day(now()) - 30 and market.both_confirmed(t.id)
      union all
      select t.other_id, t.owner_id from market.trades t
      where t.completed_day > common.calgary_day(now()) - 30 and market.both_confirmed(t.id)
    ) x group by u having count(*) >= 4 and count(distinct p) <= 2
  )
  select coalesce(jsonb_agg(f order by f ->> 'reason', f ->> 'name'), '[]'::jsonb) from (
    select jsonb_build_object('key', common.public_key(d.u), 'name', accounts.display_name_of(d.u), 'reason', 'disputes', 'count', d.n) as f from d
    union all
    select jsonb_build_object('key', common.public_key(c.u), 'name', accounts.display_name_of(c.u), 'reason', 'small_group', 'count', c.n) from c
  ) q
$$;

-- ---------------------------------------------------------------------------------------------
-- Live signals: an answer added or taken back reaches both sides at once.

create or replace function market.on_review_live()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  t market.trades;
begin
  select * into t from market.trades where id = coalesce(new.trade_id, old.trade_id);
  if found then
    perform market.live_signal(t.owner_id, t.id, 'trade_update');
    perform market.live_signal(t.other_id, t.id, 'trade_update');
  end if;
  return null;
end
$$;
revoke all on function market.on_review_live() from public;
drop trigger if exists market_review_live on market.reviews;
create trigger market_review_live after insert or delete on market.reviews
for each row execute function market.on_review_live();

-- ---------------------------------------------------------------------------------------------
-- Grants

do $$
declare f text;
begin
  foreach f in array array[
    'market.giver(market.trades)', 'market.answer_of(uuid, uuid)', 'market.pair_limited(market.trades)',
    'market.close_listing_for(market.trades)', 'market.reopen(uuid, boolean)', 'market.both_confirmed(uuid)',
    'market.trade_day_counts(date)', 'market.trade_flags()', 'market.trust_json(uuid)',
    'market.trade_unread(market.trades, uuid)', 'market.trade_json(market.trades, uuid)'
  ] loop
    execute format('revoke all on function %s from public', f);
  end loop;
end $$;

revoke all on function public.market_propose_deal(uuid, integer, text, text, timestamp) from public;
revoke all on function public.market_accept_deal(uuid) from public;
revoke all on function public.market_share_pickup_address(uuid, text, text) from public;
revoke all on function public.market_answer(uuid, text, text) from public;
revoke all on function public.market_undo_answer(uuid) from public;
revoke all on function public.market_didnt_meet(uuid) from public;
revoke all on function public.market_no_show(uuid) from public;
revoke all on function public.market_stalls() from public;
grant execute on function public.market_propose_deal(uuid, integer, text, text, timestamp) to authenticated;
grant execute on function public.market_accept_deal(uuid) to authenticated;
grant execute on function public.market_share_pickup_address(uuid, text, text) to authenticated;
grant execute on function public.market_answer(uuid, text, text) to authenticated;
grant execute on function public.market_undo_answer(uuid) to authenticated;
grant execute on function public.market_didnt_meet(uuid) to authenticated;
grant execute on function public.market_no_show(uuid) to authenticated;
grant execute on function public.market_stalls() to anon, authenticated;
