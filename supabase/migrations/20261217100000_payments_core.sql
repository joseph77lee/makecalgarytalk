-- Module: payments — supporting the site (requirement.md v2.7 §17, §6.1, §18): one-time support
-- (from $3), monthly support ($3 / $5) and supporter packs ($4.99 / $9.99 / $19.99) through Stripe
-- Checkout with Stripe Tax. Nothing sold gives a game advantage (never Materials, votes or roles).
--
-- Flow: the Edge Function `payments-checkout` asks `payments_prepare` (signed in, 18+, eligible)
-- for a checkout id, opens a Stripe Checkout Session with that id, and records the session. Stripe
-- calls `payments-webhook`; it verifies the signature and passes the essential fields to
-- `payments_record` (service role), which records each Stripe event once (idempotent by event id).
-- Purchase records keep only what tax rules need (product, amount, currency, day, Stripe ids);
-- they stay for 6 years even after the resident deletes the account (user link cleared).

create schema if not exists payments;
revoke all on schema payments from public;

create table payments.products (
  key text primary key,
  name text not null,
  kind text not null check (kind in ('one_time', 'monthly', 'pack')),
  -- Fixed price in cents, or null for "choose an amount" (one-time support, min_cents up).
  amount_cents integer,
  min_cents integer,
  sort integer not null
);
alter table payments.products enable row level security;
insert into payments.products (key, name, kind, amount_cents, min_cents, sort) values
  ('support_once', 'Support MakeCalgaryTalk', 'one_time', null, 300, 1),
  ('support_monthly_3', 'Monthly supporter ($3)', 'monthly', 300, null, 2),
  ('support_monthly_5', 'Monthly supporter ($5)', 'monthly', 500, null, 3),
  ('pack_499', 'Supporter pack: Pioneer', 'pack', 499, null, 4),
  ('pack_999', 'Supporter pack: Golden roof', 'pack', 999, null, 5),
  ('pack_1999', 'Supporter pack: Copper & gold', 'pack', 1999, null, 6)
on conflict (key) do update set name = excluded.name, kind = excluded.kind, amount_cents = excluded.amount_cents,
  min_cents = excluded.min_cents, sort = excluded.sort;

-- What a pack unlocks besides its badge and yard item (house roof skins).
create or replace function payments.pack_skins(p_product text)
returns text[]
language sql
immutable
set search_path = ''
as $$ select case p_product when 'pack_999' then array['gold'] when 'pack_1999' then array['gold', 'copper'] else array[]::text[] end $$;

-- One row per checkout started on the site; the Stripe ids are filled in as Stripe reports back.
create table payments.checkouts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users (id) on delete set null,
  product_key text not null references payments.products (key),
  amount_cents integer not null,
  stripe_session_id text unique,
  status text not null default 'open' check (status in ('open', 'paid', 'expired')),
  calgary_day date not null,
  created_at timestamptz not null default now()
);
alter table payments.checkouts enable row level security;

-- Stripe events seen (idempotency).
create table payments.events (
  id text primary key,
  type text not null,
  received_at timestamptz not null default now()
);
alter table payments.events enable row level security;

-- Money received (one-time payments and each paid monthly invoice). Amounts are before tax.
create table payments.purchases (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users (id) on delete set null,
  checkout_id uuid references payments.checkouts (id) on delete set null,
  product_key text not null references payments.products (key),
  amount_cents integer not null check (amount_cents >= 0),
  currency text not null,
  -- The Stripe object that paid (checkout session or invoice) and its payment intent, for refunds.
  stripe_ref text not null unique,
  stripe_payment_intent text,
  status text not null default 'paid' check (status in ('paid', 'refunded')),
  calgary_day date not null,
  created_at timestamptz not null default now()
);
alter table payments.purchases enable row level security;
create index purchases_user on payments.purchases (user_id);
create index purchases_pi on payments.purchases (stripe_payment_intent);

create table payments.subscriptions (
  stripe_subscription_id text primary key,
  user_id uuid references auth.users (id) on delete set null,
  checkout_id uuid references payments.checkouts (id) on delete set null,
  product_key text not null references payments.products (key),
  status text not null,
  updated_at timestamptz not null default now()
);
alter table payments.subscriptions enable row level security;

-- Roof skins a resident owns (from packs).
create table payments.entitlements (
  user_id uuid not null references auth.users (id) on delete cascade,
  skin text not null,
  purchase_id uuid references payments.purchases (id) on delete set null,
  primary key (user_id, skin)
);
alter table payments.entitlements enable row level security;

-- Supporters' Monument (opt-in, §17).
create table payments.monument (
  user_id uuid primary key references auth.users (id) on delete cascade,
  opted_in boolean not null
);
alter table payments.monument enable row level security;

-- The operator's monthly server cost for the "server costs N% covered" bar.
create table payments.settings (
  id boolean primary key default true check (id),
  monthly_cost_cents integer not null default 5000 check (monthly_cost_cents > 0)
);
alter table payments.settings enable row level security;
insert into payments.settings (id) values (true) on conflict do nothing;

-- ---------------------------------------------------------------------------------------------
-- Helpers

create or replace function payments.eligible(p_user uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  -- §6.2 step 8: the first offer only after 2 weeks and house Lv3; §6.1: 18+ to pay.
  select jsonb_build_object(
    'old_enough', accounts.created_at_of(p_user) <= now() - interval '14 days',
    'level_3', houses.level_of(p_user) >= 3,
    'adult', market.is_adult(p_user))
$$;

create or replace function payments.ever_monthly(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from payments.purchases p join payments.products pr on pr.key = p.product_key
                 where p.user_id = p_user and p.status = 'paid' and pr.kind = 'monthly')
$$;

create or replace function payments.bought_pack(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from payments.purchases p join payments.products pr on pr.key = p.product_key
                 where p.user_id = p_user and p.status = 'paid' and pr.kind = 'pack')
$$;

create or replace function payments.covered()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with m as (
    select coalesce(sum(p.amount_cents), 0) as raised
    from payments.purchases p
    where p.status = 'paid' and date_trunc('month', p.calgary_day) = date_trunc('month', common.calgary_day(now()))
  )
  select jsonb_build_object('percent', least(100, round(100.0 * m.raised / s.monthly_cost_cents))::integer,
                            'month', to_char(common.calgary_day(now()), 'FMMonth'))
  from m, payments.settings s
$$;

-- ---------------------------------------------------------------------------------------------
-- Reads

-- The support card: products, whether the offer shows, the bar, my supporter state.
create or replace function public.payments_me()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  e jsonb;
begin
  if uid is null then
    return jsonb_build_object('signed_in', false, 'covered', payments.covered());
  end if;
  e := payments.eligible(uid);
  return jsonb_build_object(
    'signed_in', true,
    'offer', (e ->> 'old_enough')::boolean and (e ->> 'level_3')::boolean,
    'eligibility', e,
    'covered', payments.covered(),
    'products', (select jsonb_agg(jsonb_build_object('key', p.key, 'name', p.name, 'kind', p.kind, 'amount_cents', p.amount_cents, 'min_cents', p.min_cents) order by p.sort) from payments.products p),
    'supporter', exists (select 1 from payments.purchases p where p.user_id = uid and p.status = 'paid'),
    'monthly_active', (select s.product_key from payments.subscriptions s where s.user_id = uid and s.status in ('active', 'trialing', 'past_due') limit 1),
    'skins', coalesce((select jsonb_agg(x.skin order by x.skin) from payments.entitlements x where x.user_id = uid), '[]'::jsonb),
    'monument', coalesce((select m.opted_in from payments.monument m where m.user_id = uid), false)
  );
end
$$;

-- The Supporters' Monument: names of supporters who opted in (first support day order; days only).
create or replace function public.payments_monument()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('name', x.name, 'since', x.since) order by x.since, x.name), '[]'::jsonb)
  from (
    select accounts.display_name_of(m.user_id) as name, min(p.calgary_day) as since
    from payments.monument m
    join payments.purchases p on p.user_id = m.user_id and p.status = 'paid'
    where m.opted_in and accounts.display_name_of(m.user_id) is not null
    group by m.user_id
  ) x
$$;

create or replace function public.payments_covered()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$ select payments.covered() $$;

-- ---------------------------------------------------------------------------------------------
-- Writes

create or replace function public.payments_set_monument(opted_in boolean)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then raise exception 'sign in first' using errcode = '42501'; end if;
  insert into payments.monument (user_id, opted_in) values (uid, coalesce(payments_set_monument.opted_in, false))
  on conflict (user_id) do update set opted_in = excluded.opted_in;
  return public.payments_me();
end
$$;

-- A checkout is about to start (called by payments-checkout with the resident's token).
create or replace function public.payments_prepare(product text, amount_cents integer default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  p payments.products;
  e jsonb;
  amount integer;
  cid uuid;
begin
  if uid is null then raise exception 'sign in first' using errcode = '42501'; end if;
  select * into p from payments.products where key = payments_prepare.product;
  if not found then raise exception 'unknown product' using errcode = '22023'; end if;
  e := payments.eligible(uid);
  if not (e ->> 'adult')::boolean then raise exception 'payments are for adults (18+)' using errcode = '42501'; end if;
  if not ((e ->> 'old_enough')::boolean and (e ->> 'level_3')::boolean) then
    raise exception 'support opens after two weeks and a level 3 house' using errcode = '42501';
  end if;
  amount := coalesce(p.amount_cents, payments_prepare.amount_cents);
  if amount is null or amount < coalesce(p.min_cents, 1) or amount > 50000 then
    raise exception 'choose an amount from $3 to $500' using errcode = '22023';
  end if;
  if p.kind = 'monthly' and exists (select 1 from payments.subscriptions s where s.user_id = uid and s.status in ('active', 'trialing', 'past_due')) then
    raise exception 'you already support monthly' using errcode = '23505';
  end if;
  insert into payments.checkouts (user_id, product_key, amount_cents, calgary_day)
  values (uid, p.key, amount, common.calgary_day(now())) returning id into cid;
  return jsonb_build_object('checkout_id', cid, 'product', p.key, 'name', p.name, 'kind', p.kind, 'amount_cents', amount);
end
$$;

-- (service role) The Stripe session that belongs to a checkout.
create or replace function public.payments_attach_session(checkout_id uuid, session_id text)
returns void
language sql
volatile
security definer
set search_path = ''
as $$ update payments.checkouts set stripe_session_id = session_id where id = checkout_id and stripe_session_id is null $$;

-- (service role) One Stripe event, already verified and reduced to what is needed. Idempotent:
-- an event id seen before changes nothing. kind:
--   paid          one-time payment completed (ref = checkout session; checkout_id)
--   invoice_paid  a monthly invoice paid (ref = invoice; subscription_id; checkout_id from metadata)
--   subscription  a subscription's status changed (subscription_id, status; checkout_id)
--   refunded      a payment fully refunded (payment_intent)
create or replace function public.payments_record(event_id text, event_type text, kind text, checkout_id uuid default null,
                                                  ref text default null, payment_intent text default null, subscription_id text default null,
                                                  amount_cents integer default null, currency text default null, status text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
#variable_conflict use_variable
declare
  c payments.checkouts;
  pid uuid;
  who uuid;
  inserted integer;
begin
  insert into payments.events (id, type) values (event_id, event_type) on conflict do nothing;
  get diagnostics inserted = row_count;
  if inserted = 0 then return jsonb_build_object('duplicate', true); end if;

  if checkout_id is not null then select * into c from payments.checkouts x where x.id = checkout_id; end if;

  if kind = 'paid' then
    if c.id is null then raise exception 'unknown checkout' using errcode = 'P0002'; end if;
    insert into payments.purchases (user_id, checkout_id, product_key, amount_cents, currency, stripe_ref, stripe_payment_intent, calgary_day)
    values (c.user_id, c.id, c.product_key, coalesce(amount_cents, c.amount_cents), lower(coalesce(currency, 'cad')), ref, payment_intent, common.calgary_day(now()))
    on conflict (stripe_ref) do nothing
    returning id into pid;
    update payments.checkouts set status = 'paid' where id = c.id;
    if pid is not null and c.user_id is not null then
      insert into payments.entitlements (user_id, skin, purchase_id)
      select c.user_id, s, pid from unnest(payments.pack_skins(c.product_key)) s on conflict do nothing;
      perform social.award(c.user_id);
    end if;
  elsif kind = 'invoice_paid' then
    -- The subscription may not be recorded yet (Stripe does not order events): use the checkout.
    select s.user_id into who from payments.subscriptions s where s.stripe_subscription_id = subscription_id;
    if who is null and c.id is not null then who := c.user_id; end if;
    if c.id is null and subscription_id is not null then
      select * into c from payments.checkouts x where x.id = (select s.checkout_id from payments.subscriptions s where s.stripe_subscription_id = subscription_id);
    end if;
    if c.id is null then raise exception 'unknown subscription' using errcode = 'P0002'; end if;
    insert into payments.subscriptions (stripe_subscription_id, user_id, checkout_id, product_key, status)
    values (subscription_id, coalesce(who, c.user_id), c.id, c.product_key, 'active')
    on conflict (stripe_subscription_id) do nothing;
    insert into payments.purchases (user_id, checkout_id, product_key, amount_cents, currency, stripe_ref, stripe_payment_intent, calgary_day)
    values (coalesce(who, c.user_id), c.id, c.product_key, coalesce(amount_cents, c.amount_cents), lower(coalesce(currency, 'cad')), ref, payment_intent, common.calgary_day(now()))
    on conflict (stripe_ref) do nothing;
    update payments.checkouts set status = 'paid' where id = c.id;
    if coalesce(who, c.user_id) is not null then perform social.award(coalesce(who, c.user_id)); end if;
  elsif kind = 'subscription' then
    if subscription_id is null or status is null then raise exception 'subscription and status needed' using errcode = '22023'; end if;
    update payments.subscriptions s set status = payments_record.status, updated_at = now() where s.stripe_subscription_id = subscription_id;
    if not found and c.id is not null then
      insert into payments.subscriptions (stripe_subscription_id, user_id, checkout_id, product_key, status)
      values (subscription_id, c.user_id, c.id, c.product_key, status);
    end if;
  elsif kind = 'refunded' then
    update payments.purchases p set status = 'refunded' where p.stripe_payment_intent = payment_intent and p.status = 'paid'
    returning p.id into pid;
    -- A refunded pack takes its roof skins back (badges and decorations stay: they are cosmetic).
    if pid is not null then delete from payments.entitlements e where e.purchase_id = pid; end if;
  else
    raise exception 'unknown event kind' using errcode = '22023';
  end if;
  return jsonb_build_object('duplicate', false);
end
$$;

-- ---------------------------------------------------------------------------------------------
-- houses: roof skins from packs ('gold', 'copper') besides the 8 colours of level 3.

alter table houses.houses drop constraint if exists houses_colour_check;
alter table houses.houses add constraint houses_colour_check
  check (colour in ('red', 'ochre', 'green', 'teal', 'blue', 'plum', 'white', 'charcoal', 'gold', 'copper'));

create or replace function public.houses_set_colour(colour text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  h houses.houses;
begin
  if uid is null then
    raise exception 'sign in first' using errcode = '42501';
  end if;
  if houses.level_of(uid) < 3 then
    raise exception 'house colours open at level 3' using errcode = '42501';
  end if;
  if colour is not null and colour not in ('red', 'ochre', 'green', 'teal', 'blue', 'plum', 'white', 'charcoal', 'gold', 'copper') then
    raise exception 'unknown colour' using errcode = '22023';
  end if;
  if colour in ('gold', 'copper') and not exists (select 1 from payments.entitlements e where e.user_id = uid and e.skin = colour) then
    raise exception 'this roof comes with a supporter pack' using errcode = '42501';
  end if;
  perform houses.ensure(uid);
  update houses.houses set colour = houses_set_colour.colour, updated_at = now() where user_id = uid returning * into h;
  return houses.house_json(h);
end
$$;

-- social: the supporter badges (redefined with every earlier badge).
create or replace function social.badge_catalog()
returns table (badge text, name text, item text, item_name text)
language sql
immutable
set search_path = ''
as $$
  values
    ('first_post', 'First post', 'flower_bed', 'Flower bed'),
    ('welcome', 'Settled in', 'birdhouse', 'Birdhouse'),
    ('lanterns_3', 'Three lanterns', 'lamp_post', 'Lamp post'),
    ('lanterns_7', 'A week of answers', 'bench', 'Bench'),
    ('helpful_10', 'Helpful neighbour', 'well', 'Well'),
    ('guestbook_3', 'Good neighbour', 'mailbox', 'Painted mailbox'),
    ('held_wall', 'Held the wall', 'wall_shield', 'Wall shield'),
    ('met_fort', 'Met everyone in the fort', 'hitching_post', 'Hitching post'),
    ('found_cat', 'Found the fort cat', 'cat_bowl', 'Cat''s bowl'),
    ('original_fort', 'Original resident of the Fort Era', 'fort_plaque', 'Fort Era plaque'),
    ('met_railway', 'Met everyone at the station', 'luggage_cart', 'Luggage cart'),
    ('monthly_supporter', 'Monthly supporter', 'supporter_lantern', 'Supporter''s lantern'),
    ('pioneer_supporter', 'Pioneer supporter', 'pioneer_flag', 'Pioneer flag')
$$;

create or replace function social.award(p_user uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  today date := common.calgary_day(now());
  earned text[] := array[]::text[];
  b record;
begin
  if jsonb_array_length(talk.posts_by(p_user, p_user, 1)) > 0 then
    earned := array_append(earned, 'first_post');
  end if;
  if talk.has_answered(p_user, 'WELCOME', null) then earned := array_append(earned, 'welcome'); end if;
  if questions.streak_of(p_user) >= 3 then earned := array_append(earned, 'lanterns_3'); end if;
  if questions.streak_of(p_user) >= 7 then earned := array_append(earned, 'lanterns_7'); end if;
  if (select coalesce(sum(amount), 0) from materials.entries where user_id = p_user and reason = 'helpful_received' and amount > 0) >= 10 then
    earned := array_append(earned, 'helpful_10');
  end if;
  if (select count(distinct house_id) from social.guestbook where author_id = p_user and removed_at is null) >= 3 then
    earned := array_append(earned, 'guestbook_3');
  end if;
  if weather.held_wall(p_user) then earned := array_append(earned, 'held_wall'); end if;
  if discovery.met_all_fort(p_user) then earned := array_append(earned, 'met_fort'); end if;
  if discovery.found_cat(p_user) then earned := array_append(earned, 'found_cat'); end if;
  if eras.original_of(p_user, 'fort') then earned := array_append(earned, 'original_fort'); end if;
  if discovery.met_all_railway(p_user) then earned := array_append(earned, 'met_railway'); end if;
  if payments.ever_monthly(p_user) then earned := array_append(earned, 'monthly_supporter'); end if;
  if payments.bought_pack(p_user) then earned := array_append(earned, 'pioneer_supporter'); end if;
  for b in select c.* from social.badge_catalog() c where c.badge = any (earned) loop
    insert into social.badges (user_id, badge, calgary_day) values (p_user, b.badge, today) on conflict do nothing;
    if found then
      insert into social.items (owner_id, item, calgary_day) values (p_user, b.item, today);
    end if;
  end loop;
end
$$;

-- ops: the monthly server cost for the bar.
create or replace function public.ops_server_cost(cents integer default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := ops.require_operator();
begin
  if cents is not null then
    if cents <= 0 or cents > 10000000 then raise exception 'a monthly cost in cents' using errcode = '22023'; end if;
    update payments.settings set monthly_cost_cents = cents;
    perform ops.note(uid, 'payments.server_cost', cents::text, null);
  end if;
  return jsonb_build_object('monthly_cost_cents', (select monthly_cost_cents from payments.settings), 'covered', payments.covered(),
    'this_month_cents', (select coalesce(sum(amount_cents), 0) from payments.purchases p where p.status = 'paid'
                         and date_trunc('month', p.calgary_day) = date_trunc('month', common.calgary_day(now()))));
end
$$;

do $$
declare f text;
begin
  foreach f in array array['payments.pack_skins(text)', 'payments.eligible(uuid)', 'payments.ever_monthly(uuid)',
                           'payments.bought_pack(uuid)', 'payments.covered()'] loop
    execute format('revoke all on function %s from public', f);
  end loop;
end $$;
revoke all on function public.payments_me() from public;
revoke all on function public.payments_monument() from public;
revoke all on function public.payments_covered() from public;
revoke all on function public.payments_set_monument(boolean) from public;
revoke all on function public.payments_prepare(text, integer) from public;
revoke all on function public.payments_attach_session(uuid, text) from public;
revoke all on function public.payments_record(text, text, text, uuid, text, text, text, integer, text, text) from public;
revoke all on function public.ops_server_cost(integer) from public;
grant execute on function public.payments_me() to anon, authenticated;
grant execute on function public.payments_monument() to anon, authenticated;
grant execute on function public.payments_covered() to anon, authenticated;
grant execute on function public.payments_set_monument(boolean) to authenticated;
grant execute on function public.payments_prepare(text, integer) to authenticated;
grant execute on function public.payments_attach_session(uuid, text) to service_role;
grant execute on function public.payments_record(text, text, text, uuid, text, text, text, integer, text, text) to service_role;
grant execute on function public.ops_server_cost(integer) to authenticated;
