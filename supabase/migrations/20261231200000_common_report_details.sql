-- Modules: talk, social, market, accounts — reports can carry a short explanation (requirement v2.37 §12.1).
-- Every report function gets an optional `details`; the operator reads them in the queue, without the reporter.

create function common.report_details(p_text text) returns text
language plpgsql immutable set search_path to '' as $$
declare
  t text := nullif(btrim(coalesce(p_text, '')), '');
begin
  if char_length(t) > 300 then raise exception 'the explanation is too long' using errcode = '22023'; end if;
  return t;
end
$$;
revoke all on function common.report_details(text) from public;

alter table talk.reports add column details text check (char_length(details) between 1 and 300);
alter table talk.comment_reports add column details text check (char_length(details) between 1 and 300);
alter table social.guestbook_reports add column details text check (char_length(details) between 1 and 300);
alter table market.reports add column details text check (char_length(details) between 1 and 300);
alter table market.note_reports add column details text check (char_length(details) between 1 and 300);

drop function public.talk_report(uuid, text);
CREATE OR REPLACE FUNCTION public.talk_report(post_id uuid, reason text, details text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  more text := common.report_details(talk_report.details);
  uid uuid := auth.uid();
  lim record;
  today date := common.calgary_day(now());
  p talk.posts;
  qualified boolean;
begin
  if uid is null then
    raise exception 'sign in first' using errcode = '42501';
  end if;
  select * into lim from talk.limits();
  select * into p from talk.posts where id = post_id;
  if not found or not talk.visible(p, uid) then
    raise exception 'post not found' using errcode = 'P0002';
  end if;
  if p.author_id = uid then
    raise exception 'you cannot report your own post' using errcode = '22023';
  end if;
  if reason not in ('spam', 'personal_info', 'hate', 'graphic', 'other') then
    raise exception 'unknown report reason' using errcode = '22023';
  end if;
  -- Once per version: an edited post can be reported again.
  if exists (select 1 from talk.reports r where r.post_id = p.id and r.reporter_id = uid and (p.edited_at is null or r.created_at > p.edited_at)) then
    return jsonb_build_object('reported', true);
  end if;
  if (select count(*) from talk.reports r where r.reporter_id = uid and r.calgary_day = today) >= lim.reports_per_day then
    raise exception 'that is enough reports for today' using errcode = '54000';
  end if;
  qualified := accounts.is_verified(uid)
    or (talk.is_established(uid) and accounts.created_at_of(uid) <= now() - interval '7 days');
  insert into talk.reports (post_id, reporter_id, reason, qualified, calgary_day, body_seen, details)
  values (p.id, uid, reason, qualified, today, p.body, more)
  on conflict on constraint reports_pkey do update
    set reason = excluded.reason, qualified = excluded.qualified, calgary_day = excluded.calgary_day,
        body_seen = excluded.body_seen, details = excluded.details, created_at = clock_timestamp();
  if p.hidden_at is null
     and (select count(*) from talk.reports r where r.post_id = p.id and r.qualified) >= lim.hide_reports then
    update talk.posts set hidden_at = now() where id = p.id;
  end if;
  -- Urgent about the photos: one report hides them (not the text) until the operator has looked, once.
  if reason in ('graphic', 'personal_info') and (accounts.blocking(uid)).id is null then
    update talk.posts q set photos_hidden_at = now()
     where q.id = p.id and q.photos_hidden_at is null and q.photos_checked_at is null
       and jsonb_array_length(photos.ids('post', q.id)) > 0;
  end if;
  return jsonb_build_object('reported', true);
end
$function$;
revoke all on function public.talk_report(uuid, text, text) from public, anon;
grant execute on function public.talk_report(uuid, text, text) to authenticated;

drop function public.talk_report_comment(uuid, text);
CREATE OR REPLACE FUNCTION public.talk_report_comment(comment_id uuid, reason text, details text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  more text := common.report_details(talk_report_comment.details);
  uid uuid := auth.uid();
  c talk.comments;
  today date := common.calgary_day(now());
  lim record;
begin
  if uid is null then raise exception 'sign in first' using errcode = '42501'; end if;
  if reason is null or reason not in ('spam', 'personal_info', 'hate', 'other') then
    raise exception 'unknown reason' using errcode = '22023';
  end if;
  select * into lim from talk.limits();
  select * into c from talk.comments x where x.id = talk_report_comment.comment_id;
  if not found or c.removed_at is not null then raise exception 'comment not found' using errcode = 'P0002'; end if;
  if c.author_id = uid then raise exception 'you cannot report your own comment' using errcode = '22023'; end if;
  if (select count(*) from talk.reports r where r.reporter_id = uid and r.calgary_day = today)
     + (select count(*) from talk.comment_reports r where r.reporter_id = uid and r.calgary_day = today) >= lim.reports_per_day then
    raise exception 'that is enough reports for today' using errcode = '54000';
  end if;
  insert into talk.comment_reports (comment_id, reporter_id, reason, qualified, calgary_day, details)
  values (c.id, uid, talk_report_comment.reason, talk.qualified_reporter(uid), today, more)
  on conflict do nothing;
  if (select count(*) from talk.comment_reports r where r.comment_id = c.id and r.qualified) >= lim.hide_reports then
    update talk.comments set hidden_at = now(), removed_at = now() where id = c.id and removed_at is null;
  end if;
  return jsonb_build_object('reported', true);
end
$function$;
revoke all on function public.talk_report_comment(uuid, text, text) from public, anon;
grant execute on function public.talk_report_comment(uuid, text, text) to authenticated;

drop function public.social_report_entry(uuid, text);
CREATE OR REPLACE FUNCTION public.social_report_entry(entry_id uuid, reason text, details text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  more text := common.report_details(social_report_entry.details);
  uid uuid := auth.uid();
  g social.guestbook;
  today date := common.calgary_day(now());
begin
  if uid is null then raise exception 'sign in first' using errcode = '42501'; end if;
  if reason is null or reason not in ('spam', 'personal_info', 'hate', 'other') then
    raise exception 'unknown reason' using errcode = '22023';
  end if;
  select * into g from social.guestbook x where x.id = social_report_entry.entry_id;
  if not found or g.removed_at is not null then raise exception 'entry not found' using errcode = 'P0002'; end if;
  if g.author_id = uid then raise exception 'you cannot report your own entry' using errcode = '22023'; end if;
  if (select count(*) from social.guestbook_reports r where r.reporter_id = uid and r.calgary_day = today) >= 20 then
    raise exception 'that is enough reports for today' using errcode = '54000';
  end if;
  insert into social.guestbook_reports (entry_id, reporter_id, reason, qualified, calgary_day, details)
  values (g.id, uid, social_report_entry.reason, talk.qualified_reporter(uid), today, more)
  on conflict do nothing;
  if (select count(*) from social.guestbook_reports r where r.entry_id = g.id and r.qualified) >= 3 then
    update social.guestbook set hidden_at = now(), removed_at = now() where id = g.id and removed_at is null;
  end if;
  return jsonb_build_object('reported', true);
end
$function$;
revoke all on function public.social_report_entry(uuid, text, text) from public, anon;
grant execute on function public.social_report_entry(uuid, text, text) to authenticated;

drop function public.market_report(uuid, text);
CREATE OR REPLACE FUNCTION public.market_report(listing_id uuid, reason text, details text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  more text := common.report_details(market_report.details);
  uid uuid := talk.require_writer();
  l market.listings;
  why text := btrim(coalesce(reason, ''));
begin
  select * into l from market.listings q where q.id = market_report.listing_id;
  if not found or not market.visible(l, uid) then raise exception 'listing not found' using errcode = 'P0002'; end if;
  if l.seller_id = uid then raise exception 'this is your own listing' using errcode = '22023'; end if;
  if char_length(why) not between 1 and 200 then raise exception 'say why in 1 to 200 characters' using errcode = '22023'; end if;
  insert into market.reports (listing_id, reporter_id, reason, qualified, calgary_day, details)
  values (l.id, uid, why, talk.is_established(uid), common.calgary_day(now()), more)
  on conflict do nothing;
  if l.hidden_at is null
     and (select count(*) from market.reports r where r.listing_id = l.id and r.qualified) >= (select hide_reports from market.rules()) then
    update market.listings set hidden_at = now() where id = l.id;
  end if;
  return jsonb_build_object('reported', true);
end
$function$;
revoke all on function public.market_report(uuid, text, text) from public, anon;
grant execute on function public.market_report(uuid, text, text) to authenticated;

drop function public.market_report_note(uuid, text);
CREATE OR REPLACE FUNCTION public.market_report_note(note_id uuid, reason text, details text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  more text := common.report_details(market_report_note.details);
  uid uuid := auth.uid();
  r market.reviews;
  today date := common.calgary_day(now());
begin
  if uid is null then raise exception 'sign in first' using errcode = '42501'; end if;
  if reason is null or reason not in ('spam', 'personal_info', 'hate', 'other') then
    raise exception 'unknown reason' using errcode = '22023';
  end if;
  select * into r from market.reviews x where x.id = note_id;
  if not found or not market.note_shown(r) then raise exception 'note not found' using errcode = 'P0002'; end if;
  if r.author_id = uid then raise exception 'you cannot report your own note' using errcode = '22023'; end if;
  if (select count(*) from market.note_reports x where x.reporter_id = uid and x.calgary_day = today) >= 20 then
    raise exception 'that is enough reports for today' using errcode = '54000';
  end if;
  insert into market.note_reports (review_id, reporter_id, reason, qualified, calgary_day, details)
  values (r.id, uid, market_report_note.reason, talk.qualified_reporter(uid), today, more)
  on conflict do nothing;
  if (select count(*) from market.note_reports x where x.review_id = r.id and x.qualified) >= 3 then
    update market.reviews set note_hidden_at = now() where id = r.id and note_hidden_at is null;
  end if;
  return jsonb_build_object('reported', true);
end
$function$;
revoke all on function public.market_report_note(uuid, text, text) from public, anon;
grant execute on function public.market_report_note(uuid, text, text) to authenticated;

CREATE OR REPLACE FUNCTION talk.moderation_queue()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce(jsonb_agg(q order by ((q ->> 'hidden')::boolean or (q ->> 'photos_hidden')::boolean) desc, (q ->> 'reports')::int desc, q ->> 'day' desc), '[]'::jsonb)
  from (
    select jsonb_build_object(
      'kind', 'post',
      'id', p.id,
      'body', p.body,
      'author_name', accounts.display_name_of(p.author_id),
      'author_key', common.public_key(p.author_id),
      'community_name', communities.name_of(p.community_code),
      'day', p.calgary_day,
      'hidden', p.hidden_at is not null,
      'photos', photos.ids('post', p.id),
      'photos_hidden', p.photos_hidden_at is not null,
      'reports', (select count(*) from talk.reports r where r.post_id = p.id and r.qualified),
      -- Only when the text was changed since: what the reporters saw.
      'reported_text', (select r.body_seen from talk.reports r where r.post_id = p.id and r.body_seen <> p.body order by r.created_at desc limit 1),
      'details', (select coalesce(jsonb_agg(jsonb_build_object('reason', d.reason, 'text', d.details) order by d.calgary_day desc, d.details), '[]'::jsonb) from talk.reports d where d.post_id = p.id and d.details is not null),
      'reasons', (select coalesce(jsonb_agg(distinct r.reason), '[]'::jsonb) from talk.reports r where r.post_id = p.id)
    ) as q
    from talk.posts p
    where p.removed_at is null
      and (p.hidden_at is not null or p.photos_hidden_at is not null or exists (select 1 from talk.reports r where r.post_id = p.id and r.qualified))
    limit 200
  ) x
$function$;

CREATE OR REPLACE FUNCTION talk.comment_queue()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce(jsonb_agg(q order by (q ->> 'hidden')::boolean desc, (q ->> 'reports')::int desc), '[]'::jsonb)
  from (
    select jsonb_build_object(
      'kind', 'comment', 'id', c.id, 'body', c.body,
      'author_name', accounts.display_name_of(c.author_id), 'author_key', common.public_key(c.author_id),
      'community_name', communities.name_of(accounts.community_of(c.author_id)), 'day', c.calgary_day,
      'hidden', c.hidden_at is not null,
      'reports', (select count(*) from talk.comment_reports r where r.comment_id = c.id and r.qualified),
      'details', (select coalesce(jsonb_agg(jsonb_build_object('reason', d.reason, 'text', d.details) order by d.calgary_day desc, d.details), '[]'::jsonb) from talk.comment_reports d where d.comment_id = c.id and d.details is not null),
      'reasons', (select coalesce(jsonb_agg(distinct r.reason), '[]'::jsonb) from talk.comment_reports r where r.comment_id = c.id)
    ) as q
    from talk.comments c
    where c.hidden_at is not null
       or (c.removed_at is null and exists (select 1 from talk.comment_reports r where r.comment_id = c.id and r.qualified))
    limit 200
  ) x
$function$;

CREATE OR REPLACE FUNCTION social.entry_queue()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce(jsonb_agg(q order by (q ->> 'hidden')::boolean desc, (q ->> 'reports')::int desc), '[]'::jsonb)
  from (
    select jsonb_build_object(
      'kind', 'entry', 'id', g.id, 'body', g.body,
      'author_name', accounts.display_name_of(g.author_id), 'author_key', common.public_key(g.author_id),
      'community_name', communities.name_of(accounts.community_of(g.author_id)), 'day', g.calgary_day,
      'hidden', g.hidden_at is not null,
      'reports', (select count(*) from social.guestbook_reports r where r.entry_id = g.id and r.qualified),
      'details', (select coalesce(jsonb_agg(jsonb_build_object('reason', d.reason, 'text', d.details) order by d.calgary_day desc, d.details), '[]'::jsonb) from social.guestbook_reports d where d.entry_id = g.id and d.details is not null),
      'reasons', (select coalesce(jsonb_agg(distinct r.reason), '[]'::jsonb) from social.guestbook_reports r where r.entry_id = g.id)
    ) as q
    from social.guestbook g
    where g.hidden_at is not null
       or (g.removed_at is null and exists (select 1 from social.guestbook_reports r where r.entry_id = g.id and r.qualified))
    limit 200
  ) x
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
      'details', (select coalesce(jsonb_agg(jsonb_build_object('reason', d.reason, 'text', d.details) order by d.calgary_day desc, d.details), '[]'::jsonb) from market.reports d where d.listing_id = l.id and d.details is not null),
      'reasons', (select coalesce(jsonb_agg(distinct r.reason), '[]'::jsonb) from market.reports r where r.listing_id = l.id)
    ) as q
    from market.listings l
    where l.removed_at is null
      and (l.hidden_at is not null or exists (select 1 from market.reports r where r.listing_id = l.id and r.qualified))
    limit 200
  ) x
$function$;

CREATE OR REPLACE FUNCTION market.note_queue()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce(jsonb_agg(q order by (q ->> 'hidden')::boolean desc, (q ->> 'reports')::int desc), '[]'::jsonb)
  from (
    select jsonb_build_object(
      'kind', 'note',
      'id', r.id,
      'body', r.note,
      'author_name', accounts.display_name_of(r.author_id),
      'author_key', common.public_key(r.author_id),
      'community_name', communities.name_of(accounts.community_of(r.author_id)),
      'day', r.calgary_day,
      'hidden', r.note_hidden_at is not null,
      'reports', (select count(*) from market.note_reports x where x.review_id = r.id and x.qualified),
      'details', (select coalesce(jsonb_agg(jsonb_build_object('reason', d.reason, 'text', d.details) order by d.calgary_day desc, d.details), '[]'::jsonb) from market.note_reports d where d.review_id = r.id and d.details is not null),
      'reasons', (select coalesce(jsonb_agg(distinct x.reason), '[]'::jsonb) from market.note_reports x where x.review_id = r.id)
    ) as q
    from market.reviews r
    where r.note_public
      and (r.note_hidden_at is not null or exists (select 1 from market.note_reports x where x.review_id = r.id and x.qualified))
    limit 200
  ) x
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
