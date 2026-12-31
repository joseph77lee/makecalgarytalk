-- Module: market — listing photos move to the shared photos module (requirement v2.35, M14G).
-- The rules of v2.34 §13.3 stay the same.
insert into photos.files (id, owner_id, item_kind, item_id, position, ready_at, created_at)
select id, owner_id, case when listing_id is not null then 'listing' end, listing_id, position, ready_at, created_at from market.photos;
insert into photos.trash (photo_id, created_at) select photo_id, created_at from market.photo_trash;

create or replace function market.photo_ids(p_listing uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$ select photos.ids('listing', p_listing) $$;

create or replace function public.market_photo_begin()
returns uuid
language sql
volatile
security definer
set search_path = ''
as $$ select photos.begin(market.require_trader()) $$;

create or replace function public.market_create_listing(action_id uuid, kind text, title text, body text, price_cents integer DEFAULT NULL::integer, handover text DEFAULT 'home'::text, pay_cash boolean DEFAULT true, pay_etransfer boolean DEFAULT false, photo_ids uuid[] DEFAULT '{}'::uuid[])
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  uid uuid := market.require_trader();
  r record;
  today date := common.calgary_day(now());
  t text := btrim(coalesce(title, ''));
  b text := btrim(coalesce(body, ''));
  h text := case when kind = 'looking' then 'either' else coalesce(nullif(btrim(handover), ''), 'home') end;
  cash boolean := kind = 'sell' and coalesce(pay_cash, false);
  etr boolean := kind = 'sell' and coalesce(pay_etransfer, false);
  pics uuid[] := coalesce(photo_ids, '{}');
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
  perform photos.attach(uid, 'listing', l.id, pics);
  -- A market post still counts as Talk activity (active resident), but earns no Materials (v2.17).
  perform talk.note_activity(uid);
  return jsonb_build_object('listing', market.listing_json(l, uid));
end
$function$;

create or replace function market.remove_listing(p_listing uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  -- A removed listing cannot come back, so its photos go at once.
  perform photos.drop_item('listing', l.id);
  -- Listings posted before v2.17 may have earned Materials.
  perform materials.revoke(l.seller_id, 'market_post', l.id);
end
$function$;

-- Photos of a closed or done listing go after 30 days, like its chats.
-- Held: listings waiting for the operator, and trades with a no-show report.
create or replace function market.purge_photos()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer;
begin
  delete from photos.files p
   where p.item_kind = 'listing' and exists (
        select 1 from market.listings l
        where l.id = p.item_id and l.status = 'closed' and l.closed_at < now() - interval '30 days'
          and l.hidden_at is null
          and not exists (select 1 from market.reports r where r.listing_id = l.id and r.qualified)
          and not exists (select 1 from market.no_shows s join market.trades t on t.id = s.trade_id where t.listing_id = l.id));
  get diagnostics n = row_count;
  return n;
end
$$;

drop table market.photos;
drop table market.photo_trash;
drop function market.on_photo_deleted();
drop function market.photos_per_listing();
drop function market.photo_uploads_per_day();
drop function public.market_photo_ready(uuid);
drop function public.market_photo_trash(integer);
drop function public.market_photo_trashed(uuid[]);
