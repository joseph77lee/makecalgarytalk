-- Modules: accounts, talk, social, market, ops — tell the author when the operator removes something (requirement v2.39 §12.1).
-- One notice per removal, shown until acknowledged; it says what was removed and why, never who reported it.

create table accounts.removals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  item_id uuid not null,
  what text not null check (what in ('post', 'post_photos', 'comment', 'entry', 'listing', 'listing_photos', 'note')),
  excerpt text not null,
  reason text not null check (reason in ('spam', 'personal_info', 'hate', 'graphic', 'not_allowed', 'other')),
  note text check (char_length(note) between 1 and 300),
  calgary_day date not null,
  created_at timestamptz not null default clock_timestamp(),
  seen_at timestamptz,
  unique (item_id, what)
);
alter table accounts.removals enable row level security;
create index removals_user on accounts.removals (user_id) where seen_at is null;

create function accounts.tell_removed(p_user uuid, p_what text, p_item uuid, p_excerpt text, p_reason text, p_note text) returns void
language plpgsql security definer set search_path to '' as $$
begin
  if p_user is null then return; end if;
  insert into accounts.removals (user_id, item_id, what, excerpt, reason, note, calgary_day)
  values (p_user, p_item, p_what, left(coalesce(p_excerpt, ''), 80), coalesce(p_reason, 'other'), p_note, common.calgary_day(now()))
  on conflict (item_id, what) do nothing;
end
$$;
revoke all on function accounts.tell_removed(uuid, text, uuid, text, text, text) from public;

-- The words go once read; unread notices after 90 days.
create function accounts.purge_removals() returns void
language sql security definer set search_path to '' as $$ delete from accounts.removals where created_at < now() - interval '90 days' $$;
revoke all on function accounts.purge_removals() from public;
select cron.schedule('accounts-purge-removals', '29 9 * * *', 'select accounts.purge_removals()');

-- What each module knows about a reported item: its words and the reason given most often.
create function talk.removal_info(p_kind text, p_item uuid, out excerpt text, out reason text)
language sql stable security definer set search_path to '' as $$
  select case p_kind when 'post' then (select p.body from talk.posts p where p.id = p_item) else (select c.body from talk.comments c where c.id = p_item) end,
         case p_kind when 'post' then (select mode() within group (order by r.reason) from talk.reports r where r.post_id = p_item)
                     else (select mode() within group (order by r.reason) from talk.comment_reports r where r.comment_id = p_item) end
$$;
revoke all on function talk.removal_info(text, uuid) from public;

create function social.removal_info(p_item uuid, out excerpt text, out reason text)
language sql stable security definer set search_path to '' as $$
  select (select g.body from social.guestbook g where g.id = p_item),
         (select mode() within group (order by r.reason) from social.guestbook_reports r where r.entry_id = p_item)
$$;
revoke all on function social.removal_info(uuid) from public;

create function market.removal_info(p_kind text, p_item uuid, out excerpt text, out reason text)
language sql stable security definer set search_path to '' as $$
  select case p_kind when 'listing' then (select l.title from market.listings l where l.id = p_item) else (select r.note from market.reviews r where r.id = p_item) end,
         case p_kind when 'listing' then (select mode() within group (order by r.reason) from market.reports r where r.listing_id = p_item)
                     else (select mode() within group (order by r.reason) from market.note_reports r where r.review_id = p_item) end
$$;
revoke all on function market.removal_info(text, uuid) from public;

drop function public.ops_moderate(text, uuid, text);
CREATE OR REPLACE FUNCTION public.ops_moderate(kind text, item_id uuid, action text, note text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  uid uuid := ops.require_operator();
  why text := nullif(btrim(coalesce(ops_moderate.note, '')), '');
  info record;
  who uuid;
begin
  if kind not in ('post', 'listing', 'comment', 'entry', 'note') or action not in ('restore', 'remove', 'remove_photos')
     or (action = 'remove_photos' and kind not in ('post', 'listing')) then
    raise exception 'unknown moderation action' using errcode = '22023';
  end if;
  if char_length(why) > 300 then raise exception 'the reason is at most 300 characters' using errcode = '22023'; end if;
  if action <> 'restore' then
    who := ops.author_of(kind, item_id);
    if kind in ('post', 'comment') then select * into info from talk.removal_info(kind, item_id);
    elsif kind = 'entry' then select * into info from social.removal_info(item_id);
    else select * into info from market.removal_info(kind, item_id); end if;
  end if;
  case kind
    when 'post' then if action = 'restore' then perform talk.restore_post(item_id);
                elsif action = 'remove_photos' then perform talk.remove_photos(item_id);
                else perform talk.remove_post(item_id); end if;
    when 'listing' then if action = 'restore' then perform market.restore_listing(item_id);
                   elsif action = 'remove_photos' then perform market.remove_photos(item_id);
                   else perform market.remove_listing(item_id); end if;
    when 'comment' then if action = 'restore' then perform talk.restore_comment(item_id); else perform talk.remove_comment(item_id); end if;
    when 'note' then if action = 'restore' then perform market.restore_note(item_id); else perform market.remove_note(item_id); end if;
    else if action = 'restore' then perform social.restore_entry(item_id); else perform social.remove_entry(item_id); end if;
  end case;
  if action <> 'restore' and who is distinct from talk.crier_id() then
    perform accounts.tell_removed(who, kind || case when action = 'remove_photos' then '_photos' else '' end, item_id, info.excerpt, info.reason, why);
  end if;
  perform ops.note(uid, kind || '.' || action, item_id::text, case when why is not null then jsonb_build_object('note', why) end);
  return public.ops_queue();
end
$function$;
revoke all on function public.ops_moderate(text, uuid, text, text) from public, anon;
grant execute on function public.ops_moderate(text, uuid, text, text) to authenticated;

CREATE OR REPLACE FUNCTION public.accounts_standing()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  uid uuid := auth.uid();
  b accounts.sanctions;
  n accounts.sanctions;
  r accounts.removals;
begin
  if uid is null then return jsonb_build_object('blocked', false, 'notice', null); end if;
  b := accounts.blocking(uid);
  select * into n from accounts.sanctions s
  where s.user_id = uid and s.seen_at is null and s.lifted_at is null
  order by s.created_at desc limit 1;
  select * into r from accounts.removals x where x.user_id = uid and x.seen_at is null order by x.created_at, x.id limit 1;
  return jsonb_build_object(
    'removed', case when r.id is null then null else jsonb_build_object(
      'id', r.id, 'what', r.what, 'excerpt', r.excerpt, 'reason', r.reason, 'note', r.note, 'day', r.calgary_day) end,
    'blocked', b.id is not null,
    'blocked_kind', b.kind,
    'until_day', b.until_day,
    'notice', case when n.id is null then null else jsonb_build_object(
      'id', n.id, 'kind', n.kind, 'reason', n.reason, 'until_day', n.until_day, 'day', n.calgary_day) end
  );
end
$function$;

CREATE OR REPLACE FUNCTION public.accounts_ack_notice(notice_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  uid uuid := auth.uid();
begin
  if uid is null then raise exception 'sign in first' using errcode = '42501'; end if;
  update accounts.sanctions set seen_at = coalesce(seen_at, now()) where id = notice_id and user_id = uid;
  update accounts.removals set seen_at = coalesce(seen_at, now()), excerpt = '', note = null where id = notice_id and user_id = uid;
  return public.accounts_standing();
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
    'posts', coalesce((select jsonb_agg(jsonb_build_object('day', p.calgary_day, 'category', p.category, 'body', p.body, 'removed', p.removed_at is not null, 'photos', photos.ids('post', p.id)) order by p.created_at)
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
    'removed_by_operator', coalesce((select jsonb_agg(jsonb_build_object('day', x.calgary_day, 'what', x.what, 'reason', x.reason, 'note', x.note) order by x.created_at)
                                     from accounts.removals x where x.user_id = uid), '[]'::jsonb),
    'reports_sent', coalesce((select jsonb_agg(jsonb_build_object('day', x.calgary_day, 'reason', x.reason, 'details', x.details) order by x.calgary_day)
                              from (select r.calgary_day, r.reason, r.details from talk.reports r where r.reporter_id = uid
                               union all select r.calgary_day, r.reason, r.details from talk.comment_reports r where r.reporter_id = uid
                               union all select r.calgary_day, r.reason, r.details from social.guestbook_reports r where r.reporter_id = uid
                               union all select r.calgary_day, r.reason, r.details from market.reports r where r.reporter_id = uid
                               union all select r.calgary_day, r.reason, r.details from market.note_reports r where r.reporter_id = uid) x), '[]'::jsonb),
    'email_settings', public.notify_prefs(),
    'sanctions', coalesce((select jsonb_agg(jsonb_build_object('day', s.calgary_day, 'kind', s.kind, 'reason', s.reason, 'until_day', s.until_day, 'lifted', s.lifted_at is not null))
                           from accounts.sanctions s where s.user_id = uid), '[]'::jsonb),
    'not_kept', 'Exact locations, home addresses, IP addresses (only a salted hash, deleted after 30 days), card details (Stripe holds them).'
  );
end
$function$;
