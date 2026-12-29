-- Module: market — listing photos (requirement v2.34 §13.3, M14F).
--  * Up to 4 optional photos on a listing, the same for everyone.
--  * The files live in the public Storage bucket `market-photos` under random names; clients can
--    neither write nor list it. The Edge Function `market-photo` checks each file and removes its
--    metadata (a phone writes the place into it), then stores it with the service role.
--  * Deleting a row here queues its files; the Edge Function `market-photo-clean` deletes them.

create table market.photos (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users (id) on delete cascade,
  -- Null until the listing is posted; photos of a listing never posted go after a day.
  listing_id uuid references market.listings (id) on delete cascade,
  position smallint,
  -- Null until the checked file is stored.
  ready_at timestamptz,
  created_at timestamptz not null default now()
);
alter table market.photos enable row level security;
create index market_photos_listing on market.photos (listing_id, position) where listing_id is not null;
create index market_photos_owner on market.photos (owner_id, created_at);

create table market.photo_trash (
  photo_id uuid primary key,
  created_at timestamptz not null default now()
);
alter table market.photo_trash enable row level security;

alter table market.listings add column closed_at timestamptz;
-- When an earlier listing closed is not known; its month of keeping photos starts now (it has none).
update market.listings set closed_at = coalesce(done_at, now()) where status = 'closed';

create function market.photos_per_listing() returns integer language sql immutable set search_path = '' as $$ select 4 $$;
create function market.photo_uploads_per_day() returns integer language sql immutable set search_path = '' as $$ select 60 $$;

create function market.photo_ids(p_listing uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(p.id order by p.position), '[]'::jsonb) from market.photos p where p.listing_id = p_listing
$$;

create function market.on_photo_deleted()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into market.photo_trash (photo_id) values (old.id) on conflict do nothing;
  return null;
end
$$;
create trigger market_photo_deleted after delete on market.photos for each row execute function market.on_photo_deleted();

create function market.on_listing_closed()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.closed_at := case when new.status = 'closed' then coalesce(old.closed_at, now()) end;
  return new;
end
$$;
create trigger market_listing_closed before update of status on market.listings for each row execute function market.on_listing_closed();

-- Photos never posted go after a day; those of a closed or done listing after 30 days, like its chats.
-- Held: listings waiting for the operator, and trades with a no-show report.
create function market.purge_photos()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer;
begin
  delete from market.photos p
   where (p.listing_id is null and p.created_at < now() - interval '24 hours')
      or exists (
        select 1 from market.listings l
        where l.id = p.listing_id and l.status = 'closed' and l.closed_at < now() - interval '30 days'
          and l.hidden_at is null
          and not exists (select 1 from market.reports r where r.listing_id = l.id and r.qualified)
          and not exists (select 1 from market.no_shows s join market.trades t on t.id = s.trade_id where t.listing_id = l.id));
  get diagnostics n = row_count;
  return n;
end
$$;
select cron.schedule('market-purge-photos', '25 * * * *', 'select market.purge_photos()');

-- An upload starts here, as the resident: who may post may upload, within a daily limit.
create function public.market_photo_begin()
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := market.require_trader();
  photo uuid;
begin
  perform pg_advisory_xact_lock(hashtextextended('market-photo:' || uid::text, 0));
  if (select count(*) from market.photos p where p.owner_id = uid and p.created_at > now() - interval '24 hours') >= market.photo_uploads_per_day() then
    raise exception 'that is enough photos for today' using errcode = '54000';
  end if;
  insert into market.photos (owner_id) values (uid) returning id into photo;
  return photo;
end
$$;

-- Edge Functions only: the checked file is stored / files to delete / files deleted.
create function public.market_photo_ready(photo_id uuid)
returns void
language sql
volatile
security definer
set search_path = ''
as $$ update market.photos p set ready_at = now() where p.id = photo_id and p.ready_at is null $$;

create function public.market_photo_trash(batch integer default 100)
returns uuid[]
language sql
stable
security definer
set search_path = ''
as $$ select coalesce(array_agg(x.photo_id), '{}') from (select t.photo_id from market.photo_trash t order by t.created_at limit least(greatest(batch, 1), 500)) x $$;

create function public.market_photo_trashed(photo_ids uuid[])
returns void
language sql
volatile
security definer
set search_path = ''
as $$ delete from market.photo_trash t where t.photo_id = any (photo_ids) $$;

drop function public.market_create_listing(uuid, text, text, text, integer, text, boolean, boolean);
CREATE OR REPLACE FUNCTION public.market_create_listing(action_id uuid, kind text, title text, body text, price_cents integer DEFAULT NULL::integer, handover text DEFAULT 'home'::text, pay_cash boolean DEFAULT true, pay_etransfer boolean DEFAULT false, photo_ids uuid[] DEFAULT '{}'::uuid[])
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
  attached integer;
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
  if cardinality(pics) > market.photos_per_listing() then
    raise exception 'a listing has at most % photos', market.photos_per_listing() using errcode = '22023';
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
  -- Only my own uploaded photos that are on no other listing, in the order given.
  update market.photos p set listing_id = l.id, position = o.n
    from unnest(pics) with ordinality o(id, n)
   where p.id = o.id and p.owner_id = uid and p.listing_id is null and p.ready_at is not null;
  get diagnostics attached = row_count;
  if attached <> cardinality(pics) then
    raise exception 'a photo is missing — add it again' using errcode = '22023';
  end if;
  -- A market post still counts as Talk activity (active resident), but earns no Materials (v2.17).
  perform talk.note_activity(uid);
  return jsonb_build_object('listing', market.listing_json(l, uid));
end
$function$;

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
    'hidden', l.hidden_at is not null,
    'photos', market.photo_ids(l.id)
  )
$function$;

CREATE OR REPLACE FUNCTION market.moderation_queue()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce(jsonb_agg(q order by (q ->> 'hidden')::boolean desc, (q ->> 'reports')::int desc), '[]'::jsonb)
  from (
    select jsonb_build_object(
      'kind', 'listing',
      'id', l.id,
      'body', l.title || case when l.body <> '' then ' — ' || l.body else '' end,
      'author_name', accounts.display_name_of(l.seller_id),
      'author_key', common.public_key(l.seller_id),
      'community_name', communities.name_of(l.community_code),
      'day', l.calgary_day,
      'photos', market.photo_ids(l.id),
      'hidden', l.hidden_at is not null,
      'reports', (select count(*) from market.reports r where r.listing_id = l.id and r.qualified),
      'reasons', (select coalesce(jsonb_agg(distinct r.reason), '[]'::jsonb) from market.reports r where r.listing_id = l.id)
    ) as q
    from market.listings l
    where l.removed_at is null
      and (l.hidden_at is not null or exists (select 1 from market.reports r where r.listing_id = l.id and r.qualified))
    limit 200
  ) x
$function$;

CREATE OR REPLACE FUNCTION market.remove_listing(p_listing uuid)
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
  delete from market.photos p where p.listing_id = l.id;
  -- Listings posted before v2.17 may have earned Materials.
  perform materials.revoke(l.seller_id, 'market_post', l.id);
end
$function$;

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
    'market_listings', coalesce((select jsonb_agg(jsonb_build_object('day', l.calgary_day, 'kind', l.kind, 'title', l.title, 'body', l.body, 'price_cents', l.price_cents, 'sold_cents', l.sold_cents, 'status', l.status, 'photos', market.photo_ids(l.id)))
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

revoke all on all functions in schema market from public;
revoke all on function public.market_create_listing(uuid, text, text, text, integer, text, boolean, boolean, uuid[]) from public, anon;
revoke all on function public.market_photo_begin() from public, anon;
revoke all on function public.market_photo_ready(uuid) from public, anon, authenticated;
revoke all on function public.market_photo_trash(integer) from public, anon, authenticated;
revoke all on function public.market_photo_trashed(uuid[]) from public, anon, authenticated;
grant execute on function public.market_create_listing(uuid, text, text, text, integer, text, boolean, boolean, uuid[]) to authenticated;
grant execute on function public.market_photo_begin() to authenticated;
grant execute on function public.market_photo_ready(uuid), public.market_photo_trash(integer), public.market_photo_trashed(uuid[]) to service_role;
grant execute on function market.purge_photos() to service_role;

-- The bucket. Postgres without the Storage service (CI database job) has no such table or columns.
do $do$
begin
  if exists (select 1 from information_schema.columns where table_schema = 'storage' and table_name = 'buckets' and column_name = 'allowed_mime_types') then
    execute $q$insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
      values ('market-photos', 'market-photos', true, 800000, '{image/jpeg}')
      on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types$q$;
  end if;
end
$do$;
