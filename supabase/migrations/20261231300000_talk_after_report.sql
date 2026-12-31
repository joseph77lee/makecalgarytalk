-- Modules: talk, social, market, ops — what happens after a report (requirement v2.38 §12.1, §13.3).
--  * Urgent reasons (personal information, nudity or violence, hate) always reach the operator, whoever sends them.
--  * Everything one can report says whether the viewer has reported it.
--  * Listings: one urgent report by a qualified resident hides the photos; the same reporter rules as Talk.

alter table talk.reports add column listed boolean not null default false;
alter table talk.comment_reports add column listed boolean not null default false;
alter table social.guestbook_reports add column listed boolean not null default false;
alter table market.reports add column listed boolean not null default false;
alter table market.note_reports add column listed boolean not null default false;
comment on column talk.reports.listed is 'Urgent and not yet settled: in the operator queue even when the reporter is not qualified (same on the other report tables).';
alter table market.listings add column photos_hidden_at timestamptz, add column photos_checked_at timestamptz;

-- Listing reasons become codes, as everywhere else.
update market.reports set reason = case reason when 'Scam or spam' then 'spam' when 'Item not allowed' then 'not_allowed' when 'Nudity or violence' then 'graphic'
  when 'Personal information' then 'personal_info' when 'spam' then 'spam' else 'other' end;

create function talk.urgent_report(p_reason text, p_reporter uuid) returns boolean
language sql stable security definer set search_path to '' as $$
  select p_reason in ('personal_info', 'graphic', 'hate') and (accounts.blocking(p_reporter)).id is null
$$;
revoke all on function talk.urgent_report(text, uuid) from public;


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
  insert into talk.reports (post_id, reporter_id, reason, qualified, calgary_day, body_seen, details, listed)
  values (p.id, uid, reason, qualified, today, p.body, more, talk.urgent_report(talk_report.reason, uid))
  on conflict on constraint reports_pkey do update
    set reason = excluded.reason, qualified = excluded.qualified, calgary_day = excluded.calgary_day,
        body_seen = excluded.body_seen, details = excluded.details, listed = excluded.listed, created_at = clock_timestamp();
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
  insert into talk.comment_reports (comment_id, reporter_id, reason, qualified, calgary_day, details, listed)
  values (c.id, uid, talk_report_comment.reason, talk.qualified_reporter(uid), today, more, talk.urgent_report(talk_report_comment.reason, uid))
  on conflict do nothing;
  if (select count(*) from talk.comment_reports r where r.comment_id = c.id and r.qualified) >= lim.hide_reports then
    update talk.comments set hidden_at = now(), removed_at = now() where id = c.id and removed_at is null;
  end if;
  return jsonb_build_object('reported', true);
end
$function$;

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
  insert into social.guestbook_reports (entry_id, reporter_id, reason, qualified, calgary_day, details, listed)
  values (g.id, uid, social_report_entry.reason, talk.qualified_reporter(uid), today, more, talk.urgent_report(social_report_entry.reason, uid))
  on conflict do nothing;
  if (select count(*) from social.guestbook_reports r where r.entry_id = g.id and r.qualified) >= 3 then
    update social.guestbook set hidden_at = now(), removed_at = now() where id = g.id and removed_at is null;
  end if;
  return jsonb_build_object('reported', true);
end
$function$;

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
  insert into market.note_reports (review_id, reporter_id, reason, qualified, calgary_day, details, listed)
  values (r.id, uid, market_report_note.reason, talk.qualified_reporter(uid), today, more, talk.urgent_report(market_report_note.reason, uid))
  on conflict do nothing;
  if (select count(*) from market.note_reports x where x.review_id = r.id and x.qualified) >= 3 then
    update market.reviews set note_hidden_at = now() where id = r.id and note_hidden_at is null;
  end if;
  return jsonb_build_object('reported', true);
end
$function$;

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
  today date := common.calgary_day(now());
  ok boolean := talk.qualified_reporter(uid);
begin
  select * into l from market.listings q where q.id = market_report.listing_id;
  if not found or not market.visible(l, uid) then raise exception 'listing not found' using errcode = 'P0002'; end if;
  if l.seller_id = uid then raise exception 'this is your own listing' using errcode = '22023'; end if;
  if market_report.reason is null or market_report.reason not in ('spam', 'not_allowed', 'graphic', 'personal_info', 'other') then
    raise exception 'unknown reason' using errcode = '22023';
  end if;
  if exists (select 1 from market.reports r where r.listing_id = l.id and r.reporter_id = uid) then
    return jsonb_build_object('reported', true);
  end if;
  if (select count(*) from market.reports r where r.reporter_id = uid and r.calgary_day = today) >= 20 then
    raise exception 'that is enough reports for today' using errcode = '54000';
  end if;
  insert into market.reports (listing_id, reporter_id, reason, qualified, calgary_day, details, listed)
  values (l.id, uid, market_report.reason, ok, today, more, talk.urgent_report(market_report.reason, uid))
  on conflict do nothing;
  if l.hidden_at is null
     and (select count(*) from market.reports r where r.listing_id = l.id and r.qualified) >= (select hide_reports from market.rules()) then
    update market.listings set hidden_at = now() where id = l.id;
  end if;
  -- Photos sell a listing, so only a qualified resident can take them away with one report (Talk: anyone).
  if ok and market_report.reason in ('graphic', 'personal_info') then
    update market.listings q set photos_hidden_at = now()
     where q.id = l.id and q.photos_hidden_at is null and q.photos_checked_at is null and jsonb_array_length(market.photo_ids(q.id)) > 0;
  end if;
  return jsonb_build_object('reported', true);
end
$function$;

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
      'other_reports', (select count(*) from talk.reports r where r.post_id = p.id and r.listed and not r.qualified),
      -- Only when the text was changed since: what the reporters saw.
      'reported_text', (select r.body_seen from talk.reports r where r.post_id = p.id and r.body_seen <> p.body order by r.created_at desc limit 1),
      'details', (select coalesce(jsonb_agg(jsonb_build_object('reason', d.reason, 'text', d.details) order by d.calgary_day desc, d.details), '[]'::jsonb) from talk.reports d where d.post_id = p.id and d.details is not null),
      'reasons', (select coalesce(jsonb_agg(distinct r.reason), '[]'::jsonb) from talk.reports r where r.post_id = p.id)
    ) as q
    from talk.posts p
    where p.removed_at is null
      and (p.hidden_at is not null or p.photos_hidden_at is not null or exists (select 1 from talk.reports r where r.post_id = p.id and (r.qualified or r.listed)))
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
      'other_reports', (select count(*) from talk.comment_reports r where r.comment_id = c.id and r.listed and not r.qualified),
      'details', (select coalesce(jsonb_agg(jsonb_build_object('reason', d.reason, 'text', d.details) order by d.calgary_day desc, d.details), '[]'::jsonb) from talk.comment_reports d where d.comment_id = c.id and d.details is not null),
      'reasons', (select coalesce(jsonb_agg(distinct r.reason), '[]'::jsonb) from talk.comment_reports r where r.comment_id = c.id)
    ) as q
    from talk.comments c
    where c.hidden_at is not null
       or (c.removed_at is null and exists (select 1 from talk.comment_reports r where r.comment_id = c.id and (r.qualified or r.listed)))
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
      'other_reports', (select count(*) from social.guestbook_reports r where r.entry_id = g.id and r.listed and not r.qualified),
      'details', (select coalesce(jsonb_agg(jsonb_build_object('reason', d.reason, 'text', d.details) order by d.calgary_day desc, d.details), '[]'::jsonb) from social.guestbook_reports d where d.entry_id = g.id and d.details is not null),
      'reasons', (select coalesce(jsonb_agg(distinct r.reason), '[]'::jsonb) from social.guestbook_reports r where r.entry_id = g.id)
    ) as q
    from social.guestbook g
    where g.hidden_at is not null
       or (g.removed_at is null and exists (select 1 from social.guestbook_reports r where r.entry_id = g.id and (r.qualified or r.listed)))
    limit 200
  ) x
$function$;

CREATE OR REPLACE FUNCTION market.moderation_queue()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce(jsonb_agg(q order by ((q ->> 'hidden')::boolean or (q ->> 'photos_hidden')::boolean) desc, (q ->> 'reports')::int desc), '[]'::jsonb)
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
      'photos_hidden', l.photos_hidden_at is not null,
      'reports', (select count(*) from market.reports r where r.listing_id = l.id and r.qualified),
      'other_reports', (select count(*) from market.reports r where r.listing_id = l.id and r.listed and not r.qualified),
      'details', (select coalesce(jsonb_agg(jsonb_build_object('reason', d.reason, 'text', d.details) order by d.calgary_day desc, d.details), '[]'::jsonb) from market.reports d where d.listing_id = l.id and d.details is not null),
      'reasons', (select coalesce(jsonb_agg(distinct r.reason), '[]'::jsonb) from market.reports r where r.listing_id = l.id)
    ) as q
    from market.listings l
    where l.removed_at is null
      and (l.hidden_at is not null or l.photos_hidden_at is not null or exists (select 1 from market.reports r where r.listing_id = l.id and (r.qualified or r.listed)))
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
      'other_reports', (select count(*) from market.note_reports x where x.review_id = r.id and x.listed and not x.qualified),
      'details', (select coalesce(jsonb_agg(jsonb_build_object('reason', d.reason, 'text', d.details) order by d.calgary_day desc, d.details), '[]'::jsonb) from market.note_reports d where d.review_id = r.id and d.details is not null),
      'reasons', (select coalesce(jsonb_agg(distinct x.reason), '[]'::jsonb) from market.note_reports x where x.review_id = r.id)
    ) as q
    from market.reviews r
    where r.note_public
      and (r.note_hidden_at is not null or exists (select 1 from market.note_reports x where x.review_id = r.id and (x.qualified or x.listed)))
    limit 200
  ) x
$function$;

CREATE OR REPLACE FUNCTION talk.restore_post(p_post uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  update talk.posts set hidden_at = null, photos_hidden_at = null, photos_checked_at = now() where id = p_post and removed_at is null;
  if not found then raise exception 'post not found' using errcode = 'P0002'; end if;
  -- Restored: earlier reports no longer count toward hiding it again.
  update talk.reports set qualified = false, listed = false where post_id = p_post;
end
$function$;

CREATE OR REPLACE FUNCTION talk.restore_comment(p_comment uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  update talk.comments set hidden_at = null, removed_at = null where id = p_comment and (hidden_at is not null or removed_at is null);
  if not found then raise exception 'comment not found' using errcode = 'P0002'; end if;
  update talk.comment_reports set qualified = false, listed = false where comment_id = p_comment;
end
$function$;

CREATE OR REPLACE FUNCTION talk.remove_photos(p_post uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  update talk.posts set photos_hidden_at = null, photos_checked_at = now() where id = p_post and removed_at is null;
  if not found then raise exception 'post not found' using errcode = 'P0002'; end if;
  perform photos.drop_item('post', p_post);
  update talk.reports set qualified = false, listed = false where post_id = p_post and reason in ('graphic', 'personal_info');
end
$function$;

CREATE OR REPLACE FUNCTION social.restore_entry(p_entry uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  update social.guestbook set hidden_at = null, removed_at = null where id = p_entry and (hidden_at is not null or removed_at is null);
  if not found then raise exception 'entry not found' using errcode = 'P0002'; end if;
  update social.guestbook_reports set qualified = false, listed = false where entry_id = p_entry;
end
$function$;

CREATE OR REPLACE FUNCTION market.restore_note(p_note uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  update market.reviews set note_hidden_at = null where id = p_note and note_public;
  if not found then raise exception 'note not found' using errcode = 'P0002'; end if;
  update market.note_reports set qualified = false, listed = false where review_id = p_note;
end
$function$;

CREATE OR REPLACE FUNCTION market.restore_listing(p_listing uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  update market.listings set hidden_at = null, photos_hidden_at = null, photos_checked_at = now() where id = p_listing and removed_at is null;
  if not found then raise exception 'listing not found' using errcode = 'P0002'; end if;
  update market.reports set qualified = false, listed = false where listing_id = p_listing;
end
$function$;

create function market.remove_photos(p_listing uuid) returns void
language plpgsql security definer set search_path to '' as $$
begin
  update market.listings set photos_hidden_at = null, photos_checked_at = now() where id = p_listing and removed_at is null;
  if not found then raise exception 'listing not found' using errcode = 'P0002'; end if;
  perform photos.drop_item('listing', p_listing);
  update market.reports set qualified = false, listed = false where listing_id = p_listing and reason in ('graphic', 'personal_info');
end
$$;
revoke all on function market.remove_photos(uuid) from public;

CREATE OR REPLACE FUNCTION public.ops_moderate(kind text, item_id uuid, action text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  uid uuid := ops.require_operator();
begin
  if kind not in ('post', 'listing', 'comment', 'entry', 'note') or action not in ('restore', 'remove', 'remove_photos')
     or (action = 'remove_photos' and kind not in ('post', 'listing')) then
    raise exception 'unknown moderation action' using errcode = '22023';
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
  perform ops.note(uid, kind || '.' || action, item_id::text, null);
  return public.ops_queue();
end
$function$;

CREATE OR REPLACE FUNCTION market.purge_photos()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  n integer;
begin
  delete from photos.files p
   where p.item_kind = 'listing' and exists (
        select 1 from market.listings l
        where l.id = p.item_id and l.status = 'closed' and l.closed_at < now() - interval '30 days'
          and l.hidden_at is null and l.photos_hidden_at is null
          and not exists (select 1 from market.reports r where r.listing_id = l.id and (r.qualified or r.listed))
          and not exists (select 1 from market.no_shows s join market.trades t on t.id = s.trade_id where t.listing_id = l.id));
  get diagnostics n = row_count;
  return n;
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
    -- Hidden photos: only their owner still gets them.
    'photos', case when l.photos_hidden_at is null or coalesce(l.seller_id = p_viewer, false) then market.photo_ids(l.id) else '[]'::jsonb end,
    'photos_hidden', l.photos_hidden_at is not null,
    'i_reported', exists (select 1 from market.reports r where r.listing_id = l.id and r.reporter_id = p_viewer)
  )
$function$;

CREATE OR REPLACE FUNCTION talk.post_json(p talk.posts, p_viewer uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select jsonb_build_object(
    'id', p.id,
    'category', p.category,
    'body', p.body,
    'author_name', accounts.display_name_of(p.author_id),
    'author_key', common.public_key(p.author_id),
    'mine', coalesce(p.author_id = p_viewer, false),
    'community_code', p.community_code,
    'community_name', communities.name_of(p.community_code),
    'day', p.calgary_day,
    'days_ago', common.calgary_day(now()) - p.calgary_day,
    'helpful_count', (select count(*) from talk.reactions r where r.post_id = p.id),
    'comment_count', (select count(*) from talk.comments c where c.post_id = p.id and c.removed_at is null),
    'i_helpful', exists (select 1 from talk.reactions r where r.post_id = p.id and r.user_id = p_viewer),
    'popular', p.popular_at is not null,
    'hidden', p.hidden_at is not null,
    'question', p.prompt,
    'place_name', p.place_name,
    'crier', p.author_id = talk.crier_id(),
    'source_url', p.source_url,
    -- Hidden photos: only their author still gets them.
    'photos', case when p.photos_hidden_at is null or coalesce(p.author_id = p_viewer, false) then photos.ids('post', p.id) else '[]'::jsonb end,
    'photos_hidden', p.photos_hidden_at is not null,
    'edited', p.edited_at is not null,
    -- An edited post can be reported again.
    'i_reported', exists (select 1 from talk.reports r where r.post_id = p.id and r.reporter_id = p_viewer and (p.edited_at is null or r.created_at > p.edited_at))
  )
$function$;

CREATE OR REPLACE FUNCTION public.talk_post(post_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  uid uuid := auth.uid();
  p talk.posts;
begin
  select * into p from talk.posts where id = post_id;
  if not found or not talk.visible(p, uid) then
    raise exception 'post not found' using errcode = 'P0002';
  end if;
  return jsonb_build_object(
    'post', talk.post_json(p, uid),
    'comments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', c.id,
        'body', c.body,
        'author_name', accounts.display_name_of(c.author_id),
        'mine', coalesce(c.author_id = uid, false),
        'i_reported', exists (select 1 from talk.comment_reports r where r.comment_id = c.id and r.reporter_id = uid),
        'day', c.calgary_day,
        'days_ago', common.calgary_day(now()) - c.calgary_day
      ) order by c.created_at, c.id)
      from talk.comments c
      where c.post_id = p.id and c.removed_at is null
    ), '[]'::jsonb)
  );
end
$function$;

CREATE OR REPLACE FUNCTION social.entry_json(g social.guestbook, p_viewer uuid, p_owner uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select jsonb_build_object(
    'id', g.id,
    'body', g.body,
    'author_name', accounts.display_name_of(g.author_id),
    'author_key', common.public_key(g.author_id),
    'mine', coalesce(g.author_id = p_viewer, false),
    'i_reported', exists (select 1 from social.guestbook_reports r where r.entry_id = g.id and r.reporter_id = p_viewer),
    'can_delete', coalesce(g.author_id = p_viewer or p_owner = p_viewer, false),
    'day', g.calgary_day,
    'days_ago', common.calgary_day(now()) - g.calgary_day
  )
$function$;

CREATE OR REPLACE FUNCTION market.note_json(r market.reviews, p_viewer uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select jsonb_build_object(
    'id', r.id,
    'note', r.note,
    'community_name', communities.name_of(accounts.community_of(r.author_id)),
    'month', to_char(r.calgary_day, 'Mon YYYY'),
    'can_report', p_viewer is not null and p_viewer <> r.author_id,
    'i_reported', exists (select 1 from market.note_reports x where x.review_id = r.id and x.reporter_id = p_viewer))
$function$;
