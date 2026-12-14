-- Module: market — meeting times in Calgary time (CLAUDE.md: time zones only on the server).
-- A trade's time is chosen as a Calgary wall-clock time and shown back formatted by the server, so
-- a resident whose phone is set to another time zone still meets at the right hour.

drop function if exists public.market_propose(uuid, uuid, text, timestamptz);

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
    'spot', (select jsonb_build_object('id', s.id, 'name', s.name, 'address', s.address, 'hours', s.hours)
             from market.spots s where s.id = t.spot_id),
    'meet_at', t.meet_at,
    -- Calgary wall-clock time, formatted on the server (the client never converts time zones).
    'meet_local', to_char(t.meet_at at time zone 'America/Edmonton', 'Dy Mon FMDD, FMHH12:MI AM'),
    'meet_day', common.calgary_day(t.meet_at),
    'status', t.status,
    'i_done', case when t.owner_id = p_viewer then t.owner_done else t.other_done end,
    'they_done', case when t.owner_id = p_viewer then t.other_done else t.owner_done end,
    'i_reviewed', exists (select 1 from market.reviews r where r.trade_id = t.id and r.author_id = p_viewer),
    'they_reviewed', exists (select 1 from market.reviews r where r.trade_id = t.id and r.author_id <> p_viewer),
    'i_reported_no_show', exists (select 1 from market.no_shows n where n.trade_id = t.id and n.reporter_id = p_viewer)
  )
$$;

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
  -- The resident picks a Calgary wall-clock time; it becomes an instant here, on the server.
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
  insert into market.trades (listing_id, owner_id, other_id, action_id, spot_id, meet_at, calgary_day)
  values (l.id, l.seller_id, uid, market_propose.action_id, market_propose.spot_id, v_meet, common.calgary_day(now()))
  returning * into t;
  return market.trade_json(t, uid);
end
$$;

revoke all on function public.market_propose(uuid, uuid, text, timestamp) from public;
grant execute on function public.market_propose(uuid, uuid, text, timestamp) to authenticated;
