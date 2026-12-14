-- Module: payments (requirement §17, §6.1, §6.2, §18): the offer only after 2 weeks and Lv3; 18+
-- to pay; product amounts and the $3 minimum; each Stripe event recorded once (webhook retries);
-- one-time payments, monthly invoices (in either order with the checkout event), subscription
-- status, refunds; pack roof skins and the supporter badges; the Monument (opt-in); the "server
-- costs covered" bar; account deletion keeps purchase records without the person, and export.
begin;
select plan(42);

delete from payments.events; delete from payments.entitlements; delete from payments.subscriptions;
delete from payments.purchases; delete from payments.checkouts; delete from payments.monument;
update payments.settings set monthly_cost_cents = 5000;
delete from market.adults; delete from social.items; delete from social.badges;
delete from materials.entries; delete from talk.activity; delete from talk.posts;
delete from accounts.sanctions;
delete from accounts.profiles where user_id <> talk.crier_id();

insert into auth.users (id, aud, role, email, created_at, updated_at) values
  ('a0000000-0000-4000-8000-0000000005a1', 'authenticated', 'authenticated', 'ann@p.local', now() - interval '30 days', now()),
  ('b0000000-0000-4000-8000-0000000005b1', 'authenticated', 'authenticated', 'ben@p.local', now() - interval '3 days', now());
insert into accounts.profiles (user_id, display_name, community_code) values
  ('a0000000-0000-4000-8000-0000000005a1', 'Ann', 'MAH'),
  ('b0000000-0000-4000-8000-0000000005b1', 'Ben', 'AUB');
-- Ann has a level 3 house (enough Materials); Ben is new.
insert into materials.entries (user_id, amount, reason, ref, community_code, calgary_day)
values ('a0000000-0000-4000-8000-0000000005a1', 60, 'post', gen_random_uuid(), 'MAH', common.calgary_day(now()) - 10);
insert into talk.activity values ('a0000000-0000-4000-8000-0000000005a1', common.calgary_day(now()) - 10);

create temporary table ck (k text primary key, v uuid) on commit drop;
grant all on ck to authenticated, service_role;
create or replace function pg_temp.as_user(u text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true)
$$;

select is((select count(*)::int from payments.products), 6, 'six products (§17)');
select ok(houses.level_of('a0000000-0000-4000-8000-0000000005a1') >= 3, 'test setup: Ann is level 3');

-- Offer and checks
set local role anon;
select set_config('request.jwt.claims', '{"role": "anon"}', true);
select is((public.payments_me() ->> 'signed_in')::boolean, false, 'anon sees only the bar');
select ok(public.payments_me() ? 'covered', 'the bar is public');
select throws_ok($$ select public.payments_prepare('pack_499') $$, '42501', null, 'anon cannot buy');
reset role;
set local role authenticated;
select pg_temp.as_user('b0000000-0000-4000-8000-0000000005b1');
select is((public.payments_me() ->> 'offer')::boolean, false, 'no offer before 2 weeks and Lv3');
select pg_temp.as_user('a0000000-0000-4000-8000-0000000005a1');
select is((public.payments_me() ->> 'offer')::boolean, true, 'Ann gets the offer');
select throws_ok($$ select public.payments_prepare('pack_499') $$, '42501', 'payments are for adults (18+)', 'payments need the 18+ declaration');
reset role;
insert into market.adults (user_id, wording_version) values ('a0000000-0000-4000-8000-0000000005a1', 'v1'), ('b0000000-0000-4000-8000-0000000005b1', 'v1');
set local role authenticated;
select pg_temp.as_user('b0000000-0000-4000-8000-0000000005b1');
select throws_ok($$ select public.payments_prepare('pack_499') $$, '42501', 'support opens after two weeks and a level 3 house', 'not before 2 weeks and Lv3, even when 18+');
select pg_temp.as_user('a0000000-0000-4000-8000-0000000005a1');
select throws_ok($$ select public.payments_prepare('gold_bars') $$, '22023', 'unknown product', 'only listed products');
select throws_ok($$ select public.payments_prepare('support_once', 299) $$, '22023', 'choose an amount from $3 to $500', 'one-time support starts at $3');
select is((public.payments_prepare('pack_999', 1) ->> 'amount_cents')::int, 999, 'a fixed price ignores the amount sent');
reset role;
insert into ck select 'pack', id from payments.checkouts where product_key = 'pack_999';
set local role authenticated;
select is((public.payments_prepare('support_once', 700) ->> 'amount_cents')::int, 700, 'support with $7');
select is((public.payments_prepare('support_monthly_5') ->> 'kind'), 'monthly', 'a monthly checkout');
reset role;
insert into ck select 'once', id from payments.checkouts where product_key = 'support_once';
insert into ck select 'monthly', id from payments.checkouts where product_key = 'support_monthly_5';

-- Webhook events (service role)
set local role authenticated;
select throws_ok($$ select public.payments_record('evt_x', 'checkout.session.completed', 'paid', (select v from ck where k = 'pack')) $$, '42501', null,
  'residents cannot record payments');
reset role;
set local role service_role;
select is((public.payments_record('evt_1', 'checkout.session.completed', 'paid', (select v from ck where k = 'pack'), 'cs_1', 'pi_1', null, 999, 'cad') ->> 'duplicate')::boolean,
  false, 'the pack payment is recorded');
select is((public.payments_record('evt_1', 'checkout.session.completed', 'paid', (select v from ck where k = 'pack'), 'cs_1', 'pi_1', null, 999, 'cad') ->> 'duplicate')::boolean,
  true, 'a retried webhook changes nothing');
select is((public.payments_record('evt_1b', 'checkout.session.completed', 'paid', (select v from ck where k = 'pack'), 'cs_1', 'pi_1', null, 999, 'cad') ->> 'duplicate')::boolean,
  false, 'a second event for the same session…');
reset role;
select is((select count(*)::int from payments.purchases where stripe_ref = 'cs_1'), 1, '…still records one purchase');
select is((select array_agg(skin order by skin) from payments.entitlements where user_id = 'a0000000-0000-4000-8000-0000000005a1'), array['gold'], 'the golden roof is unlocked');
select ok(exists (select 1 from social.badges where user_id = 'a0000000-0000-4000-8000-0000000005a1' and badge = 'pioneer_supporter'), 'Pioneer supporter badge');
select ok(exists (select 1 from social.items where owner_id = 'a0000000-0000-4000-8000-0000000005a1' and item = 'pioneer_flag'), 'with its flag');
select is((select coalesce(sum(amount), 0)::int from materials.entries where user_id = 'a0000000-0000-4000-8000-0000000005a1' and reason <> 'post'), 0, 'never Materials');
set local role service_role;
select public.payments_record('evt_2', 'checkout.session.completed', 'paid', (select v from ck where k = 'once'), 'cs_2', 'pi_2', null, 700, 'cad');
-- Monthly: the invoice arrives before the subscription event
select public.payments_record('evt_3', 'invoice.paid', 'invoice_paid', (select v from ck where k = 'monthly'), 'in_1', 'pi_3', 'sub_1', 500, 'cad');
select public.payments_record('evt_4', 'customer.subscription.created', 'subscription', (select v from ck where k = 'monthly'), null, null, 'sub_1', null, null, 'active');
-- Next month's invoice has only the subscription
select public.payments_record('evt_5', 'invoice.paid', 'invoice_paid', null, 'in_2', 'pi_4', 'sub_1', 500, 'cad');
reset role;
select is((select count(*)::int from payments.purchases where product_key = 'support_monthly_5'), 2, 'two monthly invoices, recorded either way');
select is((select user_id from payments.subscriptions where stripe_subscription_id = 'sub_1'), 'a0000000-0000-4000-8000-0000000005a1'::uuid, 'the subscription belongs to Ann');
select ok(exists (select 1 from social.badges where user_id = 'a0000000-0000-4000-8000-0000000005a1' and badge = 'monthly_supporter'), 'Monthly supporter badge');
set local role authenticated;
select pg_temp.as_user('a0000000-0000-4000-8000-0000000005a1');
select is((public.payments_me() ->> 'monthly_active'), 'support_monthly_5', 'Ann supports monthly');
select throws_ok($$ select public.payments_prepare('support_monthly_3') $$, '23505', 'you already support monthly', 'one monthly support at a time');
-- The bar: 9.99 + 7 + 5 + 5 = 26.99 of 50 → 54%
select is((public.payments_covered() ->> 'percent')::int, 54, 'server costs 54% covered this month');
-- Roof skins
reset role;
set local role authenticated;
select is((public.houses_set_colour('gold') ->> 'colour'), 'gold', 'Ann paints her roof gold');
select throws_ok($$ select public.houses_set_colour('copper') $$, '42501', 'this roof comes with a supporter pack', 'copper needs the bigger pack');
-- The Monument is opt-in
select is(jsonb_array_length(public.payments_monument()), 0, 'not on the Monument without opting in');
select is((public.payments_set_monument(true) ->> 'monument')::boolean, true, 'Ann opts in');
select is((public.payments_monument() -> 0 ->> 'name'), 'Ann', 'her name is on the Monument');
reset role;

-- Refund of the pack takes the roof skin back
set local role service_role;
select public.payments_record('evt_6', 'charge.refunded', 'refunded', null, null, 'pi_1');
reset role;
select is((select status from payments.purchases where stripe_ref = 'cs_1'), 'refunded', 'the pack is refunded');
select is((select count(*)::int from payments.entitlements where user_id = 'a0000000-0000-4000-8000-0000000005a1'), 0, 'its roof skin is taken back');

-- Export and deletion
set local role authenticated;
select pg_temp.as_user('a0000000-0000-4000-8000-0000000005a1');
select is(jsonb_array_length(public.accounts_export() -> 'purchases'), 4, 'the export lists my purchases');
select throws_ok($$ select public.accounts_delete_me('DELETE') $$, '22023', 'cancel your monthly support first', 'cancel monthly support before deleting');
reset role;
set local role service_role;
select public.payments_record('evt_7', 'customer.subscription.deleted', 'subscription', null, null, null, 'sub_1', null, null, 'canceled');
reset role;
set local role authenticated;
select throws_ok($$ select public.accounts_delete_me('yes') $$, '22023', 'type DELETE to confirm', 'deleting needs the word DELETE');
select is((public.accounts_delete_me('DELETE') ->> 'deleted')::boolean, true, 'Ann deletes her account');
reset role;
select is((select count(*)::int from accounts.profiles where user_id = 'a0000000-0000-4000-8000-0000000005a1'), 0, 'her profile is gone');
select is((select count(*)::int from payments.purchases where user_id is null and stripe_ref in ('cs_1', 'cs_2', 'in_1', 'in_2')), 4,
  'purchase records stay for tax, without the person');

select * from finish();
rollback;
