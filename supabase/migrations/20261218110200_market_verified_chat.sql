-- Module: market — verified-only participation, 1:1 listing-bound trade chat, unread counts,
-- post-confirmation meeting choice (safe spot or 24h auto-erased porch pickup note), and 30-day
-- trade message purge with open-dispute hold (requirement.md v2.9 §13.3).

-- 1. Extend market.trades for chat-first trades, post-confirmation pickup choice, read tracking, and retention.
alter table market.trades
  alter column spot_id drop not null,
  alter column meet_at drop not null,
  add column if not exists pickup_kind text not null default 'safe_spot' check (pickup_kind in ('safe_spot', 'porch')),
  add column if not exists pickup_note text check (pickup_note is null or char_length(pickup_note) <= 300),
  add column if not exists ended_at timestamptz,
  add column if not exists owner_read_at timestamptz not null default clock_timestamp(),
  add column if not exists other_read_at timestamptz not null default clock_timestamp();

-- 2. Listing-bound 1:1 trade messages (no public listing comments, no unsolicited DMs).
create table if not exists market.messages (
  id uuid primary key default gen_random_uuid(),
  trade_id uuid not null references market.trades (id) on delete cascade,
  sender_id uuid not null references auth.users (id) on delete cascade,
  action_id uuid not null,
  body text not null check (char_length(body) between 1 and 1000),
  calgary_day date not null,
  created_at timestamptz not null default clock_timestamp(),
  unique (sender_id, action_id)
);
alter table market.messages enable row level security;
create index if not exists market_messages_trade on market.messages (trade_id, created_at);

-- 3. Require verified 18+ residents for all marketplace posting and trading (§13.3).
create or replace function market.require_trader()
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  uid uuid := talk.require_writer();
begin
  if not eras.market_open() then
    raise exception 'the market opens when the railway arrives' using errcode = '22023';
  end if;
  if not market.is_adult(uid) then
    raise exception 'the marketplace is for adults (18+)' using errcode = '42501';
  end if;
  if not accounts.is_verified(uid) then
    raise exception 'only verified residents can post or trade in the market' using errcode = '42501';
  end if;
  return uid;
end
$$;

-- Unread trade count for a viewer (unread incoming messages or unread incoming proposals).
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
  )
$$;

revoke all on function market.trade_unread(market.trades, uuid) from public;

-- Enriched trade JSON with pickup details (pickup_note shown only while confirmed), message summary & unread flag.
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
    'spot', case when t.spot_id is not null then
      (select jsonb_build_object('id', s.id, 'name', s.name, 'address', s.address, 'hours', s.hours)
       from market.spots s where s.id = t.spot_id)
      else null end,
    'meet_at', t.meet_at,
    'meet_local', case when t.meet_at is not null then
      to_char(t.meet_at at time zone 'America/Edmonton', 'Dy Mon FMDD, FMHH12:MI AM')
      else null end,
    'meet_day', case when t.meet_at is not null then common.calgary_day(t.meet_at) else null end,
    'pickup_kind', t.pickup_kind,
    'pickup_note', case when t.status = 'confirmed' then t.pickup_note else null end,
    'status', t.status,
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

create or replace function public.market_unread_count()
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when auth.uid() is null or not eras.market_open() then 0
    else (
      select count(*)::integer
      from market.trades t
      where auth.uid() in (t.owner_id, t.other_id)
        and market.trade_unread(t, auth.uid())
    )
  end
$$;

-- Update market_me: verified-only can_post + unread_count.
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
    'unread_count', public.market_unread_count()
  );
end
$$;

-- 4. Start a 1:1 trade thread on a listing with an initial message (verified 18+ only).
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
    perform pg_advisory_xact_lock(hashtextextended('market:' || uid::text, 0));
    if (select count(*) from market.trades x where x.other_id = uid and x.calgary_day = today) >= r.proposals_per_day then
      raise exception 'that is enough proposals for today' using errcode = '54000';
    end if;
    -- owner_read_at set slightly in the past so the owner sees an unread badge immediately.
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

-- 5. Send a message inside an active 1:1 trade thread (both parties).
create or replace function public.market_send_message(action_id uuid, trade_id uuid, body text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := market.require_trader();
  t market.trades := market.party(trade_id, uid);
  cleaned text := btrim(coalesce(body, ''));
  today date := common.calgary_day(now());
  m market.messages;
begin
  if action_id is null then raise exception 'action id required' using errcode = '22023'; end if;
  if t.status not in ('proposed', 'confirmed') then
    raise exception 'this trade is closed for messaging' using errcode = '22023';
  end if;
  if char_length(cleaned) not between 1 and 1000 then
    raise exception 'a message is 1 to 1000 characters' using errcode = '22023';
  end if;
  select * into m from market.messages x where x.sender_id = uid and x.action_id = market_send_message.action_id;
  if not found then
    insert into market.messages (trade_id, sender_id, action_id, body, calgary_day)
    values (t.id, uid, market_send_message.action_id, cleaned, today)
    returning * into m;
  end if;
  if t.owner_id = uid then
    update market.trades set owner_read_at = clock_timestamp() where id = t.id;
  else
    update market.trades set other_read_at = clock_timestamp() where id = t.id;
  end if;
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

-- 6. Read messages in a trade thread and mark as read for the viewer.
create or replace function public.market_trade_messages(trade_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  t market.trades;
  today date := common.calgary_day(now());
begin
  if uid is null then raise exception 'sign in first' using errcode = '42501'; end if;
  t := market.party(trade_id, uid);
  if t.owner_id = uid then
    update market.trades set owner_read_at = clock_timestamp() where id = t.id;
  else
    update market.trades set other_read_at = clock_timestamp() where id = t.id;
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', m.id,
      'sender_name', accounts.display_name_of(m.sender_id),
      'mine', (m.sender_id = uid),
      'body', m.body,
      'day', m.calgary_day,
      'days_ago', today - m.calgary_day,
      'warnings', to_jsonb(market.scam_warnings(m.body))
    ) order by m.created_at asc, m.id asc)
    from market.messages m
    where m.trade_id = t.id
  ), '[]'::jsonb);
end
$$;

-- 7. Update market_confirm to work for chat-first trades (nullable meet_at) and set read timestamp.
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
begin
  if t.owner_id <> uid then raise exception 'only the listing''s owner confirms' using errcode = '42501'; end if;
  if t.status <> 'proposed' then raise exception 'this trade is not waiting for confirmation' using errcode = '22023'; end if;
  if t.meet_at is not null and t.meet_at <= now() then raise exception 'that time has passed; ask for a new one' using errcode = '22023'; end if;
  update market.trades set status = 'confirmed', owner_read_at = clock_timestamp() where id = t.id returning * into t;
  return market.trade_json(t, uid);
end
$$;

-- 8. Post-confirmation meeting arrangement: safe spot OR one-time front-door/porch pickup note (owner sets note).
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
         pickup_note = case when market_set_pickup.pickup_kind = 'porch' then coalesce(v_note, t.pickup_note) else null end
   where id = t.id
   returning * into t;
  return market.trade_json(t, uid);
end
$$;

-- 9. Record ended_at on cancel / done / no_show so 24h pickup erase & 30-day message purge run accurately.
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
  if t.status not in ('proposed', 'confirmed') then raise exception 'this trade is already finished' using errcode = '22023'; end if;
  update market.trades set status = 'cancelled', ended_at = now() where id = t.id returning * into t;
  return market.trade_json(t, uid);
end
$$;

create or replace function public.market_done(trade_id uuid)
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
  if t.status = 'completed' then return market.trade_json(t, uid); end if;
  if t.status <> 'confirmed' then raise exception 'confirm the trade first' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended('trade:' || t.id::text, 0));
  if t.owner_id = uid then
    update market.trades set owner_done = true where id = t.id returning * into t;
  else
    update market.trades set other_done = true where id = t.id returning * into t;
  end if;
  if t.owner_done and t.other_done then
    update market.trades set status = 'completed', completed_day = common.calgary_day(now()), ended_at = now() where id = t.id returning * into t;
    update market.listings set status = 'closed' where id = t.listing_id;
    update market.trades set status = 'cancelled', ended_at = now() where listing_id = t.listing_id and id <> t.id and status in ('proposed', 'confirmed');
  end if;
  return market.trade_json(t, uid);
end
$$;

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
  other uuid := case when t.owner_id = uid then t.other_id else t.owner_id end;
begin
  if t.status <> 'confirmed' then raise exception 'only a confirmed trade can have a no-show' using errcode = '22023'; end if;
  if t.meet_at is null or t.meet_at > now() then raise exception 'wait until the meeting time has passed' using errcode = '22023'; end if;
  if (case when t.owner_id = uid then t.other_done else t.owner_done end) then
    raise exception 'they marked the trade done' using errcode = '22023';
  end if;
  insert into market.no_shows (trade_id, reporter_id, subject_id, calgary_day)
  values (t.id, uid, other, common.calgary_day(now()))
  on conflict do nothing;
  update market.trades set status = 'no_show', ended_at = now() where id = t.id returning * into t;
  return market.trade_json(t, uid);
end
$$;

-- Also set owner_read_at slightly before created_at on market_propose so incoming proposals show as unread!
create or replace function public.market_propose(action_id uuid, listing_id uuid, spot_id text, meet_local timestamp)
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
  v_meet timestamptz := meet_local at time zone 'America/Edmonton';
begin
  select * into r from market.rules();
  select * into t from market.trades x where x.other_id = uid and x.action_id = market_propose.action_id;
  if found then return market.trade_json(t, uid); end if;
  select * into l from market.listings q where q.id = market_propose.listing_id;
  if not found or not market.visible(l, uid) or l.status <> 'open' then
    raise exception 'listing not found' using errcode = 'P0002';
  end if;
  if l.seller_id = uid then raise exception 'this is your own listing' using errcode = '22023'; end if;
  if not exists (select 1 from market.spots s where s.id = market_propose.spot_id) then
    raise exception 'choose a safe exchange spot' using errcode = '22023';
  end if;
  if v_meet is null or v_meet <= now() or v_meet > now() + make_interval(days => r.meet_within_days) then
    raise exception 'choose a time within the next 30 days' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('market:' || uid::text, 0));
  if (select count(*) from market.trades x where x.other_id = uid and x.calgary_day = common.calgary_day(now())) >= r.proposals_per_day then
    raise exception 'that is enough proposals for today' using errcode = '54000';
  end if;
  if exists (select 1 from market.trades x where x.listing_id = l.id and x.other_id = uid and x.status in ('proposed', 'confirmed')) then
    raise exception 'you already have a trade on this listing' using errcode = '23505';
  end if;
  insert into market.trades (listing_id, owner_id, other_id, action_id, spot_id, meet_at, calgary_day, owner_read_at, other_read_at)
  values (l.id, l.seller_id, uid, market_propose.action_id, market_propose.spot_id, v_meet, common.calgary_day(now()), clock_timestamp() - interval '1 second', clock_timestamp())
  returning * into t;
  return market.trade_json(t, uid);
end
$$;

-- 10. Guard notify.on_trade when meet_at is null (chat-first confirmed trades before a time is chosen).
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
begin
  if new.status = 'confirmed' and new.meet_at is not null
     and (old.status is distinct from 'confirmed' or old.meet_at is distinct from new.meet_at) then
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
  elsif new.status in ('cancelled', 'completed', 'no_show') and old.status is distinct from new.status then
    update notify.outbox set status = 'skipped', reason = 'trade ' || new.status
    where kind = 'trade_reminder' and ref = new.id and status = 'pending';
  end if;
  return new;
end
$$;

-- 11. Two-tier privacy retention purge (§13.3):
--   Tier 1: erase one-time porch pickup notes 24 hours after a trade ends.
--   Tier 2: delete trade messages 30 days after a trade ends, EXCEPT trades with a no-show or open listing report.
create or replace function market.purge_expired_data()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  erased_notes integer;
  deleted_msgs integer;
begin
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

  return jsonb_build_object('erased_notes', erased_notes, 'deleted_messages', deleted_msgs);
end
$$;

revoke all on function market.purge_expired_data() from public;

-- Schedule hourly retention purge via pg_cron when available.
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('market_purge_expired', '15 * * * *', 'select market.purge_expired_data()');
  end if;
exception when others then
  -- Local stacks without pg_cron permissions skip cleanly; purge_expired_data() is tested directly.
  null;
end $$;

revoke all on function public.market_unread_count() from public;
revoke all on function public.market_start_trade(uuid, uuid, text) from public;
revoke all on function public.market_send_message(uuid, uuid, text) from public;
revoke all on function public.market_trade_messages(uuid) from public;
revoke all on function public.market_set_pickup(uuid, text, text, timestamp, text) from public;
grant execute on function public.market_unread_count() to anon, authenticated;
grant execute on function public.market_start_trade(uuid, uuid, text) to authenticated;
grant execute on function public.market_send_message(uuid, uuid, text) to authenticated;
grant execute on function public.market_trade_messages(uuid) to authenticated;
grant execute on function public.market_set_pickup(uuid, text, text, timestamp, text) to authenticated;
