-- Module: market — requirement v2.32 (M14E): the seller may write down the final price when marking a sale done.
--  * listings.sold_cents: optional, sale listings only. The app never guesses it from the chat.
--  * market_complete(listing_id, trade_id, sold_cents): the third argument is optional.
--  * listing_json.sold_cents: only for the seller; null for the buyer, neighbours and visitors.
--  * accounts_export(): my own listings carry it.

alter table market.listings add column sold_cents integer;
alter table market.listings add constraint listings_sold_cents_check
  check (sold_cents is null or (kind = 'sell' and sold_cents between 1 and 100000000));

CREATE OR REPLACE FUNCTION market.listing_json(l market.listings, p_viewer uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select jsonb_build_object(
    'id', l.id,
    'kind', l.kind,
    'title', l.title,
    'body', l.body,
    'price_cents', l.price_cents,
    -- What the seller wrote down as the final price: theirs alone, null for everyone else.
    'sold_cents', case when l.seller_id = p_viewer then l.sold_cents end,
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
$function$;

drop function public.market_complete(uuid, uuid);

CREATE OR REPLACE FUNCTION public.market_complete(listing_id uuid, trade_id uuid DEFAULT NULL::uuid, sold_cents integer DEFAULT NULL::integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  if market_complete.sold_cents is not null then
    if l.kind <> 'sell' then raise exception 'only a sale has a final price' using errcode = '22023'; end if;
    if market_complete.sold_cents not between 1 and 100000000 then
      raise exception 'the final price must be between $0.01 and $1,000,000' using errcode = '22023';
    end if;
  end if;
  update market.listings
     set status = 'closed', done_trade_id = t.id, done_outside = (t.id is null), done_at = clock_timestamp(),
         done_day = common.calgary_day(now()),
         sold_cents = market_complete.sold_cents, reserved_trade_id = null, reserved_at = null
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
$function$;

revoke all on function public.market_complete(uuid, uuid, integer) from public, anon;
grant execute on function public.market_complete(uuid, uuid, integer) to authenticated;

CREATE OR REPLACE FUNCTION public.accounts_export()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  uid uuid := auth.uid();
begin
  if uid is null then raise exception 'sign in first' using errcode = '42501'; end if;
  return jsonb_build_object(
    'exported_day', common.calgary_day(now()),
    'account', (select jsonb_build_object('email', u.email, 'created_at', u.created_at) from auth.users u where u.id = uid),
    'profile', (select to_jsonb(p) - 'user_id' from accounts.profiles p where p.user_id = uid),
    'house', (select to_jsonb(h) - 'user_id' from houses.houses h where h.user_id = uid),
    'posts', coalesce((select jsonb_agg(jsonb_build_object('day', p.calgary_day, 'category', p.category, 'body', p.body, 'removed', p.removed_at is not null) order by p.created_at)
                       from talk.posts p where p.author_id = uid), '[]'::jsonb),
    'comments', coalesce((select jsonb_agg(jsonb_build_object('day', c.calgary_day, 'body', c.body) order by c.created_at)
                          from talk.comments c where c.author_id = uid), '[]'::jsonb),
    'guestbook_written', coalesce((select jsonb_agg(jsonb_build_object('day', g.calgary_day, 'body', g.body) order by g.created_at)
                                   from social.guestbook g where g.author_id = uid), '[]'::jsonb),
    'badges', coalesce((select jsonb_agg(b.badge) from social.badges b where b.user_id = uid), '[]'::jsonb),
    'decorations', coalesce((select jsonb_agg(i.item) from social.items i where i.owner_id = uid), '[]'::jsonb),
    'materials', coalesce((select jsonb_agg(jsonb_build_object('day', e.calgary_day, 'reason', e.reason, 'amount', e.amount) order by e.id)
                           from materials.entries e where e.user_id = uid), '[]'::jsonb),
    'verification_days', coalesce((select jsonb_agg(jsonb_build_object('community', v.community_code, 'day', v.calgary_day)) from verification.checks v where v.user_id = uid), '[]'::jsonb),
    'market_listings', coalesce((select jsonb_agg(jsonb_build_object('day', l.calgary_day, 'kind', l.kind, 'title', l.title, 'body', l.body, 'price_cents', l.price_cents, 'sold_cents', l.sold_cents, 'status', l.status))
                                 from market.listings l where l.seller_id = uid), '[]'::jsonb),
    'market_trades', coalesce((select jsonb_agg(jsonb_build_object('day', t.calgary_day, 'status', t.status, 'meet_at', t.meet_at))
                               from market.trades t where uid in (t.owner_id, t.other_id)), '[]'::jsonb),
    'adult_declaration', (select jsonb_build_object('declared_at', a.declared_at, 'wording_version', a.wording_version) from market.adults a where a.user_id = uid),
    'purchases', coalesce((select jsonb_agg(jsonb_build_object('day', p.calgary_day, 'product', p.product_key, 'amount_cents', p.amount_cents, 'currency', p.currency, 'status', p.status))
                           from payments.purchases p where p.user_id = uid), '[]'::jsonb),
    'email_settings', public.notify_prefs(),
    'sanctions', coalesce((select jsonb_agg(jsonb_build_object('day', s.calgary_day, 'kind', s.kind, 'reason', s.reason, 'until_day', s.until_day, 'lifted', s.lifted_at is not null))
                           from accounts.sanctions s where s.user_id = uid), '[]'::jsonb),
    'not_kept', 'Exact locations, home addresses, IP addresses (only a salted hash, deleted after 30 days), card details (Stripe holds them).'
  );
end
$function$;
