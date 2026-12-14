-- Module: accounts — delete my account (self-serve) and export my data (requirement.md v2.7 §18).
--
-- Deleting removes the sign-in account at once; every table that holds the resident's data either
-- cascades (profile, posts, comments, guestbook entries, house, decorations, reactions, reviews
-- written by or about them, market listings and trades, verification days, settings) or clears
-- the link (purchase records kept for tax for 6 years with no person attached; the operator log).
-- Counts that never go backward keep their numbers without the person (era transitions, built
-- buildings). An open monthly subscription must be cancelled first, so no one keeps paying.

create or replace function public.accounts_delete_me(confirm text)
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
  if confirm is distinct from 'DELETE' then raise exception 'type DELETE to confirm' using errcode = '22023'; end if;
  if exists (select 1 from payments.subscriptions s where s.user_id = uid and s.status in ('active', 'trialing', 'past_due')) then
    raise exception 'cancel your monthly support first' using errcode = '22023';
  end if;
  if uid = talk.crier_id() then raise exception 'the Town Crier cannot be deleted' using errcode = '22023'; end if;
  delete from auth.users where id = uid;
  return jsonb_build_object('deleted', true);
end
$$;

-- Everything the site keeps about me, as one JSON document (PIPEDA access request, self-serve).
create or replace function public.accounts_export()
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
    'market_listings', coalesce((select jsonb_agg(jsonb_build_object('day', l.calgary_day, 'kind', l.kind, 'title', l.title, 'body', l.body, 'price_cents', l.price_cents, 'status', l.status))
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
$$;

revoke all on function public.accounts_delete_me(text) from public;
revoke all on function public.accounts_export() from public;
grant execute on function public.accounts_delete_me(text) to authenticated;
grant execute on function public.accounts_export() to authenticated;
