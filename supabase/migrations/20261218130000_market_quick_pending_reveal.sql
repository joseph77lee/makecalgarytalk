-- Module: market — 1-hour-before-pickup porch address reveal mode and multi-buyer Pending listing lock
-- (requirement.md v2.11 §13.3).

-- 1. Reveal mode for one-time porch pickup address ('now' or '1h_before').
alter table market.trades
  add column if not exists pickup_reveal_mode text not null default 'now'
  check (pickup_reveal_mode in ('now', '1h_before'));

-- 2. Expose dynamic `pending` flag on open listings when a confirmed trade is active on that listing.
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
    'pending', (l.status = 'open' and exists (
      select 1 from market.trades x where x.listing_id = l.id and x.status = 'confirmed'
    )),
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

-- 3. Enrich trade_json with 1h-before address lock/unlock timing and `listing_pending_other`.
create or replace function market.trade_json(t market.trades, p_viewer uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with flags as (
    select
      (
        t.status = 'confirmed'
        and t.pickup_confirmed_at is not null
        and t.pickup_note is not null
        and t.owner_id <> p_viewer
        and t.pickup_reveal_mode = '1h_before'
        and (t.meet_at is null or now() < t.meet_at - interval '1 hour')
      ) as note_locked,
      exists (
        select 1 from market.trades x
        where x.listing_id = t.listing_id and x.id <> t.id and x.status = 'confirmed'
      ) as pending_other
  )
  select jsonb_build_object(
    'id', t.id,
    'listing_id', t.listing_id,
    'listing_title', (select l.title from market.listings l where l.id = t.listing_id),
    'listing_pending_other', f.pending_other,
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
    'pickup_reveal_mode', t.pickup_reveal_mode,
    'pickup_note_locked', f.note_locked,
    'pickup_unlock_local', case when f.note_locked and t.meet_at is not null then
      to_char((t.meet_at - interval '1 hour') at time zone 'America/Edmonton', 'Dy Mon FMDD, FMHH12:MI AM')
      else null end,
    'pickup_note', case
      when t.status = 'confirmed' and t.pickup_confirmed_at is not null and not f.note_locked then t.pickup_note
      else null end,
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
  from flags f
$$;

-- 4. Guard multi-buyer concurrency: block new trades or overlapping deal confirms while listing is Pending.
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
  if not found or not market.visible(l, uid) or l.status <> 'open' then
    raise exception 'listing not found' using errcode = 'P0002';
  end if;
  if l.seller_id = uid then raise exception 'this is your own listing' using errcode = '22023'; end if;

  -- Reuse existing live trade if this buyer already started one on this listing.
  select * into t from market.trades x
  where x.listing_id = l.id and x.other_id = uid and x.status in ('proposed', 'confirmed');

  if not found then
    if exists (select 1 from market.trades x where x.listing_id = l.id and x.status = 'confirmed') then
      raise exception 'this listing is pending pickup with another neighbour' using errcode = '22023';
    end if;
    perform pg_advisory_xact_lock(hashtextextended('market:' || uid::text, 0));
    if (select count(*) from market.trades x where x.other_id = uid and x.calgary_day = today) >= r.proposals_per_day then
      raise exception 'that is enough proposals for today' using errcode = '54000';
    end if;
    insert into market.trades (listing_id, owner_id, other_id, action_id, spot_id, meet_at, calgary_day, owner_read_at, other_read_at)
    values (l.id, l.seller_id, uid, market_start_trade.action_id, null, null, today, clock_timestamp() - interval '1 second', clock_timestamp())
    returning * into t;
  end if;

  insert into market.messages (trade_id, sender_id, action_id, body, calgary_day)
  values (t.id, uid, market_start_trade.action_id, cleaned, today)
  on conflict on constraint messages_sender_id_action_id_key do nothing;

  update market.trades set other_read_at = clock_timestamp() where id = t.id returning * into t;
  return market.trade_json(t, uid);
end
$$;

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
  if exists (select 1 from market.trades x where x.listing_id = t.listing_id and x.id <> t.id and x.status = 'confirmed') then
    raise exception 'another trade is already confirmed on this listing' using errcode = '22023';
  end if;
  update market.trades
     set deal_requested_at = clock_timestamp(),
         owner_read_at = clock_timestamp()
   where id = t.id
   returning * into t;
  return market.trade_json(t, uid);
end
$$;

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
  if exists (select 1 from market.trades x where x.listing_id = t.listing_id and x.id <> t.id and x.status = 'confirmed') then
    raise exception 'another trade is already confirmed on this listing' using errcode = '22023';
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

-- 5. Update market_share_pickup_address with reveal_mode ('now' | '1h_before').
drop function if exists public.market_share_pickup_address(uuid, text);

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
  if t.owner_id <> uid then raise exception 'only the seller shares porch pickup details' using errcode = '42501'; end if;
  if t.status <> 'confirmed' or t.pickup_confirmed_at is null then
    raise exception 'both sides must confirm the meeting before sharing a pickup address' using errcode = '22023';
  end if;
  if t.pickup_kind <> 'porch' then
    raise exception 'pickup address is only for porch pickup' using errcode = '22023';
  end if;
  if v_mode not in ('now', '1h_before') then
    raise exception 'choose now or 1h_before' using errcode = '22023';
  end if;
  if v_mode = '1h_before' and t.meet_at is null then
    raise exception 'a meeting time is required to reveal 1 hour before' using errcode = '22023';
  end if;
  if v_note is null or char_length(v_note) > 300 then
    raise exception 'pickup details are 1 to 300 characters' using errcode = '22023';
  end if;
  update market.trades
     set pickup_note = v_note,
         pickup_reveal_mode = v_mode,
         owner_read_at = clock_timestamp()
   where id = t.id
   returning * into t;
  return market.trade_json(t, uid);
end
$$;

revoke all on function public.market_share_pickup_address(uuid, text, text) from public;
grant execute on function public.market_share_pickup_address(uuid, text, text) to authenticated;
