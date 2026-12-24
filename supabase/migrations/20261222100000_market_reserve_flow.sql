-- Module: market — Karrot-style trade flow without market Materials (requirement.md v2.17 §13.3, §11, §9;
-- docs/market-trade-workflow.md, approved 2026-12-22).
--
--   * The listing names the handover (meet at a safe spot / front-door pickup / either) and an optional
--     preferred safe spot. No date, never an address.
--   * A chat (market.trades, status 'proposed') may carry one optional appointment: either side proposes a
--     Calgary time and a place, the other side OKs it (reminders to both). Only the giver may choose their
--     own front door.
--   * The giver changes the listing state by hand: Open → Reserved (for one chat) → Done (Sold / Given away /
--     Swapped / Found, with who it went to, or someone outside the app). The app asks at the right moments
--     (trade_json.prompt). The picked resident can say "Not me" within 7 days.
--   * Reviews are optional after Done (30 days; revealed when both wrote or after 7 days). 😕 never public.
--   * No Materials from the market. Trust = 👍 received from different neighbours + completed trades.
--   * No-show reports go to the operator only. Closing, removal, blocks, leaving and quiet chats end chats
--     with a reason (end_reason) that both sides see.
--
-- Status of a chat (market.trades.status): 'proposed' = live chat, 'completed' = the chat the item went to,
-- 'cancelled' = ended (see end_reason). 'confirmed' and 'no_show' are no longer used.

-- ---------------------------------------------------------------------------------------------
-- Old three-step flow: calls, helpers and tables that go away

drop function if exists public.market_propose_deal(uuid, integer, text, text, timestamp);
drop function if exists public.market_accept_deal(uuid);
drop function if exists public.market_answer(uuid, text, text);
drop function if exists public.market_undo_answer(uuid);
drop function if exists public.market_didnt_meet(uuid);
drop function if exists public.market_no_show(uuid);
drop function if exists public.market_cancel(uuid);
drop function if exists public.market_create_listing(uuid, text, text, text, integer);
drop function if exists market.auto_close_trades();
drop function if exists market.answer_of(uuid, uuid);
drop function if exists market.pair_limited(market.trades);
drop function if exists market.close_listing_for(market.trades);
drop function if exists market.reopen(uuid, boolean);
drop function if exists market.both_confirmed(uuid);
drop function if exists market.flow_rules();
drop table if exists market.disputes;

-- ---------------------------------------------------------------------------------------------
-- Schema

alter table market.listings
  add column if not exists handover text not null default 'meet' check (handover in ('meet', 'porch', 'either')),
  add column if not exists spot_id text references market.spots (id),
  add column if not exists reserved_trade_id uuid references market.trades (id) on delete set null,
  add column if not exists reserved_at timestamptz,
  add column if not exists reserve_checked_at timestamptz,
  add column if not exists done_trade_id uuid references market.trades (id) on delete set null,
  add column if not exists done_outside boolean not null default false,
  add column if not exists done_at timestamptz,
  add column if not exists done_day date;

alter table market.trades rename column deal_by to appt_by;
alter table market.trades rename column deal_proposed_at to appt_proposed_at;
alter table market.trades rename column deal_agreed_at to appt_ok_at;
alter table market.trades rename column cancelled_by to ended_by;

-- Move pre-launch data to the new model (dev seeds are re-run afterwards).
update market.listings l
   set reserved_trade_id = t.id, reserved_at = coalesce(t.appt_ok_at, now())
  from market.trades t
 where t.listing_id = l.id and t.status = 'confirmed' and l.status = 'open';
update market.listings l
   set done_trade_id = t.id, done_at = coalesce(t.ended_at, now()), done_day = coalesce(t.completed_day, common.calgary_day(now()))
  from market.trades t
 where t.listing_id = l.id and t.status = 'completed';
update market.trades set status = 'proposed' where status = 'confirmed';
update market.trades set status = 'cancelled', ended_at = coalesce(ended_at, now()) where status = 'no_show';

alter table market.trades
  drop column if exists deal_price_cents,
  drop column if exists closed_by,
  drop column if exists auto_closed,
  drop column if exists disputed_at,
  drop column if exists credited_at,
  add column if not exists end_reason text check (end_reason is null or end_reason in
    ('ended', 'not_available', 'listing_closed', 'sold_elsewhere', 'removed', 'blocked', 'left', 'quiet', 'not_me')),
  -- Who cancelled an OK'd appointment, and when (the other side is told).
  add column if not exists appt_cancelled_by uuid references auth.users (id) on delete set null,
  add column if not exists appt_cancelled_at timestamptz,
  -- Who opened a reservation again (giver) or could not make it (receiver), and when.
  add column if not exists released_by uuid references auth.users (id) on delete set null,
  add column if not exists released_at timestamptz,
  -- The receiver said "I picked it up" (front-door pickup) / "Not me" after Done.
  add column if not exists picked_up_at timestamptz,
  add column if not exists not_me_at timestamptz;

update market.trades set end_reason = 'ended' where status = 'cancelled' and end_reason is null;

alter table market.trades drop constraint if exists trades_status_check;
alter table market.trades add constraint trades_status_check check (status in ('proposed', 'completed', 'cancelled'));

-- A chat partner who deletes their account leaves the chat (the other side sees "This neighbour left");
-- the chat itself stays for the listing's owner. (A deleted owner takes their listings and chats along.)
alter table market.trades alter column other_id drop not null;
alter table market.trades drop constraint if exists trades_other_id_fkey;
alter table market.trades add constraint trades_other_id_fkey foreign key (other_id) references auth.users (id) on delete set null;

-- Reviews: 👍 notes written from v2.17 on are shown on the house (M14E); older notes stay private.
alter table market.reviews add column if not exists note_public boolean not null default false;

-- No-show reports go to the operator (optional note), nothing automatic.
alter table market.no_shows
  add column if not exists note text not null default '' check (char_length(note) <= 200),
  add column if not exists created_at timestamptz not null default now();

-- "Tell me if it's available again" on a reserved listing.
create table if not exists market.watchers (
  listing_id uuid not null references market.listings (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (listing_id, user_id)
);
alter table market.watchers enable row level security;

create index if not exists market_listings_done_trade on market.listings (done_trade_id) where done_trade_id is not null;
create index if not exists market_reviews_subject on market.reviews (subject_id) where good;

-- ---------------------------------------------------------------------------------------------
-- Helpers

-- A party of a chat: the owner or the chat partner (null-safe: a partner who left is nobody).
create or replace function market.party(p_trade uuid, p_user uuid)
returns market.trades
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  t market.trades;
begin
  select * into t from market.trades where id = p_trade;
  if not found or p_user is null or (p_user is distinct from t.owner_id and p_user is distinct from t.other_id) then
    raise exception 'trade not found' using errcode = 'P0002';
  end if;
  return t;
end
$$;

-- Signed in, named, in a community and 18+: enough to finish what was started (end a chat, release, mark
-- done, review, report) even when the market is switched off or the resident moved community.
create or replace function market.require_party()
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  uid uuid := talk.require_writer();
begin
  if not market.is_adult(uid) then
    raise exception 'the marketplace is for adults (18+)' using errcode = '42501';
  end if;
  return uid;
end
$$;

-- The person who gets the item.
create or replace function market.receiver(t market.trades)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$ select case when market.giver(t) = t.owner_id then t.other_id else t.owner_id end $$;

-- Either resident blocked the other (social.blocks, the guestbook block, applies to the market too).
create or replace function market.blocked(a uuid, b uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select a is not null and b is not null and exists (
    select 1 from social.blocks x
    where (x.owner_id = a and x.blocked_id = b) or (x.owner_id = b and x.blocked_id = a))
$$;

-- Reviews of a completed trade are revealed when both sides wrote or 7 days after Done.
create or replace function market.revealed(p_trade uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from market.listings l
    where l.done_trade_id = p_trade and l.done_at is not null
      and ((select count(*) from market.reviews r where r.trade_id = p_trade) = 2 or l.done_at < now() - interval '7 days'))
$$;

-- Open a reserved listing again (no notice by itself; callers record who did it).
create or replace function market.release_listing(p_listing uuid)
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  update market.trades set pickup_note = null
   where id = (select reserved_trade_id from market.listings where id = p_listing);
  update market.listings set reserved_trade_id = null, reserved_at = null, reserve_checked_at = null
   where id = p_listing;
$$;

-- End a live chat with a reason; a reservation for it is released and the porch address hidden at once.
create or replace function market.end_chat(p_trade uuid, p_reason text, p_by uuid)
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
     set status = 'cancelled', end_reason = p_reason, ended_by = p_by, ended_at = clock_timestamp(), pickup_note = null
   where id = p_trade and status = 'proposed'
   returning * into t;
  if found and exists (select 1 from market.listings l where l.id = t.listing_id and l.reserved_trade_id = t.id) then
    perform market.release_listing(t.listing_id);
  end if;
  return t;
end
$$;

-- Trust (§13.3 v2.17): 👍 received from different neighbours (revealed reviews of completions that still
-- stand) and completed trades. 😕 and no-show reports are for the operator only and never returned here.
create or replace function market.trust_json(p_user uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with done as (
    select t.id from market.listings l join market.trades t on t.id = l.done_trade_id
    where p_user is not null and p_user in (t.owner_id, t.other_id) and t.not_me_at is null
  ),
  n as (
    select count(distinct r.author_id) as neighbours
    from market.reviews r
    where r.subject_id = p_user and r.good and r.trade_id in (select id from done) and market.revealed(r.trade_id)
  )
  select jsonb_build_object(
    'neighbours', n.neighbours,
    'completed', (select count(*) from done),
    'trusted', n.neighbours >= 5,
    'verified', coalesce(accounts.is_verified(p_user), false)
  ) from n
$$;

-- The meeting time a new appointment starts from (Calgary wall time; see the three-step migration).
-- market.suggest_meet() is kept as it was.

create or replace function market.spot_json(p_spot text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$ select jsonb_build_object('id', s.id, 'name', s.name, 'address', s.address, 'hours', s.hours) from market.spots s where s.id = p_spot $$;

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
    'spot', case when l.spot_id is not null then market.spot_json(l.spot_id) end,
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

-- Unread for a viewer: new messages, a new chat, an appointment proposed / OK'd / cancelled by the other
-- side, a chat ended by someone else, reserved for me or released by the other side, done with me, the
-- giver's after-meeting question, "I picked it up", "Not me".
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
      (g.appt_ok and t.pickup_kind = 'porch' and g.reserved_me and t.status = 'proposed') as porch_ready,
      (g.done_me and (g.i_reviewed and g.they_reviewed or (g.l).done_at < now() - interval '7 days')) as revealed,
      (t.status = 'proposed' and (g.l).status = 'open' and (g.l).done_at is null and (g.l).removed_at is null) as open_chat
    from g
  ),
  k as (
    select h.*,
      (h.porch_ready and t.pickup_note is not null and not h.i_give and t.pickup_reveal_mode = '1h_before'
        and now() < t.meet_at - interval '1 hour') as note_locked
    from h
  )
  select jsonb_build_object(
    'id', t.id,
    'listing_id', t.listing_id,
    'listing_title', (k.l).title,
    'listing_kind', (k.l).kind,
    'listing_price_cents', (k.l).price_cents,
    'listing_handover', (k.l).handover,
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
      'spot', case when t.spot_id is not null then market.spot_json(t.spot_id) end,
      'meet_local', to_char(t.meet_at at time zone 'America/Edmonton', 'Dy Mon FMDD, FMHH12:MI AM'),
      'meet_day', common.calgary_day(t.meet_at),
      'passed', k.meet_passed,
      'expired', not k.appt_ok and k.meet_passed) end,
    'appt_cancelled_by_them', t.appt_cancelled_at is not null and t.appt_cancelled_by is not distinct from k.them and t.appt_proposed_at is null,
    'released_by_them', t.released_at is not null and t.released_by is not distinct from k.them and not k.reserved_me,
    'porch_allowed', (k.l).kind = 'looking' or (k.l).handover in ('porch', 'either'),
    'meet_allowed', (k.l).kind = 'looking' or (k.l).handover in ('meet', 'either'),
    'preferred_spot', case when (k.l).spot_id is not null then market.spot_json((k.l).spot_id) end,
    'pickup_reveal_mode', t.pickup_reveal_mode,
    'pickup_note_locked', k.note_locked,
    'pickup_unlock_local', case when k.note_locked then
      to_char((t.meet_at - interval '1 hour') at time zone 'America/Edmonton', 'Dy Mon FMDD, FMHH12:MI AM') end,
    'pickup_note', case when k.porch_ready and not k.note_locked then t.pickup_note end,
    'can_share_address', k.porch_ready and k.i_give,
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

-- Lock and re-read a chat; refuse a chat that is no longer live.
create or replace function market.live_chat(p_trade uuid, p_user uuid)
returns market.trades
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  t market.trades := market.party(p_trade, p_user);
begin
  perform pg_advisory_xact_lock(hashtextextended('listing:' || t.listing_id::text, 0));
  select * into t from market.trades x where x.id = t.id;
  if t.status <> 'proposed' then raise exception 'this chat has ended' using errcode = '22023'; end if;
  return t;
end
$$;

-- Mark a chat read for one of its residents.
create or replace function market.touch(p_trade uuid, p_user uuid)
returns market.trades
language sql
volatile
security definer
set search_path = ''
as $$
  update market.trades
     set owner_read_at = case when owner_id = p_user then clock_timestamp() else owner_read_at end,
         other_read_at = case when other_id = p_user then clock_timestamp() else other_read_at end
   where id = p_trade
  returning *;
$$;

-- ---------------------------------------------------------------------------------------------
-- Listings

create or replace function public.market_create_listing(action_id uuid, kind text, title text, body text,
                                                        price_cents integer default null, handover text default 'meet',
                                                        spot_id text default null)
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
  h text := case when kind = 'looking' then 'meet' else coalesce(nullif(btrim(handover), ''), 'meet') end;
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
  if h not in ('meet', 'porch', 'either') then
    raise exception 'choose meet, porch or either' using errcode = '22023';
  end if;
  if spot_id is not null and not exists (select 1 from market.spots s where s.id = market_create_listing.spot_id) then
    raise exception 'choose a safe exchange spot' using errcode = '22023';
  end if;
  if market.prohibited(t || ' ' || b) then
    raise exception 'this item cannot be listed (weapons, drugs, alcohol, tobacco/cannabis, animals, recalled items)' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('market:' || uid::text, 0));
  if (select count(*) from market.listings q where q.seller_id = uid and q.calgary_day = today) >= r.listings_per_day then
    raise exception 'that is enough listings for today' using errcode = '54000';
  end if;
  insert into market.listings (seller_id, action_id, kind, title, body, price_cents, community_code, calgary_day, ip_hash, handover, spot_id)
  values (uid, market_create_listing.action_id, kind, t, b, price_cents, accounts.community_of(uid), today, common.request_ip_hash(),
          h, case when kind = 'looking' then null else market_create_listing.spot_id end)
  returning * into l;
  -- A market post still counts as Talk activity (active resident), but earns no Materials (v2.17).
  perform talk.note_activity(uid);
  return jsonb_build_object('listing', market.listing_json(l, uid));
end
$$;

-- The owner closes a listing: every live chat ends ("Listing closed"), a reservation is released.
create or replace function public.market_close_listing(listing_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  l market.listings;
  x market.trades;
begin
  if uid is null then raise exception 'sign in first' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended('listing:' || market_close_listing.listing_id::text, 0));
  select * into l from market.listings q where q.id = market_close_listing.listing_id and q.seller_id = uid and q.removed_at is null;
  if not found then raise exception 'listing not found' using errcode = 'P0002'; end if;
  if l.status <> 'open' then raise exception 'this listing is already closed' using errcode = '22023'; end if;
  for x in select * from market.trades t where t.listing_id = l.id and t.status = 'proposed' loop
    perform market.end_chat(x.id, 'listing_closed', uid);
  end loop;
  update market.listings set status = 'closed', reserved_trade_id = null, reserved_at = null where id = l.id returning * into l;
  delete from market.watchers w where w.listing_id = l.id;
  return market.listing_json(l, uid);
end
$$;

-- Browse: blocked residents never see each other's listings (§13.3 v2.17). Reserved listings stay listed.
create or replace function public.market_listings(scope text default 'near', kind text default null,
                                                  before timestamptz default null, page_size integer default 20)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  mine text := accounts.community_of(uid);
begin
  if not eras.market_open() then
    raise exception 'the market opens when the railway arrives' using errcode = '22023';
  end if;
  if scope is null or scope not in ('near', 'calgary') then raise exception 'unknown scope' using errcode = '22023'; end if;
  if kind is not null and kind not in ('sell', 'free', 'swap', 'looking') then raise exception 'unknown kind' using errcode = '22023'; end if;
  return coalesce((
    select jsonb_agg(market.listing_json(l, uid) order by l.created_at desc, l.id desc)
    from (
      select * from market.listings q
      where q.status = 'open' and market.visible(q, uid) and not market.blocked(uid, q.seller_id)
        and (market_listings.kind is null or q.kind = market_listings.kind)
        and (scope = 'calgary' or mine is null
             or q.community_code = mine or q.community_code in (select communities.neighbours_of(mine)))
        and (before is null or q.created_at < before)
      order by q.created_at desc, q.id desc
      limit least(greatest(coalesce(page_size, 20), 1), 50)
    ) l
  ), '[]'::jsonb);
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
    'spots', market.spots_near(l.community_code, 3),
    'trades', coalesce((select jsonb_agg(market.trade_json(t, uid) order by (t.status = 'proposed') desc, t.created_at desc)
                        from market.trades t where t.listing_id = l.id and uid in (t.owner_id, t.other_id)), '[]'::jsonb)
  );
end
$$;

-- The safe spots nearest to my community (the new-listing form).
create or replace function public.market_my_spots()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  c text := accounts.community_of(uid);
begin
  if uid is null then raise exception 'sign in first' using errcode = '42501'; end if;
  if c is null then
    return (select coalesce(jsonb_agg(market.spot_json(s.id) order by s.id), '[]'::jsonb) from market.spots s);
  end if;
  return market.spots_near(c, 8);
end
$$;

-- My listings (requirement v2.17): open ones first, then closed ones from the last 30 days.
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
             'live_chats', (select count(*) from market.trades x where x.listing_id = l.id and x.status = 'proposed'),
             'reserved_with', (select accounts.display_name_of(market.receiver(x)) from market.trades x where x.id = l.reserved_trade_id),
             'done_with', (select accounts.display_name_of(market.receiver(x)) from market.trades x where x.id = l.done_trade_id),
             -- A question from the app waits for me on one of its chats (reserve, after the meeting, …).
             'needs_me', exists (select 1 from market.trades x where x.listing_id = l.id and x.status = 'proposed'
                                 and (market.trade_json(x, uid) ->> 'prompt') is not null))
           order by (l.status = 'open') desc, l.created_at desc)
    from market.listings l
    where l.seller_id = uid and l.removed_at is null
      and (l.status = 'open' or l.created_at > now() - interval '30 days' or l.done_at > now() - interval '30 days')
  ), '[]'::jsonb);
end
$$;

-- My chats, live first, newest activity first.
create or replace function public.market_my_trades()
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
    select jsonb_agg(market.trade_json(t, uid)
                     order by (t.status = 'proposed') desc,
                              greatest(t.created_at, coalesce(t.ended_at, t.created_at),
                                       coalesce((select max(m.created_at) from market.messages m where m.trade_id = t.id), t.created_at)) desc)
    from market.trades t where uid in (t.owner_id, t.other_id)
  ), '[]'::jsonb);
end
$$;

-- My market state, plus listings I asked about that are available again.
create or replace function public.market_me()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  v boolean;
begin
  if uid is null then
    return jsonb_build_object('open', eras.market_open(), 'signed_in', false, 'unread_count', 0);
  end if;
  v := accounts.is_verified(uid);
  return jsonb_build_object(
    'open', eras.market_open(),
    'signed_in', true,
    'adult', market.is_adult(uid),
    'adult_wording', (select adult_wording from market.rules()),
    'verified', v,
    'can_post', case when v then '["sell","free","swap","looking"]'::jsonb else '[]'::jsonb end,
    'trust', market.trust_json(uid),
    'community_code', accounts.community_of(uid),
    'unread_count', public.market_unread_count(),
    'available_again', coalesce((
      select jsonb_agg(jsonb_build_object('id', l.id, 'title', l.title) order by l.created_at desc)
      from market.watchers w join market.listings l on l.id = w.listing_id
      where w.user_id = uid and l.status = 'open' and l.reserved_trade_id is null and l.done_at is null
        and l.removed_at is null and l.hidden_at is null), '[]'::jsonb)
  );
end
$$;

-- "Tell me if it's available again" on a reserved listing (on), or stop / seen (off).
create or replace function public.market_watch(listing_id uuid, watch boolean)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  l market.listings;
begin
  if uid is null then raise exception 'sign in first' using errcode = '42501'; end if;
  if not coalesce(watch, false) then
    delete from market.watchers w where w.listing_id = market_watch.listing_id and w.user_id = uid;
    return jsonb_build_object('watching', false);
  end if;
  uid := market.require_trader();
  select * into l from market.listings q where q.id = market_watch.listing_id;
  if not found or not market.visible(l, uid) or market.blocked(uid, l.seller_id) then
    raise exception 'listing not found' using errcode = 'P0002';
  end if;
  if l.seller_id = uid then raise exception 'this is your own listing' using errcode = '22023'; end if;
  if l.status <> 'open' or l.reserved_trade_id is null then
    raise exception 'this listing is not reserved' using errcode = '22023';
  end if;
  insert into market.watchers (listing_id, user_id) values (l.id, uid) on conflict do nothing;
  return jsonb_build_object('watching', true);
end
$$;

-- ---------------------------------------------------------------------------------------------
-- Chats

-- Start a chat on a listing (verified 18+). Reserved listings take no new chats; blocked residents none.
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
    insert into market.trades (listing_id, owner_id, other_id, action_id, spot_id, meet_at, calgary_day, owner_read_at, other_read_at)
    values (l.id, l.seller_id, uid, market_start_trade.action_id, null, null, today, clock_timestamp() - interval '1 second', clock_timestamp())
    returning * into t;
  end if;

  insert into market.messages (trade_id, sender_id, action_id, body, calgary_day)
  values (t.id, uid, market_start_trade.action_id, cleaned, today)
  on conflict on constraint messages_sender_id_action_id_key do nothing;

  t := market.touch(t.id, uid);
  return market.trade_json(t, uid);
end
$$;

-- Messages: live chats, and the chat the item went to (to sort out the handover afterwards).
create or replace function public.market_send_message(action_id uuid, trade_id uuid, body text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := market.require_party();
  t market.trades := market.party(trade_id, uid);
  cleaned text := btrim(coalesce(body, ''));
  today date := common.calgary_day(now());
  m market.messages;
begin
  if action_id is null then raise exception 'action id required' using errcode = '22023'; end if;
  if t.status = 'cancelled' or (t.status = 'completed' and t.ended_at < now() - interval '30 days') then
    raise exception 'this chat has ended' using errcode = '22023';
  end if;
  if t.owner_id is null or t.other_id is null then raise exception 'this neighbour left' using errcode = '22023'; end if;
  if char_length(cleaned) not between 1 and 1000 then
    raise exception 'a message is 1 to 1000 characters' using errcode = '22023';
  end if;
  select * into m from market.messages x where x.sender_id = uid and x.action_id = market_send_message.action_id;
  if not found then
    insert into market.messages (trade_id, sender_id, action_id, body, calgary_day)
    values (t.id, uid, market_send_message.action_id, cleaned, today)
    returning * into m;
  end if;
  perform market.touch(t.id, uid);
  return jsonb_build_object(
    'id', m.id,
    'sender_name', accounts.display_name_of(m.sender_id),
    'mine', true,
    'body', m.body,
    'day', m.calgary_day,
    'days_ago', today - m.calgary_day,
    'warnings', to_jsonb(market.scam_warnings(m.body))
  );
end
$$;

-- End a live chat: 'ended' (either side) or 'not_available' (the giver's "Sold / unavailable").
create or replace function public.market_end_chat(trade_id uuid, reason text default 'ended')
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := market.require_party();
  t market.trades := market.live_chat(trade_id, uid);
  why text := coalesce(nullif(btrim(reason), ''), 'ended');
begin
  if why not in ('ended', 'not_available') then raise exception 'unknown reason' using errcode = '22023'; end if;
  if why = 'not_available' and market.giver(t) <> uid then
    raise exception 'only the person handing over the item can say it is not available' using errcode = '42501';
  end if;
  t := market.end_chat(t.id, why, uid);
  t := market.touch(t.id, uid);
  return market.trade_json(t, uid);
end
$$;

-- ---------------------------------------------------------------------------------------------
-- Appointments (optional)

create or replace function public.market_propose_appointment(trade_id uuid, pickup_kind text, spot_id text default null,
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
  v_spot text := case when pickup_kind = 'safe_spot' then market_propose_appointment.spot_id end;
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
  if pickup_kind is null or pickup_kind not in ('safe_spot', 'porch') then
    raise exception 'choose safe_spot or porch' using errcode = '22023';
  end if;
  if pickup_kind = 'porch' then
    if not (l.kind = 'looking' or l.handover in ('porch', 'either')) then
      raise exception 'this listing is for meeting at a safe spot' using errcode = '22023';
    end if;
    -- The giver's own front door: only the giver chooses it (the other side may keep it while changing the time).
    if market.giver(t) <> uid and not (t.pickup_kind = 'porch' and t.appt_proposed_at is not null) then
      raise exception 'only the person handing over the item can choose front-door pickup' using errcode = '42501';
    end if;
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
  update market.trades
     set appt_by = uid,
         appt_proposed_at = clock_timestamp(),
         appt_ok_at = null,
         appt_cancelled_by = null,
         appt_cancelled_at = null,
         pickup_kind = market_propose_appointment.pickup_kind,
         spot_id = v_spot,
         meet_at = v_meet,
         pickup_note = null,
         pickup_reveal_mode = 'now',
         picked_up_at = null
   where id = t.id;
  t := market.touch(t.id, uid);
  return market.trade_json(t, uid);
end
$$;

create or replace function public.market_ok_appointment(trade_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := market.require_trader();
  t market.trades := market.live_chat(trade_id, uid);
  l market.listings;
begin
  if t.appt_proposed_at is null or t.meet_at is null or t.appt_ok_at is not null then
    raise exception 'there is no appointment to OK' using errcode = '22023';
  end if;
  if t.appt_by = uid then raise exception 'the other side OKs your appointment' using errcode = '22023'; end if;
  if t.meet_at <= now() then raise exception 'that time has passed — propose another' using errcode = '22023'; end if;
  select * into l from market.listings q where q.id = t.listing_id;
  if l.status <> 'open' or l.removed_at is not null or l.hidden_at is not null then
    raise exception 'this listing is not open for new appointments' using errcode = '22023';
  end if;
  if l.reserved_trade_id is not null and l.reserved_trade_id <> t.id then
    raise exception 'this listing is reserved for another neighbour' using errcode = '22023';
  end if;
  update market.trades set appt_ok_at = clock_timestamp() where id = t.id;
  t := market.touch(t.id, uid);
  return market.trade_json(t, uid);
end
$$;

-- Cancel the appointment (proposed or OK'd); the other side is told (chat, and one email for an OK'd one).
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
     set appt_by = null, appt_proposed_at = null, appt_ok_at = null, meet_at = null, spot_id = null,
         pickup_note = null, picked_up_at = null,
         appt_cancelled_by = uid, appt_cancelled_at = clock_timestamp()
   where id = t.id;
  t := market.touch(t.id, uid);
  return market.trade_json(t, uid);
end
$$;

-- The giver shares a one-time porch address: only for the reserved receiver who OK'd a front-door appointment.
create or replace function public.market_share_pickup_address(trade_id uuid, pickup_note text, reveal_mode text default 'now')
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := market.require_party();
  t market.trades := market.live_chat(trade_id, uid);
  v_note text := nullif(btrim(coalesce(pickup_note, '')), '');
  v_mode text := coalesce(nullif(btrim(reveal_mode), ''), 'now');
begin
  if market.giver(t) <> uid then raise exception 'only the person handing over the item shares a porch address' using errcode = '42501'; end if;
  if t.pickup_kind <> 'porch' or t.appt_ok_at is null or t.meet_at is null then
    raise exception 'agree on a front-door appointment first' using errcode = '22023';
  end if;
  if not exists (select 1 from market.listings l where l.id = t.listing_id and l.reserved_trade_id = t.id) then
    raise exception 'reserve the listing for this neighbour first' using errcode = '22023';
  end if;
  if v_mode not in ('now', '1h_before') then raise exception 'choose now or 1h_before' using errcode = '22023'; end if;
  if v_note is null or char_length(v_note) > 300 then
    raise exception 'pickup details are 1 to 300 characters' using errcode = '22023';
  end if;
  update market.trades set pickup_note = v_note, pickup_reveal_mode = v_mode where id = t.id;
  t := market.touch(t.id, uid);
  return market.trade_json(t, uid);
end
$$;

-- ---------------------------------------------------------------------------------------------
-- Reserved / Done

create or replace function public.market_reserve(trade_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := market.require_trader();
  t market.trades := market.live_chat(trade_id, uid);
  l market.listings;
begin
  if market.giver(t) <> uid then raise exception 'only the person handing over the item reserves it' using errcode = '42501'; end if;
  if t.other_id is null then raise exception 'this neighbour left' using errcode = '22023'; end if;
  select * into l from market.listings q where q.id = t.listing_id;
  if l.status <> 'open' or l.removed_at is not null or l.done_at is not null or l.hidden_at is not null then
    raise exception 'this listing is not open' using errcode = '22023';
  end if;
  if l.reserved_trade_id = t.id then return market.trade_json(t, uid); end if;
  if l.reserved_trade_id is not null then
    raise exception 'reserved for % — open it again first',
      coalesce((select accounts.display_name_of(market.receiver(x)) from market.trades x where x.id = l.reserved_trade_id), 'another neighbour')
      using errcode = '22023';
  end if;
  update market.listings set reserved_trade_id = t.id, reserved_at = clock_timestamp(), reserve_checked_at = null where id = l.id;
  update market.trades set released_by = null, released_at = null where id = t.id;
  t := market.touch(t.id, uid);
  return market.trade_json(t, uid);
end
$$;

-- Open a reservation again: the giver un-reserves, or the receiver can't make it (which also cancels the
-- appointment). The other side is told.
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
       set appt_by = null, appt_proposed_at = null, appt_ok_at = null, meet_at = null, spot_id = null, picked_up_at = null,
           appt_cancelled_by = uid, appt_cancelled_at = clock_timestamp()
     where id = t.id;
  end if;
  t := market.touch(t.id, uid);
  return market.trade_json(t, uid);
end
$$;

-- The giver after the appointment: it didn't happen (or the item was not picked up). The listing opens
-- again and the appointment is cleared; the chat stays.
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
     set appt_by = null, appt_proposed_at = null, appt_ok_at = null, meet_at = null, spot_id = null,
         pickup_note = null, picked_up_at = null,
         appt_cancelled_by = case when meet_at > now() then uid else appt_cancelled_by end,
         appt_cancelled_at = case when meet_at > now() then clock_timestamp() else appt_cancelled_at end
   where id = t.id;
  t := market.touch(t.id, uid);
  return market.trade_json(t, uid);
end
$$;

-- "Still reserved?" → keep: asked once per reservation.
create or replace function public.market_keep_reserved(trade_id uuid)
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
  update market.listings set reserve_checked_at = clock_timestamp() where id = t.listing_id and reserved_trade_id = t.id;
  if not found then raise exception 'this listing is not reserved for this chat' using errcode = '22023'; end if;
  t := market.touch(t.id, uid);
  return market.trade_json(t, uid);
end
$$;

-- The receiver of a front-door pickup: "I picked it up" (asks the giver to mark it done).
create or replace function public.market_picked_up(trade_id uuid)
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
  if market.receiver(t) <> uid then raise exception 'only the person receiving the item says this' using errcode = '42501'; end if;
  if not exists (select 1 from market.listings l where l.id = t.listing_id and l.reserved_trade_id = t.id) then
    raise exception 'this listing is not reserved for you' using errcode = '22023';
  end if;
  update market.trades set picked_up_at = coalesce(picked_up_at, clock_timestamp()) where id = t.id;
  t := market.touch(t.id, uid);
  return market.trade_json(t, uid);
end
$$;

-- Done: the giver marks the listing Sold / Given away / Swapped / Found with the chat it went to, or with
-- nobody (someone outside the app; on a "looking for" listing the owner may mark it found that way).
create or replace function public.market_complete(listing_id uuid, trade_id uuid default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := market.require_party();
  l market.listings;
  t market.trades;
  x market.trades;
begin
  perform pg_advisory_xact_lock(hashtextextended('listing:' || market_complete.listing_id::text, 0));
  select * into l from market.listings q where q.id = market_complete.listing_id;
  if not found or l.removed_at is not null then raise exception 'listing not found' using errcode = 'P0002'; end if;
  if l.status <> 'open' or l.done_at is not null then raise exception 'this listing is already closed' using errcode = '22023'; end if;
  if market_complete.trade_id is null then
    if l.seller_id <> uid then raise exception 'listing not found' using errcode = 'P0002'; end if;
  else
    select * into t from market.trades q where q.id = market_complete.trade_id and q.listing_id = l.id;
    if not found or uid not in (t.owner_id, t.other_id) then raise exception 'trade not found' using errcode = 'P0002'; end if;
    if t.status <> 'proposed' then raise exception 'this chat has ended' using errcode = '22023'; end if;
    if market.giver(t) <> uid then
      raise exception 'only the person handing over the item marks it done' using errcode = '42501';
    end if;
    if t.other_id is null then raise exception 'this neighbour left' using errcode = '22023'; end if;
  end if;
  update market.listings
     set status = 'closed', done_trade_id = t.id, done_outside = (t.id is null), done_at = clock_timestamp(),
         done_day = common.calgary_day(now()), reserved_trade_id = null, reserved_at = null
   where id = l.id
   returning * into l;
  if t.id is not null then
    update market.trades set status = 'completed', ended_at = clock_timestamp(), completed_day = common.calgary_day(now())
     where id = t.id;
    t := market.touch(t.id, uid);
  end if;
  for x in select * from market.trades q where q.listing_id = l.id and q.status = 'proposed' loop
    perform market.end_chat(x.id, 'sold_elsewhere', null);
  end loop;
  delete from market.watchers w where w.listing_id = l.id;
  return jsonb_build_object('listing', market.listing_json(l, uid),
                            'trade', case when t.id is not null then market.trade_json(t, uid) end);
end
$$;

-- The picked resident: "Not me" (within 7 days). The listing opens again and the operator sees a flag.
create or replace function public.market_not_me(trade_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := market.require_party();
  t market.trades := market.party(trade_id, uid);
  l market.listings;
begin
  perform pg_advisory_xact_lock(hashtextextended('listing:' || t.listing_id::text, 0));
  select * into l from market.listings q where q.id = t.listing_id;
  if l.done_trade_id is distinct from t.id or market.receiver(t) <> uid then
    raise exception 'nothing to change on this trade' using errcode = '22023';
  end if;
  if l.done_at < now() - interval '7 days' then raise exception 'the time to say this has passed' using errcode = '22023'; end if;
  delete from market.reviews r where r.trade_id = t.id;
  update market.trades
     set status = 'cancelled', end_reason = 'not_me', ended_by = uid, ended_at = clock_timestamp(), not_me_at = clock_timestamp(),
         completed_day = null
   where id = t.id;
  update market.listings
     set status = case when removed_at is null then 'open' else status end, done_trade_id = null, done_outside = false,
         done_at = null, done_day = null
   where id = l.id;
  t := market.touch(t.id, uid);
  return market.trade_json(t, uid);
end
$$;

-- ---------------------------------------------------------------------------------------------
-- Reviews and no-show reports

create or replace function public.market_review(trade_id uuid, good boolean, note text default '')
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := market.require_party();
  t market.trades := market.party(trade_id, uid);
  them uuid := case when t.owner_id = uid then t.other_id else t.owner_id end;
  n text := btrim(coalesce(note, ''));
  l market.listings;
  inserted integer;
begin
  if good is null then raise exception 'say 👍 or 😕' using errcode = '22023'; end if;
  if char_length(n) > 200 then raise exception 'a note is at most 200 characters' using errcode = '22023'; end if;
  select * into l from market.listings q where q.id = t.listing_id;
  if l.done_trade_id is distinct from t.id or t.not_me_at is not null then
    raise exception 'you can review once the trade is done' using errcode = '22023';
  end if;
  if them is null then raise exception 'this neighbour left' using errcode = '22023'; end if;
  if l.done_at < now() - interval '30 days' then raise exception 'the time to review this trade has passed' using errcode = '22023'; end if;
  insert into market.reviews (trade_id, author_id, subject_id, good, note, calgary_day, note_public)
  values (t.id, uid, them, good, n, common.calgary_day(now()), good and n <> '')
  on conflict do nothing;
  get diagnostics inserted = row_count;
  if inserted = 0 then raise exception 'you already reviewed this trade' using errcode = '22023'; end if;
  t := market.touch(t.id, uid);
  return market.trade_json(t, uid);
end
$$;

-- No-show report after an OK'd appointment's time: to the operator only (no automatic penalty, v2.17).
create or replace function public.market_report_no_show(trade_id uuid, note text default '')
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := market.require_party();
  t market.trades := market.party(trade_id, uid);
  them uuid := case when t.owner_id = uid then t.other_id else t.owner_id end;
  n text := btrim(coalesce(note, ''));
begin
  if char_length(n) > 200 then raise exception 'a note is at most 200 characters' using errcode = '22023'; end if;
  if t.appt_ok_at is null or t.meet_at is null or t.meet_at > now() then
    raise exception 'you can report a no-show after an agreed appointment time' using errcode = '22023';
  end if;
  if t.meet_at < now() - interval '30 days' or them is null then
    raise exception 'this appointment can no longer be reported' using errcode = '22023';
  end if;
  insert into market.no_shows (trade_id, reporter_id, subject_id, calgary_day, note)
  values (t.id, uid, them, common.calgary_day(now()), n)
  on conflict do nothing;
  t := market.touch(t.id, uid);
  return market.trade_json(t, uid);
end
$$;

-- ---------------------------------------------------------------------------------------------
-- Moderation, blocks, leaving, time

-- Operator removal: every chat ends ("Removed by the MakeCalgaryTalk team").
create or replace function market.remove_listing(p_listing uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  l market.listings;
  x market.trades;
begin
  update market.listings set removed_at = coalesce(removed_at, now()), status = 'closed', reserved_trade_id = null, reserved_at = null
   where id = p_listing returning * into l;
  if not found then raise exception 'listing not found' using errcode = 'P0002'; end if;
  for x in select * from market.trades t where t.listing_id = l.id and t.status = 'proposed' loop
    perform market.end_chat(x.id, 'removed', null);
  end loop;
  update market.trades set pickup_note = null where listing_id = l.id;
  delete from market.watchers w where w.listing_id = l.id;
  -- Listings posted before v2.17 may have earned Materials.
  perform materials.revoke(l.seller_id, 'market_post', l.id);
end
$$;

-- A guestbook block ends live chats between the two at once, silently (no unread for either side).
create or replace function market.on_social_block()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  x market.trades;
begin
  for x in
    select * from market.trades t
    where t.status = 'proposed'
      and ((t.owner_id = new.owner_id and t.other_id = new.blocked_id) or (t.owner_id = new.blocked_id and t.other_id = new.owner_id))
  loop
    perform market.end_chat(x.id, 'blocked', null);
    update market.trades set owner_read_at = clock_timestamp(), other_read_at = clock_timestamp() where id = x.id;
  end loop;
  delete from market.watchers w
   using market.listings l
   where w.listing_id = l.id
     and ((w.user_id = new.owner_id and l.seller_id = new.blocked_id) or (w.user_id = new.blocked_id and l.seller_id = new.owner_id));
  return null;
end
$$;
revoke all on function market.on_social_block() from public;
drop trigger if exists market_social_block on social.blocks;
create trigger market_social_block after insert on social.blocks
for each row execute function market.on_social_block();

-- A chat partner deleted their account (other_id set to null by the foreign key): the chat ends as "left".
create or replace function market.on_partner_left()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.other_id is not null and new.other_id is null then
    if new.status = 'proposed' then
      new.status := 'cancelled';
      new.end_reason := 'left';
      new.ended_at := clock_timestamp();
    end if;
    new.pickup_note := null;
  end if;
  return new;
end
$$;
revoke all on function market.on_partner_left() from public;
drop trigger if exists market_partner_left on market.trades;
create trigger market_partner_left before update of other_id on market.trades
for each row execute function market.on_partner_left();

create or replace function market.on_partner_left_after()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.other_id is not null and new.other_id is null then
    update market.listings set reserved_trade_id = null, reserved_at = null, reserve_checked_at = null
     where reserved_trade_id = new.id;
  end if;
  return null;
end
$$;
revoke all on function market.on_partner_left_after() from public;
drop trigger if exists market_partner_left_after on market.trades;
create trigger market_partner_left_after after update of other_id on market.trades
for each row execute function market.on_partner_left_after();

-- Hourly: quiet chats end, porch addresses are erased, old messages go.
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
     and ended_at is not null
     and ended_at < now() - interval '24 hours';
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
revoke all on function market.purge_expired_data() from public;

-- ---------------------------------------------------------------------------------------------
-- Stalls, relationships, operator numbers

-- Stalls on the map (§13.3 v2.17): residents with the most 👍 from different neighbours in 90 days.
create or replace function public.market_stalls()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('key', common.public_key(s.u), 'name', accounts.display_name_of(s.u),
                                               'community_code', accounts.community_of(s.u), 'neighbours', s.n,
                                               'tier', case when s.n >= 15 then 3 when s.n >= 5 then 2 else 1 end)
                            order by s.n desc, common.public_key(s.u)), '[]'::jsonb)
  from (
    select r.subject_id as u, count(distinct r.author_id) as n
    from market.reviews r
    join market.listings l on l.done_trade_id = r.trade_id
    join market.trades t on t.id = r.trade_id
    where r.good and t.not_me_at is null and l.done_at > now() - interval '90 days' and market.revealed(r.trade_id)
    group by r.subject_id
    order by count(distinct r.author_id) desc
    limit 24
  ) s
  where eras.market_open()
$$;

-- social: a completed trade between the two is a relationship (decoration gifts, §14).
create or replace function social.related(a uuid, b uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (exists (select 1 from social.guestbook g where g.author_id = a and g.house_id = houses.house_of(b) and g.removed_at is null)
          and exists (select 1 from social.guestbook g where g.author_id = b and g.house_id = houses.house_of(a) and g.removed_at is null))
      or exists (select 1 from market.listings l join market.trades t on t.id = l.done_trade_id
                 where t.not_me_at is null
                   and ((t.owner_id = a and t.other_id = b) or (t.owner_id = b and t.other_id = a)))
$$;

-- Per Calgary day: listings completed with a neighbour, and reviews written.
create or replace function market.trade_day_counts(p_day date)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'completed', (select count(*) from market.listings l where l.done_day = p_day and l.done_trade_id is not null),
    'reviewed', (select count(distinct r.trade_id) from market.reviews r where r.calgary_day = p_day)
  )
$$;

-- Operator flags (last 30 days): 👍 inside a small group (4+ received from at most 2 neighbours), "Not me"
-- taps against a giver, and 2+ no-show reports against a resident.
create or replace function market.trade_flags()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with g as (
    select r.subject_id as u, count(*) as n
    from market.reviews r
    where r.good and r.created_at > now() - interval '30 days'
    group by r.subject_id
    having count(*) >= 4 and count(distinct r.author_id) <= 2
  ),
  nm as (
    select market.giver(t) as u, count(*) as n
    from market.trades t
    where t.not_me_at > now() - interval '30 days'
    group by market.giver(t)
  ),
  ns as (
    select n.subject_id as u, count(*) as n
    from market.no_shows n
    where n.created_at > now() - interval '30 days'
    group by n.subject_id
    having count(*) >= 2
  )
  select coalesce(jsonb_agg(f order by f ->> 'reason', f ->> 'name'), '[]'::jsonb) from (
    select jsonb_build_object('key', common.public_key(g.u), 'name', accounts.display_name_of(g.u), 'reason', 'small_group', 'count', g.n) as f from g
    union all
    select jsonb_build_object('key', common.public_key(nm.u), 'name', accounts.display_name_of(nm.u), 'reason', 'not_me', 'count', nm.n) from nm where nm.u is not null
    union all
    select jsonb_build_object('key', common.public_key(ns.u), 'name', accounts.display_name_of(ns.u), 'reason', 'no_shows', 'count', ns.n) from ns
  ) q
$$;

-- ---------------------------------------------------------------------------------------------
-- Live signals: a listing change (reserved, open again, done, closed) reaches every chat on it.

create or replace function market.on_listing_live()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  x market.trades;
begin
  if (old.status, old.reserved_trade_id, old.done_trade_id, old.done_at, old.hidden_at, old.removed_at)
     is not distinct from (new.status, new.reserved_trade_id, new.done_trade_id, new.done_at, new.hidden_at, new.removed_at) then
    return null;
  end if;
  for x in select * from market.trades t where t.listing_id = new.id and (t.status = 'proposed' or t.id = new.done_trade_id or t.id = old.done_trade_id) loop
    perform market.live_signal(x.owner_id, x.id, 'trade_update');
    perform market.live_signal(x.other_id, x.id, 'trade_update');
  end loop;
  return null;
end
$$;
revoke all on function market.on_listing_live() from public;
drop trigger if exists market_listing_live on market.listings;
create trigger market_listing_live after update on market.listings
for each row execute function market.on_listing_live();

-- ---------------------------------------------------------------------------------------------
-- Grants

do $$
declare f text;
begin
  foreach f in array array[
    'market.party(uuid, uuid)', 'market.require_party()', 'market.receiver(market.trades)', 'market.blocked(uuid, uuid)',
    'market.revealed(uuid)', 'market.release_listing(uuid)', 'market.end_chat(uuid, text, uuid)', 'market.trust_json(uuid)',
    'market.spot_json(text)', 'market.listing_json(market.listings, uuid)', 'market.trade_unread(market.trades, uuid)',
    'market.trade_json(market.trades, uuid)', 'market.live_chat(uuid, uuid)', 'market.touch(uuid, uuid)',
    'market.remove_listing(uuid)', 'market.trade_day_counts(date)', 'market.trade_flags()'
  ] loop
    execute format('revoke all on function %s from public', f);
  end loop;
end $$;

do $$
declare f text;
begin
  foreach f in array array[
    'public.market_create_listing(uuid, text, text, text, integer, text, text)',
    'public.market_close_listing(uuid)',
    'public.market_my_spots()',
    'public.market_my_listings()',
    'public.market_my_trades()',
    'public.market_watch(uuid, boolean)',
    'public.market_start_trade(uuid, uuid, text)',
    'public.market_send_message(uuid, uuid, text)',
    'public.market_end_chat(uuid, text)',
    'public.market_propose_appointment(uuid, text, text, timestamp)',
    'public.market_ok_appointment(uuid)',
    'public.market_cancel_appointment(uuid)',
    'public.market_share_pickup_address(uuid, text, text)',
    'public.market_reserve(uuid)',
    'public.market_release(uuid)',
    'public.market_didnt_happen(uuid)',
    'public.market_keep_reserved(uuid)',
    'public.market_picked_up(uuid)',
    'public.market_complete(uuid, uuid)',
    'public.market_not_me(uuid)',
    'public.market_review(uuid, boolean, text)',
    'public.market_report_no_show(uuid, text)'
  ] loop
    execute format('revoke all on function %s from public', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

revoke all on function public.market_listings(text, text, timestamptz, integer) from public;
revoke all on function public.market_listing(uuid) from public;
revoke all on function public.market_me() from public;
revoke all on function public.market_stalls() from public;
grant execute on function public.market_listings(text, text, timestamptz, integer) to anon, authenticated;
grant execute on function public.market_listing(uuid) to anon, authenticated;
grant execute on function public.market_me() to anon, authenticated;
grant execute on function public.market_stalls() to anon, authenticated;
