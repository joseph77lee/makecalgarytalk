-- Module: market — moderation internals for the operator's admin screen (requirement.md v2.6 §12.1).

create or replace function market.seller_of(p_listing uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$ select seller_id from market.listings where id = p_listing $$;

-- Internal (operator): hidden listings and reported ones.
create or replace function market.moderation_queue()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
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
      'hidden', l.hidden_at is not null,
      'reports', (select count(*) from market.reports r where r.listing_id = l.id and r.qualified),
      'reasons', (select coalesce(jsonb_agg(distinct r.reason), '[]'::jsonb) from market.reports r where r.listing_id = l.id)
    ) as q
    from market.listings l
    where l.removed_at is null
      and (l.hidden_at is not null or exists (select 1 from market.reports r where r.listing_id = l.id and r.qualified))
    limit 200
  ) x
$$;

create or replace function market.restore_listing(p_listing uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  update market.listings set hidden_at = null where id = p_listing and removed_at is null;
  if not found then raise exception 'listing not found' using errcode = 'P0002'; end if;
  update market.reports set qualified = false where listing_id = p_listing;
end
$$;

-- Removed: gone from the market, its open trades cancelled, its Materials revoked (§11).
create or replace function market.remove_listing(p_listing uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  l market.listings;
begin
  update market.listings set removed_at = coalesce(removed_at, now()), status = 'closed' where id = p_listing returning * into l;
  if not found then raise exception 'listing not found' using errcode = 'P0002'; end if;
  update market.trades set status = 'cancelled' where listing_id = l.id and status in ('proposed', 'confirmed');
  perform materials.revoke(l.seller_id, 'market_post', l.id);
end
$$;

revoke all on function market.seller_of(uuid) from public;
revoke all on function market.moderation_queue() from public;
revoke all on function market.restore_listing(uuid) from public;
revoke all on function market.remove_listing(uuid) from public;
