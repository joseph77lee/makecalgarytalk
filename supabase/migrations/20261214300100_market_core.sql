-- Module: market — the safe neighbour marketplace (requirement.md v2.6 §13.1, §13.3, §11, §6.1).
-- Opens with the operator switch (eras.market_open(): on at the Railway Era by default). 18+ by a
-- recorded self-declaration. Only verified residents sell or swap; everyone else posts giveaways and
-- "looking for". Trades: one side proposes a safe spot and time, the other confirms; both mark it
-- done, then both review; Materials for the trade come only after both reviews. No-shows lower a
-- trust score. Listings show the Calgary day only; a trade's meeting time is seen by its two
-- residents only. The site is not a party to trades (Terms, M15).

create schema if not exists market;
revoke all on schema market from public;

-- Rules (starting values).
create or replace function market.rules(
  out listings_per_day integer, out proposals_per_day integer, out min_earning_chars integer,
  out hide_reports integer, out max_price_cents integer, out meet_within_days integer,
  out adult_wording text)
language sql
immutable
set search_path = ''
as $$ select 10, 20, 20, 3, 100000000, 30, 'v1' $$;

-- 18+ self-declaration (§6.1): when and which wording (private; never shown to others).
create table market.adults (
  user_id uuid primary key references auth.users (id) on delete cascade,
  declared_at timestamptz not null default now(),
  wording_version text not null
);
alter table market.adults enable row level security;

-- Safe exchange spots (§13.3): the public lobbies of the Calgary Police Service district offices
-- open 7 days a week (calgarypolice.ca district offices page, read 2026-12-14). The page does not
-- call them "safe exchange zones"; the operator confirms with CPS before launch (§22). `community`
-- is the community the office stands in (or nearest, `approx`), used to suggest the nearest spots.
create table market.spots (
  id text primary key,
  name text not null,
  address text not null,
  hours text not null,
  community_code text not null references communities.communities (code),
  approx boolean not null default false
);
alter table market.spots enable row level security;
insert into market.spots (id, name, address, hours, community_code, approx) values
  ('cps-d1-downtown', 'CPS District 1 community counter (Downtown Safety Hub)', '119 6 Avenue SW', 'Mon–Fri 8 a.m.–4 p.m.', 'DNC', false),
  ('cps-d2-rosscarrock', 'CPS District 2 office (Rosscarrock)', '4506 17 Avenue SW', 'Daily 8 a.m.–5:30 p.m.', 'RCK', false),
  ('cps-d3-north-haven', 'CPS District 3 office (North Haven)', '4303 14 Street NW', 'Daily 8 a.m.–5:30 p.m.', 'NHV', false),
  ('cps-d4-franklin', 'CPS District 4 office (Franklin)', '3207 12 Avenue NE', 'Daily 8 a.m.–5:30 p.m.', 'MRL', true),
  ('cps-d5-saddle-ridge', 'CPS District 5 office (Saddle Ridge)', '800 Saddletowne Circle NE', 'Daily 8 a.m.–5:30 p.m.', 'SAD', false),
  ('cps-d6-fairview', 'CPS District 6 office (Fairview)', '8325 Bonaventure Drive SE', 'Daily 8 a.m.–5:30 p.m.', 'FAI', false),
  ('cps-d7-country-hills', 'CPS District 7 office (Country Hills)', '11955 Country Village Link NE', 'Daily 8 a.m.–5:30 p.m.', 'CHV', false),
  ('cps-d8-midnapore', 'CPS District 8 office (Midnapore)', '450 Midpark Way SE', 'Daily 8 a.m.–5:30 p.m.', 'MID', false)
on conflict (id) do update set name = excluded.name, address = excluded.address, hours = excluded.hours,
  community_code = excluded.community_code, approx = excluded.approx;

create table market.listings (
  id uuid primary key default gen_random_uuid(),
  seller_id uuid not null references auth.users (id) on delete cascade,
  action_id uuid not null,
  kind text not null check (kind in ('sell', 'free', 'swap', 'looking')),
  title text not null,
  body text not null,
  price_cents integer check (price_cents is null or price_cents between 1 and 100000000),
  community_code text not null references communities.communities (code),
  calgary_day date not null,
  status text not null default 'open' check (status in ('open', 'closed')),
  hidden_at timestamptz,
  removed_at timestamptz,
  ip_hash text,
  created_at timestamptz not null default now(),
  unique (seller_id, action_id),
  check ((kind = 'sell') = (price_cents is not null))
);
alter table market.listings enable row level security;
create index listings_open on market.listings (community_code, created_at desc) where status = 'open' and removed_at is null;

-- A trade on a listing between its owner and one other resident.
create table market.trades (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references market.listings (id) on delete cascade,
  owner_id uuid not null references auth.users (id) on delete cascade,
  other_id uuid not null references auth.users (id) on delete cascade,
  action_id uuid not null,
  spot_id text not null references market.spots (id),
  meet_at timestamptz not null,
  status text not null default 'proposed' check (status in ('proposed', 'confirmed', 'completed', 'cancelled', 'no_show')),
  owner_done boolean not null default false,
  other_done boolean not null default false,
  completed_day date,
  calgary_day date not null,
  created_at timestamptz not null default now(),
  unique (other_id, action_id),
  check (owner_id <> other_id)
);
alter table market.trades enable row level security;
-- One live trade per listing and resident.
create unique index trades_one_live on market.trades (listing_id, other_id) where status in ('proposed', 'confirmed');

create table market.reviews (
  trade_id uuid not null references market.trades (id) on delete cascade,
  author_id uuid not null references auth.users (id) on delete cascade,
  subject_id uuid not null references auth.users (id) on delete cascade,
  good boolean not null,
  note text not null default '' check (char_length(note) <= 200),
  calgary_day date not null,
  primary key (trade_id, author_id)
);
alter table market.reviews enable row level security;

create table market.no_shows (
  trade_id uuid not null references market.trades (id) on delete cascade,
  reporter_id uuid not null references auth.users (id) on delete cascade,
  subject_id uuid not null references auth.users (id) on delete cascade,
  calgary_day date not null,
  primary key (trade_id, reporter_id)
);
alter table market.no_shows enable row level security;

create table market.reports (
  listing_id uuid not null references market.listings (id) on delete cascade,
  reporter_id uuid not null references auth.users (id) on delete cascade,
  reason text not null check (char_length(reason) between 1 and 200),
  qualified boolean not null,
  calgary_day date not null,
  primary key (listing_id, reporter_id)
);
alter table market.reports enable row level security;

-- ---------------------------------------------------------------------------------------------
-- Helpers

create or replace function market.is_adult(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$ select exists (select 1 from market.adults a where a.user_id = p_user) $$;

-- Signed in, named, in a community, marketplace open, 18+ declared.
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
  return uid;
end
$$;

-- Prohibited items (§12.1): refused at posting. A short word list; the operator removes the rest.
create or replace function market.prohibited(p_text text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select lower(p_text) ~ '\m(guns?|firearms?|rifles?|pistols?|ammo|ammunition|knives for sale|weed|cannabis|marijuana|edibles|vapes?|cigarettes?|tobacco|alcohol|liquor|beer|wine|whisky|vodka|drugs?|pills|puppies|kittens|puppy|kitten|recalled)\M'
$$;

-- Scam patterns (§13.3): warnings shown with the listing, never a refusal.
create or replace function market.scam_warnings(p_text text)
returns text[]
language sql
immutable
set search_path = ''
as $$
  select array_remove(array[
    case when lower(p_text) ~ '(e-?transfer|deposit|pay (first|upfront|up front|in advance)|send (the )?money|gift ?cards?|wire (the )?money|western union|crypto|bitcoin)'
         then 'prepayment' end,
    case when lower(p_text) ~ '(overpa(y|id)|refund the (difference|rest|extra)|send (back|the) (difference|rest|extra)|cashier.?s cheque|courier will (pick|collect))'
         then 'overpayment' end
  ], null)
$$;

-- Trust (§13.3): completed trades, reviews and no-shows. Score 0–100 from 50.
create or replace function market.trust_json(p_user uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with t as (
    select
      (select count(*) from market.trades x where p_user in (x.owner_id, x.other_id) and x.status = 'completed') as completed,
      (select count(*) from market.reviews r where r.subject_id = p_user and r.good) as good,
      (select count(*) from market.reviews r where r.subject_id = p_user and not r.good) as bad,
      (select count(*) from market.no_shows n where n.subject_id = p_user) as no_shows
  )
  select jsonb_build_object(
    'completed', t.completed, 'good', t.good, 'bad', t.bad, 'no_shows', t.no_shows,
    'score', greatest(0, least(100, 50 + 5 * t.completed + 5 * t.good - 10 * t.bad - 25 * t.no_shows)),
    'verified', accounts.is_verified(p_user)
  ) from t
$$;

-- The nearest safe spots to a community (by boundary distance).
create or replace function market.spots_near(p_community text, p_limit integer)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'address', s.address, 'hours', s.hours,
                                               'community_name', communities.name_of(s.community_code))
                            order by s.d), '[]'::jsonb)
  from (
    select sp.*, extensions.st_distance(a.boundary::extensions.geography, b.boundary::extensions.geography) as d
    from market.spots sp
    join communities.communities a on a.code = sp.community_code
    join communities.communities b on b.code = p_community
    order by d
    limit greatest(coalesce(p_limit, 3), 1)
  ) s
$$;

create or replace function market.visible(l market.listings, p_viewer uuid)
returns boolean
language sql
stable
set search_path = ''
as $$ select l.removed_at is null and (l.hidden_at is null or coalesce(l.seller_id = p_viewer, false)) $$;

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
    'mine', coalesce(l.seller_id = p_viewer, false),
    'community_code', l.community_code,
    'community_name', communities.name_of(l.community_code),
    'day', l.calgary_day,
    'days_ago', common.calgary_day(now()) - l.calgary_day,
    'warnings', to_jsonb(market.scam_warnings(l.title || ' ' || l.body)),
    'hidden', l.hidden_at is not null
  )
$$;

-- A trade as one of its two residents sees it (the other side's name, the spot, the time).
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
    'status', t.status,
    'i_done', case when t.owner_id = p_viewer then t.owner_done else t.other_done end,
    'they_done', case when t.owner_id = p_viewer then t.other_done else t.owner_done end,
    'i_reviewed', exists (select 1 from market.reviews r where r.trade_id = t.id and r.author_id = p_viewer),
    'they_reviewed', exists (select 1 from market.reviews r where r.trade_id = t.id and r.author_id <> p_viewer),
    'i_reported_no_show', exists (select 1 from market.no_shows n where n.trade_id = t.id and n.reporter_id = p_viewer)
  )
$$;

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
  if not found or p_user not in (t.owner_id, t.other_id) then
    raise exception 'trade not found' using errcode = 'P0002';
  end if;
  return t;
end
$$;

-- ---------------------------------------------------------------------------------------------
-- Reads

-- My marketplace state: open, 18+ declared, verified, what I may post, my trust.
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
    return jsonb_build_object('open', eras.market_open(), 'signed_in', false);
  end if;
  v := accounts.is_verified(uid);
  return jsonb_build_object(
    'open', eras.market_open(),
    'signed_in', true,
    'adult', market.is_adult(uid),
    'adult_wording', (select adult_wording from market.rules()),
    'verified', v,
    'can_post', case when v then '["sell","free","swap","looking"]'::jsonb else '["free","looking"]'::jsonb end,
    'trust', market.trust_json(uid),
    'community_code', accounts.community_of(uid)
  );
end
$$;

-- Listings, newest first: my community and its neighbours ('near'), or all of Calgary.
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
      where q.status = 'open' and market.visible(q, uid)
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

-- One listing with the nearest safe spots and my trades on it (or every trade, for its owner).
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
  if not found or not market.visible(l, uid) then raise exception 'listing not found' using errcode = 'P0002'; end if;
  return jsonb_build_object(
    'listing', market.listing_json(l, uid),
    'spots', market.spots_near(l.community_code, 3),
    'trades', coalesce((select jsonb_agg(market.trade_json(t, uid) order by t.created_at desc)
                        from market.trades t where t.listing_id = l.id and uid in (t.owner_id, t.other_id)), '[]'::jsonb)
  );
end
$$;

-- My trades (both sides), live first.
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
                     order by (t.status in ('proposed', 'confirmed')) desc, t.meet_at desc)
    from market.trades t where uid in (t.owner_id, t.other_id)
  ), '[]'::jsonb);
end
$$;

-- My own listings (open and closed).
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
  return coalesce((select jsonb_agg(market.listing_json(l, uid) order by l.created_at desc)
                   from market.listings l where l.seller_id = uid and l.removed_at is null), '[]'::jsonb);
end
$$;

-- Every safe spot (the map and the trade sheet).
create or replace function public.market_spots()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'address', s.address, 'hours', s.hours,
                                               'community_code', s.community_code, 'approx', s.approx) order by s.id), '[]'::jsonb)
  from market.spots s
$$;

-- Stalls on the map (§13.3): residents with completed trades get a decorated stall (tier 1/2/3 at
-- 1/5/15 trades). Public key and name only.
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
    from (select owner_id as u from market.trades where status = 'completed'
          union all select other_id from market.trades where status = 'completed') x
    group by u
    order by count(*) desc
    limit 24
  ) s
  where eras.market_open()
$$;

-- ---------------------------------------------------------------------------------------------
-- Writes

-- 18+ self-declaration (§6.1), recorded with the wording version.
create or replace function public.market_declare_adult(wording_version text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := talk.require_writer();
begin
  if wording_version is distinct from (select adult_wording from market.rules()) then
    raise exception 'unknown wording version' using errcode = '22023';
  end if;
  insert into market.adults (user_id, wording_version) values (uid, market_declare_adult.wording_version)
  on conflict (user_id) do nothing;
  return public.market_me();
end
$$;

create or replace function public.market_create_listing(action_id uuid, kind text, title text, body text,
                                                        price_cents integer default null)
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
  existing market.listings;
  l market.listings;
  earned integer := 0;
begin
  select * into r from market.rules();
  if action_id is null then raise exception 'action id required' using errcode = '22023'; end if;
  select * into existing from market.listings q where q.seller_id = uid and q.action_id = market_create_listing.action_id;
  if found then
    return jsonb_build_object('listing', market.listing_json(existing, uid), 'earned', 0);
  end if;
  if kind is null or kind not in ('sell', 'free', 'swap', 'looking') then
    raise exception 'unknown kind' using errcode = '22023';
  end if;
  if kind in ('sell', 'swap') and not accounts.is_verified(uid) then
    raise exception 'only verified residents can sell or swap' using errcode = '42501';
  end if;
  if char_length(t) not between 3 and 80 then raise exception 'a title is 3 to 80 characters' using errcode = '22023'; end if;
  if char_length(b) > 1000 then raise exception 'a description is at most 1000 characters' using errcode = '22023'; end if;
  if kind = 'sell' and (price_cents is null or price_cents not between 1 and r.max_price_cents) then
    raise exception 'a price is required to sell' using errcode = '22023';
  end if;
  if kind <> 'sell' and price_cents is not null then
    raise exception 'only sale listings have a price' using errcode = '22023';
  end if;
  if market.prohibited(t || ' ' || b) then
    raise exception 'this item cannot be listed (weapons, drugs, alcohol, tobacco/cannabis, animals, recalled items)' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('market:' || uid::text, 0));
  if (select count(*) from market.listings q where q.seller_id = uid and q.calgary_day = today) >= r.listings_per_day then
    raise exception 'that is enough listings for today' using errcode = '54000';
  end if;
  insert into market.listings (seller_id, action_id, kind, title, body, price_cents, community_code, calgary_day, ip_hash)
  values (uid, market_create_listing.action_id, kind, t, b, price_cents, accounts.community_of(uid), today, common.request_ip_hash())
  returning * into l;
  perform talk.note_activity(uid);
  if char_length(t || ' ' || b) >= r.min_earning_chars then
    earned := materials.grant(uid, 'market_post', l.id);
  end if;
  return jsonb_build_object('listing', market.listing_json(l, uid), 'earned', earned);
end
$$;

-- The owner closes a listing (sold, given away, no longer looking).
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
begin
  if uid is null then raise exception 'sign in first' using errcode = '42501'; end if;
  update market.listings q set status = 'closed'
  where q.id = market_close_listing.listing_id and q.seller_id = uid and q.removed_at is null
  returning * into l;
  if not found then raise exception 'listing not found' using errcode = 'P0002'; end if;
  update market.trades set status = 'cancelled' where market.trades.listing_id = l.id and status = 'proposed';
  return market.listing_json(l, uid);
end
$$;

-- Another resident proposes a trade: a safe spot and a time (§13.3). Selling to someone does not
-- need verification; only listing for sale does.
create or replace function public.market_propose(action_id uuid, listing_id uuid, spot_id text, meet_at timestamptz)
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
  if meet_at is null or meet_at <= now() or meet_at > now() + make_interval(days => r.meet_within_days) then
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
  values (l.id, l.seller_id, uid, market_propose.action_id, market_propose.spot_id, market_propose.meet_at, common.calgary_day(now()))
  returning * into t;
  return market.trade_json(t, uid);
end
$$;

-- The owner confirms the proposed spot and time.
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
  if t.meet_at <= now() then raise exception 'that time has passed; ask for a new one' using errcode = '22023'; end if;
  update market.trades set status = 'confirmed' where id = t.id returning * into t;
  return market.trade_json(t, uid);
end
$$;

-- Either side cancels before it is completed.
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
  update market.trades set status = 'cancelled' where id = t.id returning * into t;
  return market.trade_json(t, uid);
end
$$;

-- Each side marks a confirmed trade done; when both have, it is completed and the listing closes.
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
    update market.trades set status = 'completed', completed_day = common.calgary_day(now()) where id = t.id returning * into t;
    update market.listings set status = 'closed' where id = t.listing_id;
    update market.trades set status = 'cancelled' where listing_id = t.listing_id and id <> t.id and status in ('proposed', 'confirmed');
  end if;
  return market.trade_json(t, uid);
end
$$;

-- Mutual reviews, only after both confirmed completion; when both have reviewed, each earns the
-- trade's Materials (§11: 10, at most 3 trades a day).
create or replace function public.market_review(trade_id uuid, good boolean, note text default '')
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
  n text := btrim(coalesce(note, ''));
  earned integer := 0;
  inserted integer;
begin
  if t.status <> 'completed' then raise exception 'reviews open when both sides mark the trade done' using errcode = '22023'; end if;
  if good is null then raise exception 'choose good or not good' using errcode = '22023'; end if;
  if char_length(n) > 200 then raise exception 'a review note is at most 200 characters' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended('trade:' || t.id::text, 0));
  insert into market.reviews (trade_id, author_id, subject_id, good, note, calgary_day)
  values (t.id, uid, other, market_review.good, n, common.calgary_day(now()))
  on conflict do nothing;
  get diagnostics inserted = row_count;
  if inserted = 1 then
    perform talk.note_activity(uid);
    if (select count(*) from market.reviews r where r.trade_id = t.id) = 2 then
      earned := materials.grant(uid, 'trade', t.id);
      perform materials.grant(other, 'trade', t.id);
    end if;
  end if;
  return market.trade_json(t, uid) || jsonb_build_object('earned', earned);
end
$$;

-- No-show (§13.3): after the confirmed time has passed, one side reports the other did not come.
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
  if t.meet_at > now() then raise exception 'wait until the meeting time has passed' using errcode = '22023'; end if;
  if (case when t.owner_id = uid then t.other_done else t.owner_done end) then
    raise exception 'they marked the trade done' using errcode = '22023';
  end if;
  insert into market.no_shows (trade_id, reporter_id, subject_id, calgary_day)
  values (t.id, uid, other, common.calgary_day(now())) on conflict do nothing;
  update market.trades set status = 'no_show' where id = t.id returning * into t;
  return market.trade_json(t, uid);
end
$$;

-- Report a listing (§12.1): hidden when 3 qualified residents report it.
create or replace function public.market_report(listing_id uuid, reason text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := talk.require_writer();
  l market.listings;
  why text := btrim(coalesce(reason, ''));
begin
  select * into l from market.listings q where q.id = market_report.listing_id;
  if not found or not market.visible(l, uid) then raise exception 'listing not found' using errcode = 'P0002'; end if;
  if l.seller_id = uid then raise exception 'this is your own listing' using errcode = '22023'; end if;
  if char_length(why) not between 1 and 200 then raise exception 'say why in 1 to 200 characters' using errcode = '22023'; end if;
  insert into market.reports (listing_id, reporter_id, reason, qualified, calgary_day)
  values (l.id, uid, why, talk.is_established(uid), common.calgary_day(now()))
  on conflict do nothing;
  if l.hidden_at is null
     and (select count(*) from market.reports r where r.listing_id = l.id and r.qualified) >= (select hide_reports from market.rules()) then
    update market.listings set hidden_at = now() where id = l.id;
  end if;
  return jsonb_build_object('reported', true);
end
$$;

-- ---------------------------------------------------------------------------------------------
-- Other modules

-- social: a completed trade is a relationship too (decoration gifts, §14).
create or replace function social.related(a uuid, b uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (exists (select 1 from social.guestbook g where g.author_id = a and g.house_id = houses.house_of(b) and g.removed_at is null)
          and exists (select 1 from social.guestbook g where g.author_id = b and g.house_id = houses.house_of(a) and g.removed_at is null))
      or exists (select 1 from market.trades t where t.status = 'completed'
                 and ((t.owner_id = a and t.other_id = b) or (t.owner_id = b and t.other_id = a)))
$$;

-- talk: the market is open now; market posts live in the market, not the stream.
-- (talk_create_post still refuses category 'market' with a pointer to the market.)

-- ---------------------------------------------------------------------------------------------
-- Grants

do $$
declare f text;
begin
  foreach f in array array[
    'market.rules()', 'market.is_adult(uuid)', 'market.require_trader()', 'market.prohibited(text)',
    'market.scam_warnings(text)', 'market.trust_json(uuid)', 'market.spots_near(text, integer)',
    'market.visible(market.listings, uuid)', 'market.listing_json(market.listings, uuid)',
    'market.trade_json(market.trades, uuid)', 'market.party(uuid, uuid)'
  ] loop
    execute format('revoke all on function %s from public', f);
  end loop;
end $$;

revoke all on function public.market_me() from public;
revoke all on function public.market_listings(text, text, timestamptz, integer) from public;
revoke all on function public.market_listing(uuid) from public;
revoke all on function public.market_my_trades() from public;
revoke all on function public.market_my_listings() from public;
revoke all on function public.market_spots() from public;
revoke all on function public.market_stalls() from public;
revoke all on function public.market_declare_adult(text) from public;
revoke all on function public.market_create_listing(uuid, text, text, text, integer) from public;
revoke all on function public.market_close_listing(uuid) from public;
revoke all on function public.market_propose(uuid, uuid, text, timestamptz) from public;
revoke all on function public.market_confirm(uuid) from public;
revoke all on function public.market_cancel(uuid) from public;
revoke all on function public.market_done(uuid) from public;
revoke all on function public.market_review(uuid, boolean, text) from public;
revoke all on function public.market_no_show(uuid) from public;
revoke all on function public.market_report(uuid, text) from public;

grant execute on function public.market_me() to anon, authenticated;
grant execute on function public.market_listings(text, text, timestamptz, integer) to anon, authenticated;
grant execute on function public.market_listing(uuid) to anon, authenticated;
grant execute on function public.market_spots() to anon, authenticated;
grant execute on function public.market_stalls() to anon, authenticated;
grant execute on function public.market_my_trades() to authenticated;
grant execute on function public.market_my_listings() to authenticated;
grant execute on function public.market_declare_adult(text) to authenticated;
grant execute on function public.market_create_listing(uuid, text, text, text, integer) to authenticated;
grant execute on function public.market_close_listing(uuid) to authenticated;
grant execute on function public.market_propose(uuid, uuid, text, timestamptz) to authenticated;
grant execute on function public.market_confirm(uuid) to authenticated;
grant execute on function public.market_cancel(uuid) to authenticated;
grant execute on function public.market_done(uuid) to authenticated;
grant execute on function public.market_review(uuid, boolean, text) to authenticated;
grant execute on function public.market_no_show(uuid) to authenticated;
grant execute on function public.market_report(uuid, text) to authenticated;
