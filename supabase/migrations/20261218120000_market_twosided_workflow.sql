-- Module: market — two-sided confirmation workflow, post-mutual-confirm porch address sharing,
-- 48-hour post-meeting auto-complete, and coarse seller response-time bucket (requirement.md v2.10 §13.3).

-- 1. Two-sided agreement timestamps on market.trades.
alter table market.trades
  add column if not exists deal_requested_at timestamptz,
  add column if not exists deal_accepted_at timestamptz,
  add column if not exists pickup_proposed_at timestamptz,
  add column if not exists pickup_confirmed_at timestamptz;

-- 2. Coarse seller response-time bucket (3+ first-reply samples only; never exposes activity timestamps).
create or replace function market.reply_bucket(p_user uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  with samples as (
    select extract(epoch from (owner_first - buyer_first)) as secs
    from (
      select
        t.id,
        (select min(m.created_at) from market.messages m where m.trade_id = t.id and m.sender_id = t.other_id) as buyer_first,
        (select min(m.created_at) from market.messages m where m.trade_id = t.id and m.sender_id = t.owner_id) as owner_first
      from market.trades t
      where t.owner_id = p_user
      order by t.created_at desc
      limit 20
    ) x
    where buyer_first is not null and owner_first is not null and owner_first >= buyer_first
  ),
  agg as (
    select count(*) as n, avg(secs) as avg_secs from samples
  )
  select case
    when n < 3 then null
    when avg_secs <= 3600 then 'hour'
    when avg_secs <= 86400 then 'same_day'
    else 'few_days'
  end
  from agg
$$;

revoke all on function market.reply_bucket(uuid) from public;

-- Include coarse seller_reply_bucket in listing_json.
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

-- 3. Unread check includes incoming messages and pending two-sided actions.
create or replace function market.trade_unread(t market.trades, p_viewer uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select t.status in ('proposed', 'confirmed') and (
    exists (
      select 1 from market.messages m
      where m.trade_id = t.id
        and m.sender_id <> p_viewer
        and m.created_at > (case when t.owner_id = p_viewer then t.owner_read_at else t.other_read_at end)
    )
    or (t.owner_id = p_viewer and t.status = 'proposed' and t.created_at > t.owner_read_at)
    or (t.other_id = p_viewer and t.deal_requested_at is not null and t.deal_accepted_at is null and t.deal_requested_at > t.other_read_at)
    or (t.owner_id = p_viewer and t.deal_accepted_at is not null and t.deal_accepted_at > t.owner_read_at)
    or (t.other_id = p_viewer and t.pickup_proposed_at is not null and t.pickup_confirmed_at is null and t.pickup_proposed_at > t.other_read_at)
    or (t.owner_id = p_viewer and t.pickup_confirmed_at is not null and t.pickup_confirmed_at > t.owner_read_at)
  )
$$;

-- 4. Enriched trade_json with explicit stage, meet_passed, and strict post-mutual-confirm pickup_note visibility.
create or replace function market.trade_json(t market.trades, p_viewer uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', t.id,
    'listing_id', t.listing_id,
    'listing_title', (select l.title from market.listings l where l.id = t.listing_id),
    'role', case when t.owner_id = p_viewer then 'owner' else 'other' end,
    'with_name', accounts.display_name_of(case when t.owner_id = p_viewer then t.other_id else t.owner_id end),
    'with_trust', market.trust_json(case when t.owner_id = p_viewer then t.other_id else t.owner_id end),
    'with_reply_bucket', market.reply_bucket(case when t.owner_id = p_viewer then t.other_id else t.owner_id end),
    'spot', case when t.spot_id is not null then
      (select jsonb_build_object('id', s.id, 'name', s.name, 'address', s.address, 'hours', s.hours)
       from market.spots s where s.id = t.spot_id)
      else null end,
    'meet_at', t.meet_at,
    'meet_local', case when t.meet_at is not null then
      to_char(t.meet_at at time zone 'America/Edmonton', 'Dy Mon FMDD, FMHH12:MI AM')
      else null end,
    'meet_day', case when t.meet_at is not null then common.calgary_day(t.meet_at) else null end,
    'meet_passed', (t.meet_at is not null and t.meet_at <= now()),
    'pickup_kind', t.pickup_kind,
    'pickup_note', case when t.status = 'confirmed' and t.pickup_confirmed_at is not null then t.pickup_note else null end,
    'status', t.status,
    'stage', case
      when t.status in ('completed', 'cancelled', 'no_show') then t.status
      when t.status = 'proposed' and t.deal_requested_at is not null then 'deal_requested'
      when t.status = 'proposed' then 'chatting'
      when t.pickup_confirmed_at is not null then 'pickup_confirmed'
      when t.pickup_proposed_at is not null then 'pickup_proposed'
      else 'deal_accepted'
    end,
    'i_done', case when t.owner_id = p_viewer then t.owner_done else t.other_done end,
    'they_done', case when t.owner_id = p_viewer then t.other_done else t.owner_done end,
    'i_reviewed', exists (select 1 from market.reviews r where r.trade_id = t.id and r.author_id = p_viewer),
    'they_reviewed', exists (select 1 from market.reviews r where r.trade_id = t.id and r.author_id <> p_viewer),
    'i_reported_no_show', exists (select 1 from market.no_shows n where n.trade_id = t.id and n.reporter_id = p_viewer),
    'message_count', (select count(*) from market.messages m where m.trade_id = t.id),
    'last_message', (select m.body from market.messages m where m.trade_id = t.id order by m.created_at desc, m.id desc limit 1),
    'unread', market.trade_unread(t, p_viewer)
  )
$$;

-- 5. Step 2a: Seller sends deal confirmation request to buyer.
create or replace function public.market_request_deal(trade_id uuid)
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
  if t.owner_id <> uid then raise exception 'only the seller can send a deal confirmation' using errcode = '42501'; end if;
  if t.status <> 'proposed' then raise exception 'this trade is already confirmed or closed' using errcode = '22023'; end if;
  update market.trades
     set deal_requested_at = clock_timestamp(),
         owner_read_at = clock_timestamp()
   where id = t.id
   returning * into t;
  return market.trade_json(t, uid);
end
$$;

-- 6. Step 2b: Buyer accepts the deal confirmation request.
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
  if t.other_id <> uid then raise exception 'only the buyer can accept the deal confirmation' using errcode = '42501'; end if;
  if t.status <> 'proposed' or t.deal_requested_at is null then
    raise exception 'wait for the seller to send deal confirmation first' using errcode = '22023';
  end if;
  update market.trades
     set status = 'confirmed',
         deal_accepted_at = clock_timestamp(),
         other_read_at = clock_timestamp()
   where id = t.id
   returning * into t;
  return market.trade_json(t, uid);
end
$$;

-- 7. Step 3a: Seller proposes meeting place (public safe spot OR porch — no address yet!) and time.
create or replace function public.market_propose_pickup(trade_id uuid, pickup_kind text, spot_id text default null,
                                                        meet_local timestamp default null)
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
  v_meet timestamptz := case when meet_local is not null then meet_local at time zone 'America/Edmonton' else null end;
  v_spot text := case when pickup_kind = 'safe_spot' then market_propose_pickup.spot_id else null end;
begin
  select * into r from market.rules();
  if t.owner_id <> uid then raise exception 'only the seller proposes the pickup place' using errcode = '42501'; end if;
  if t.status <> 'confirmed' then raise exception 'both sides must confirm the deal first' using errcode = '22023'; end if;
  if pickup_kind is null or pickup_kind not in ('safe_spot', 'porch') then
    raise exception 'choose safe_spot or porch' using errcode = '22023';
  end if;
  if pickup_kind = 'safe_spot' and (v_spot is null or not exists (select 1 from market.spots s where s.id = v_spot)) then
    raise exception 'choose a safe exchange spot' using errcode = '22023';
  end if;
  if v_meet is null or v_meet <= now() or v_meet > now() + make_interval(days => r.meet_within_days) then
    raise exception 'choose a time within the next 30 days' using errcode = '22023';
  end if;
  update market.trades
     set pickup_kind = market_propose_pickup.pickup_kind,
         spot_id = v_spot,
         meet_at = v_meet,
         pickup_note = null,
         pickup_proposed_at = clock_timestamp(),
         pickup_confirmed_at = null,
         owner_read_at = clock_timestamp()
   where id = t.id
   returning * into t;
  return market.trade_json(t, uid);
end
$$;

-- 8. Step 3b: Buyer confirms the proposed meeting place & time.
create or replace function public.market_confirm_pickup(trade_id uuid)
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
  if t.other_id <> uid then raise exception 'only the buyer confirms the proposed meeting' using errcode = '42501'; end if;
  if t.status <> 'confirmed' or t.pickup_proposed_at is null then
    raise exception 'no pickup proposal to confirm' using errcode = '22023';
  end if;
  update market.trades
     set pickup_confirmed_at = clock_timestamp(),
         other_read_at = clock_timestamp()
   where id = t.id
   returning * into t;
  return market.trade_json(t, uid);
end
$$;

-- 9. Step 3c: Buyer requests a different place or time.
create or replace function public.market_reject_pickup(trade_id uuid)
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
  if t.other_id <> uid then raise exception 'only the buyer can request another place or time' using errcode = '42501'; end if;
  if t.status <> 'confirmed' or t.pickup_proposed_at is null then
    raise exception 'no pickup proposal to change' using errcode = '22023';
  end if;
  update market.trades
     set spot_id = null,
         meet_at = null,
         pickup_note = null,
         pickup_proposed_at = null,
         pickup_confirmed_at = null,
         other_read_at = clock_timestamp()
   where id = t.id
   returning * into t;
  return market.trade_json(t, uid);
end
$$;

-- 10. Step 4: Seller shares one-time porch pickup address ONLY after both sides confirmed the meeting!
create or replace function public.market_share_pickup_address(trade_id uuid, pickup_note text)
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
begin
  if t.owner_id <> uid then raise exception 'only the seller shares porch pickup details' using errcode = '42501'; end if;
  if t.status <> 'confirmed' or t.pickup_confirmed_at is null then
    raise exception 'both sides must confirm the meeting before sharing a pickup address' using errcode = '22023';
  end if;
  if t.pickup_kind <> 'porch' then
    raise exception 'pickup address is only for porch pickup' using errcode = '22023';
  end if;
  if v_note is null or char_length(v_note) > 300 then
    raise exception 'pickup details are 1 to 300 characters' using errcode = '22023';
  end if;
  update market.trades
     set pickup_note = v_note,
         owner_read_at = clock_timestamp()
   where id = t.id
   returning * into t;
  return market.trade_json(t, uid);
end
$$;

-- Backwards-compatible market_confirm & market_set_pickup keep timestamps aligned.
create or replace function public.market_confirm(trade_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := market.require_trader();
  t market.trades := market.party(trade_id, uid);
  ts timestamptz := clock_timestamp();
begin
  if t.owner_id <> uid then raise exception 'only the listing''s owner confirms' using errcode = '42501'; end if;
  if t.status <> 'proposed' then raise exception 'this trade is not waiting for confirmation' using errcode = '22023'; end if;
  if t.meet_at is not null and t.meet_at <= now() then raise exception 'that time has passed; ask for a new one' using errcode = '22023'; end if;
  update market.trades
     set status = 'confirmed',
         deal_requested_at = coalesce(deal_requested_at, ts),
         deal_accepted_at = coalesce(deal_accepted_at, ts),
         pickup_proposed_at = case when spot_id is not null then coalesce(pickup_proposed_at, ts) else pickup_proposed_at end,
         pickup_confirmed_at = case when spot_id is not null then coalesce(pickup_confirmed_at, ts) else pickup_confirmed_at end,
         owner_read_at = ts
   where id = t.id
   returning * into t;
  return market.trade_json(t, uid);
end
$$;

create or replace function public.market_set_pickup(trade_id uuid, pickup_kind text, spot_id text default null,
                                                    meet_local timestamp default null, pickup_note text default null)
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
  ts timestamptz := clock_timestamp();
  v_meet timestamptz := case when meet_local is not null then meet_local at time zone 'America/Edmonton' else t.meet_at end;
  v_note text := nullif(btrim(coalesce(pickup_note, '')), '');
  v_spot text := case when pickup_kind = 'safe_spot' then coalesce(market_set_pickup.spot_id, t.spot_id) else null end;
begin
  select * into r from market.rules();
  if t.status <> 'confirmed' then raise exception 'confirm the trade before setting pickup details' using errcode = '22023'; end if;
  if pickup_kind is null or pickup_kind not in ('safe_spot', 'porch') then
    raise exception 'choose safe_spot or porch' using errcode = '22023';
  end if;
  if pickup_kind = 'safe_spot' and v_spot is not null and not exists (select 1 from market.spots s where s.id = v_spot) then
    raise exception 'choose a safe exchange spot' using errcode = '22023';
  end if;
  if meet_local is not null and (v_meet <= now() or v_meet > now() + make_interval(days => r.meet_within_days)) then
    raise exception 'choose a time within the next 30 days' using errcode = '22023';
  end if;
  if pickup_kind = 'porch' and v_note is not null and t.owner_id <> uid then
    raise exception 'only the listing''s owner shares porch pickup details' using errcode = '42501';
  end if;
  if v_note is not null and char_length(v_note) > 300 then
    raise exception 'pickup details are at most 300 characters' using errcode = '22023';
  end if;
  update market.trades
     set pickup_kind = market_set_pickup.pickup_kind,
         spot_id = v_spot,
         meet_at = v_meet,
         pickup_note = case when market_set_pickup.pickup_kind = 'porch' then coalesce(v_note, t.pickup_note) else null end,
         pickup_proposed_at = coalesce(pickup_proposed_at, ts),
         pickup_confirmed_at = coalesce(pickup_confirmed_at, ts)
   where id = t.id
   returning * into t;
  return market.trade_json(t, uid);
end
$$;

-- 11. Auto-complete confirmed trades 48 hours after meeting time if neither side cancelled or reported a no-show.
-- Materials (+10) are still only earned after mutual reviews (anti-abuse).
create or replace function market.auto_complete_trades()
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  rec record;
  done_count integer := 0;
  today date := common.calgary_day(now());
begin
  for rec in
    select t.id, t.listing_id
    from market.trades t
    where t.status = 'confirmed'
      and t.pickup_confirmed_at is not null
      and t.meet_at is not null
      and t.meet_at < now() - interval '48 hours'
      and not exists (select 1 from market.no_shows n where n.trade_id = t.id)
  loop
    update market.trades
       set status = 'completed',
           owner_done = true,
           other_done = true,
           completed_day = today,
           ended_at = now()
     where id = rec.id;
    update market.listings set status = 'closed' where id = rec.listing_id;
    update market.trades
       set status = 'cancelled', ended_at = now()
     where listing_id = rec.listing_id and id <> rec.id and status in ('proposed', 'confirmed');
    done_count := done_count + 1;
  end loop;
  return done_count;
end
$$;

revoke all on function market.auto_complete_trades() from public;

-- Run auto-complete alongside the hourly retention purge.
create or replace function market.purge_expired_data()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  auto_done integer;
  erased_notes integer;
  deleted_msgs integer;
begin
  auto_done := market.auto_complete_trades();

  update market.trades
     set pickup_note = null
   where pickup_note is not null
     and ended_at is not null
     and ended_at < now() - interval '24 hours';
  get diagnostics erased_notes = row_count;

  delete from market.messages m
  using market.trades t
  where m.trade_id = t.id
    and t.ended_at is not null
    and t.ended_at < now() - interval '30 days'
    and not exists (select 1 from market.no_shows n where n.trade_id = t.id)
    and not exists (select 1 from market.reports r where r.listing_id = t.listing_id);
  get diagnostics deleted_msgs = row_count;

  return jsonb_build_object(
    'auto_completed', auto_done,
    'erased_notes', erased_notes,
    'deleted_messages', deleted_msgs
  );
end
$$;

revoke all on function market.purge_expired_data() from public;

revoke all on function public.market_request_deal(uuid) from public;
revoke all on function public.market_accept_deal(uuid) from public;
revoke all on function public.market_propose_pickup(uuid, text, text, timestamp) from public;
revoke all on function public.market_confirm_pickup(uuid) from public;
revoke all on function public.market_reject_pickup(uuid) from public;
revoke all on function public.market_share_pickup_address(uuid, text) from public;
grant execute on function public.market_request_deal(uuid) to authenticated;
grant execute on function public.market_accept_deal(uuid) to authenticated;
grant execute on function public.market_propose_pickup(uuid, text, text, timestamp) to authenticated;
grant execute on function public.market_confirm_pickup(uuid) to authenticated;
grant execute on function public.market_reject_pickup(uuid) to authenticated;
grant execute on function public.market_share_pickup_address(uuid, text) to authenticated;
