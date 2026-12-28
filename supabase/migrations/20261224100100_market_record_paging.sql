-- Module: market — requirement v2.29 (M14E): records that stay short however much someone trades.
--  * market_house_record(house_id): the first 3 open listings + listings_count, the latest 3 trades of the
--    last 90 days + recent_count, the latest 2 public 👍 notes + notes_count.
--  * market_house_listings / market_house_notes: "See all", 20 at a time (same visibility rules).
--  * market_my_record(): trust, counts (active, done, others, notes) and the latest 3 notes; the lists come
--    from market_my_record_listings(state), market_my_record_others() and market_my_record_notes(), 20 at a time.

create or replace function market.page_size(p integer)
returns integer
language sql
immutable
set search_path = ''
as $$ select least(greatest(coalesce(p, 20), 1), 50) $$;

create or replace function market.page_offset(p integer)
returns integer
language sql
immutable
set search_path = ''
as $$ select greatest(coalesce(p, 0), 0) $$;

create or replace function market.shown_notes(p_user uuid, p_viewer uuid, p_offset integer, p_limit integer)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(market.note_json(r, p_viewer) order by r.calgary_day desc, r.id), '[]'::jsonb)
  from (select * from market.reviews x where x.subject_id = p_user and market.note_shown(x)
        order by x.calgary_day desc, x.id offset p_offset limit p_limit) r
$$;

create or replace function market.shown_notes_count(p_user uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$ select count(*)::int from market.reviews x where x.subject_id = p_user and market.note_shown(x) $$;

-- The owner's open listings a viewer may see (Browse visibility), newest first.
create or replace function market.house_listings(p_owner uuid, p_viewer uuid, p_offset integer, p_limit integer)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(market.listing_json(l, p_viewer) order by l.created_at desc, l.id), '[]'::jsonb)
  from (select * from market.listings q
        where q.seller_id = p_owner and q.status = 'open' and market.visible(q, p_viewer)
        order by q.created_at desc, q.id offset p_offset limit p_limit) l
$$;

create or replace function market.my_listing_json(l market.listings, p_viewer uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select market.listing_json(l, p_viewer) || jsonb_build_object(
    'live_chats', (select count(*) from market.trades x where x.listing_id = l.id and x.status = 'proposed'),
    'reserved_with', (select accounts.display_name_of(market.receiver(x)) from market.trades x where x.id = l.reserved_trade_id),
    'done_with', (select accounts.display_name_of(case when l.kind = 'looking' then market.giver(x) else market.receiver(x) end)
                  from market.trades x where x.id = l.done_trade_id),
    'done_month', to_char(l.done_day, 'Mon YYYY'),
    'needs_me', false)
$$;

create or replace function public.market_house_record(house_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  owner uuid := houses.owner_of(house_id);
  hidden boolean;
  members boolean;
begin
  if owner is null then raise exception 'house not found' using errcode = 'P0002'; end if;
  if not eras.market_open() then return jsonb_build_object('open', false); end if;
  hidden := market.blocked(uid, owner);
  members := uid is not null and not hidden;
  return jsonb_build_object(
    'open', true,
    'mine', uid is not distinct from owner,
    'hidden', hidden,
    'members_only', uid is null,
    'trust', case when hidden then null else market.trust_json(owner) end,
    'listings', case when hidden then '[]'::jsonb else market.house_listings(owner, uid, 0, 3) end,
    'listings_count', case when hidden then 0 else (
      select count(*)::int from market.listings q where q.seller_id = owner and q.status = 'open' and market.visible(q, uid)) end,
    -- Trade history and notes: signed-in residents only, never for someone blocked; title and month only.
    'recent', case when not members then '[]'::jsonb else coalesce((
      select jsonb_agg(jsonb_build_object('title', l.title, 'kind', l.kind, 'month', to_char(l.done_day, 'Mon YYYY'))
             order by l.done_at desc)
      from (select * from market.listings q
            where q.seller_id = owner and q.done_trade_id is not null and q.removed_at is null
              and q.done_at > now() - interval '90 days'
            order by q.done_at desc limit 3) l), '[]'::jsonb) end,
    'recent_count', case when not members then 0 else (
      select count(*)::int from market.listings q
      where q.seller_id = owner and q.done_trade_id is not null and q.removed_at is null and q.done_at > now() - interval '90 days') end,
    'notes', case when not members then '[]'::jsonb else market.shown_notes(owner, uid, 0, 2) end,
    'notes_count', case when not members then 0 else market.shown_notes_count(owner) end
  );
end
$$;

create or replace function public.market_house_listings(house_id uuid, offset_n integer default 0, page_size integer default 20)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  owner uuid := houses.owner_of(house_id);
begin
  if owner is null then raise exception 'house not found' using errcode = 'P0002'; end if;
  if not eras.market_open() or market.blocked(uid, owner) then return '[]'::jsonb; end if;
  return market.house_listings(owner, uid, market.page_offset(offset_n), market.page_size(page_size));
end
$$;

create or replace function public.market_house_notes(house_id uuid, offset_n integer default 0, page_size integer default 20)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  owner uuid := houses.owner_of(house_id);
begin
  if owner is null then raise exception 'house not found' using errcode = 'P0002'; end if;
  if uid is null or not eras.market_open() or market.blocked(uid, owner) then return '[]'::jsonb; end if;
  return market.shown_notes(owner, uid, market.page_offset(offset_n), market.page_size(page_size));
end
$$;

drop function if exists market.notes_about(uuid, uuid);

create or replace function public.market_my_record()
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
  return jsonb_build_object(
    'trust', market.trust_json(uid),
    'counts', jsonb_build_object(
      'active', (select count(*)::int from market.listings l where l.seller_id = uid and l.removed_at is null and l.status = 'open'),
      'done', (select count(*)::int from market.listings l where l.seller_id = uid and l.removed_at is null and l.status <> 'open'),
      'others', (select count(*)::int from market.listings l join market.trades t on t.id = l.done_trade_id
                 where l.seller_id <> uid and uid in (t.owner_id, t.other_id)),
      'notes', market.shown_notes_count(uid)),
    'notes', market.shown_notes(uid, uid, 0, 3)
  );
end
$$;

-- My listings, Active (open, reserved or under review) or Done (sold, given, closed), 20 at a time.
create or replace function public.market_my_record_listings(state text, offset_n integer default 0, page_size integer default 20)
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
  if state is null or state not in ('active', 'done') then raise exception 'unknown state' using errcode = '22023'; end if;
  return coalesce((
    select jsonb_agg(market.my_listing_json(l, uid) order by coalesce(l.done_at, l.created_at) desc, l.id)
    from (select * from market.listings q
          where q.seller_id = uid and q.removed_at is null and (q.status = 'open') = (state = 'active')
          order by coalesce(q.done_at, q.created_at) desc, q.id
          offset market.page_offset(offset_n) limit market.page_size(page_size)) l), '[]'::jsonb);
end
$$;

-- Done trades on other residents' listings, newest first.
create or replace function public.market_my_record_others(offset_n integer default 0, page_size integer default 20)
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
    select jsonb_agg(jsonb_build_object('trade', market.trade_json(x.t, uid), 'month', to_char(x.done_day, 'Mon YYYY'))
           order by x.done_at desc, (x.t).id)
    from (select t, l.done_day, l.done_at
          from market.listings l join market.trades t on t.id = l.done_trade_id
          where l.seller_id <> uid and uid in (t.owner_id, t.other_id)
          order by l.done_at desc, t.id
          offset market.page_offset(offset_n) limit market.page_size(page_size)) x), '[]'::jsonb);
end
$$;

create or replace function public.market_my_record_notes(offset_n integer default 0, page_size integer default 20)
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
  return market.shown_notes(uid, uid, market.page_offset(offset_n), market.page_size(page_size));
end
$$;

revoke all on function market.page_size(integer) from public;
revoke all on function market.page_offset(integer) from public;
revoke all on function market.shown_notes(uuid, uuid, integer, integer) from public;
revoke all on function market.shown_notes_count(uuid) from public;
revoke all on function market.house_listings(uuid, uuid, integer, integer) from public;
revoke all on function market.my_listing_json(market.listings, uuid) from public;
revoke all on function public.market_house_listings(uuid, integer, integer) from public;
revoke all on function public.market_house_notes(uuid, integer, integer) from public;
revoke all on function public.market_my_record_listings(text, integer, integer) from public;
revoke all on function public.market_my_record_others(integer, integer) from public;
revoke all on function public.market_my_record_notes(integer, integer) from public;
grant execute on function public.market_house_listings(uuid, integer, integer) to anon, authenticated;
grant execute on function public.market_house_notes(uuid, integer, integer) to anon, authenticated;
grant execute on function public.market_my_record_listings(text, integer, integer) to authenticated;
grant execute on function public.market_my_record_others(integer, integer) to authenticated;
grant execute on function public.market_my_record_notes(integer, integer) to authenticated;
