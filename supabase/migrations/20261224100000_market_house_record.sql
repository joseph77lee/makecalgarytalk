-- Module: market — requirement v2.28 (M14E): the house market record and Chats.
--  * market_my_record(): my own record for Home → Market (my listings, other trades, 👍 notes, trust).
--  * market_house_record(house_id): another resident's house: open listings (Browse visibility), trust summary,
--    and — for signed-in residents the owner has not blocked — listings completed in the last 90 days
--    (title + month) and public 👍 notes signed "A neighbour in <community> · <month>". No prices, partners,
--    times, places, 😕 reviews or no-show reports.
--  * 👍 notes that look like an address, phone number, email or postal code stay private; public notes can be
--    reported (3 qualified reports hide one) and reach the operator queue (kind 'note').
--  * trade_json gains recent_done (Chats keeps a done trade for 7 days until it is reviewed).

alter table market.reviews add column if not exists id uuid not null default gen_random_uuid();
alter table market.reviews add constraint reviews_id_key unique (id);
alter table market.reviews add column if not exists note_hidden_at timestamptz;

create table market.note_reports (
  review_id uuid not null references market.reviews (id) on delete cascade,
  reporter_id uuid not null references auth.users (id) on delete cascade,
  reason text not null check (reason in ('spam', 'personal_info', 'hate', 'other')),
  qualified boolean not null,
  calgary_day date not null,
  primary key (review_id, reporter_id)
);
alter table market.note_reports enable row level security;

-- Text that looks like contact details or a home address (checked on the server; the review box warns too).
create or replace function market.looks_private(p text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(p, '') ~* '[^@[:space:]]+@[^@[:space:]]+\.[a-z]{2,}'                       -- email
      or coalesce(p, '') ~ '([0-9][ ().-]*){7,}'                                            -- phone (7+ digits)
      or coalesce(p, '') ~* '\m[a-z][0-9][a-z] ?[0-9][a-z][0-9]\M'                          -- postal code
      or coalesce(p, '') ~* '\m[0-9]{1,5}( +[a-z]+){1,3} +(st|street|ave|avenue|rd|road|dr|drive|blvd|boulevard|way|cres|crescent|close|cl|court|ct|pl|place|lane|ln|trail|tr|gate|heights|hts|park|pk|grove|mews|link|green|view|terrace|ter|square|sq|circle|cir|bay|common|commons|landing|manor|point|rise|row|hill|hills)\M'
$$;

-- A 👍 note shown on the subject's house: a revealed review of a done trade, written public and not hidden.
create or replace function market.note_shown(r market.reviews)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select r.good and r.note_public and r.note_hidden_at is null and r.note <> ''
     and exists (select 1 from market.listings l where l.done_trade_id = r.trade_id)
     and market.revealed(r.trade_id)
$$;

create or replace function market.note_json(r market.reviews, p_viewer uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', r.id,
    'note', r.note,
    'community_name', communities.name_of(accounts.community_of(r.author_id)),
    'month', to_char(r.calgary_day, 'Mon YYYY'),
    'can_report', p_viewer is not null and p_viewer <> r.author_id)
$$;

create or replace function market.notes_about(p_user uuid, p_viewer uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(market.note_json(r, p_viewer) order by r.calgary_day desc), '[]'::jsonb)
  from (select * from market.reviews x where x.subject_id = p_user and market.note_shown(x)
        order by x.calgary_day desc limit 20) r
$$;

create or replace function public.market_my_record()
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
    'trust', market.trust_json(uid),
    -- Everything I posted, any kind, with where it stands; a done one names who it went to.
    'listings', coalesce((
      select jsonb_agg(market.listing_json(l, uid) || jsonb_build_object(
               'live_chats', (select count(*) from market.trades x where x.listing_id = l.id and x.status = 'proposed'),
               'reserved_with', (select accounts.display_name_of(market.receiver(x)) from market.trades x where x.id = l.reserved_trade_id),
               'done_with', (select accounts.display_name_of(case when l.kind = 'looking' then market.giver(x) else market.receiver(x) end)
                             from market.trades x where x.id = l.done_trade_id),
               'done_month', to_char(l.done_day, 'Mon YYYY'),
               'needs_me', false)
             order by (l.status = 'open') desc, coalesce(l.done_at, l.created_at) desc)
      from market.listings l
      where l.seller_id = uid and l.removed_at is null), '[]'::jsonb),
    -- Done trades on other residents' listings (bought, got for free, or given to their "looking for").
    'other_trades', coalesce((
      select jsonb_agg(jsonb_build_object('trade', market.trade_json(t, uid), 'month', to_char(l.done_day, 'Mon YYYY'))
             order by l.done_at desc)
      from market.listings l join market.trades t on t.id = l.done_trade_id
      where l.seller_id <> uid and uid in (t.owner_id, t.other_id)), '[]'::jsonb),
    'notes', market.notes_about(uid, uid)
  );
end
$$;

create or replace function public.market_house_record(house_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  owner uuid := houses.owner_of(house_id);
  hidden boolean;
begin
  if owner is null then raise exception 'house not found' using errcode = 'P0002'; end if;
  if not eras.market_open() then return jsonb_build_object('open', false); end if;
  hidden := market.blocked(uid, owner);
  return jsonb_build_object(
    'open', true,
    'mine', uid is not distinct from owner,
    'hidden', hidden,
    'members_only', uid is null,
    'trust', case when hidden then null else market.trust_json(owner) end,
    'listings', case when hidden then '[]'::jsonb else coalesce((
      select jsonb_agg(market.listing_json(l, uid) order by l.created_at desc)
      from (select * from market.listings q
            where q.seller_id = owner and q.status = 'open' and market.visible(q, uid)
            order by q.created_at desc limit 10) l), '[]'::jsonb) end,
    -- Trade history and notes: signed-in residents only, never for someone blocked; title and month only.
    'recent', case when hidden or uid is null then '[]'::jsonb else coalesce((
      select jsonb_agg(jsonb_build_object('title', l.title, 'kind', l.kind, 'month', to_char(l.done_day, 'Mon YYYY'))
             order by l.done_at desc)
      from (select * from market.listings q
            where q.seller_id = owner and q.done_trade_id is not null and q.removed_at is null
              and q.done_at > now() - interval '90 days'
            order by q.done_at desc limit 20) l), '[]'::jsonb) end,
    'notes', case when hidden or uid is null then '[]'::jsonb else market.notes_about(owner, uid) end
  );
end
$$;

create or replace function public.market_report_note(note_id uuid, reason text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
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
  insert into market.note_reports (review_id, reporter_id, reason, qualified, calgary_day)
  values (r.id, uid, market_report_note.reason, talk.qualified_reporter(uid), today)
  on conflict do nothing;
  if (select count(*) from market.note_reports x where x.review_id = r.id and x.qualified) >= 3 then
    update market.reviews set note_hidden_at = now() where id = r.id and note_hidden_at is null;
  end if;
  return jsonb_build_object('reported', true);
end
$$;

create or replace function market.note_queue()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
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
      'reasons', (select coalesce(jsonb_agg(distinct x.reason), '[]'::jsonb) from market.note_reports x where x.review_id = r.id)
    ) as q
    from market.reviews r
    where r.note_public
      and (r.note_hidden_at is not null or exists (select 1 from market.note_reports x where x.review_id = r.id and x.qualified))
    limit 200
  ) x
$$;

create or replace function market.restore_note(p_note uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  update market.reviews set note_hidden_at = null where id = p_note and note_public;
  if not found then raise exception 'note not found' using errcode = 'P0002'; end if;
  update market.note_reports set qualified = false where review_id = p_note;
end
$$;

-- Removing a note keeps the review (and its 👍 in trust) but never shows the note again.
create or replace function market.remove_note(p_note uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  update market.reviews set note_public = false, note_hidden_at = null where id = p_note and note_public;
  if not found then raise exception 'note not found' using errcode = 'P0002'; end if;
end
$$;

create or replace function market.note_author(p_note uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$ select author_id from market.reviews where id = p_note $$;

create or replace function ops.author_of(p_kind text, p_item uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select case p_kind when 'post' then talk.author_of(p_item) when 'listing' then market.seller_of(p_item)
                     when 'comment' then talk.comment_author(p_item) when 'entry' then social.entry_author(p_item)
                     when 'note' then market.note_author(p_item) end
$$;

create or replace function market.trade_json(t market.trades, p_viewer uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with f as (
    select l,
           market.giver(t) as giver,
           case when t.owner_id = p_viewer then t.other_id else t.owner_id end as them,
           (select r from market.reviews r where r.trade_id = t.id and r.author_id = p_viewer) as mine,
           (select r from market.reviews r where r.trade_id = t.id and r.author_id is distinct from p_viewer) as theirs
    from market.listings l where l.id = t.listing_id
  ),
  g as (
    select f.*,
      f.giver = p_viewer as i_give,
      coalesce((f.l).reserved_trade_id = t.id, false) as reserved_me,
      ((f.l).reserved_trade_id is not null and (f.l).reserved_trade_id <> t.id) as reserved_other,
      coalesce((f.l).done_trade_id = t.id, false) as done_me,
      ((f.l).done_at is not null and (f.l).done_trade_id is distinct from t.id) as done_other,
      (t.appt_ok_at is not null and t.meet_at is not null) as appt_ok,
      (t.meet_at is not null and t.meet_at <= now()) as meet_passed,
      ((f.mine).author_id is not null) as i_reviewed,
      ((f.theirs).author_id is not null) as they_reviewed
    from f
  ),
  h as (
    select g.*,
      ((g.l).kind = 'looking' or (g.l).handover in ('home', 'either')) as home_ok,
      -- The address shows to both while reserved for this chat (48 hours from sending), and for 24 hours after Done.
      (t.pickup_note is not null
        and t.pickup_note_at > coalesce(case when g.done_me then (g.l).done_at end, now()) - interval '48 hours'
        and (g.reserved_me and t.status = 'proposed' or g.done_me and (g.l).done_at > now() - interval '24 hours')) as note_visible,
      (g.done_me and (g.i_reviewed and g.they_reviewed or (g.l).done_at < now() - interval '7 days')) as revealed,
      (t.status = 'proposed' and (g.l).status = 'open' and (g.l).done_at is null and (g.l).removed_at is null) as open_chat
    from g
  ),
  k as (
    select h.*,
      null::boolean as unused
    from h
  )
  select jsonb_build_object(
    'id', t.id,
    'listing_id', t.listing_id,
    'listing_title', (k.l).title,
    'listing_kind', (k.l).kind,
    'listing_price_cents', (k.l).price_cents,
    'listing_handover', (k.l).handover,
    'listing_pay_cash', (k.l).kind = 'sell' and (k.l).pay_cash,
    'listing_pay_etransfer', (k.l).kind = 'sell' and (k.l).pay_etransfer,
    'listing_under_review', (k.l).hidden_at is not null,
    'listing_state', case
      when (k.l).removed_at is not null then 'removed'
      when k.done_me then 'done_me'
      when k.done_other then 'done_other'
      when (k.l).status = 'closed' then 'closed'
      when k.reserved_me then 'reserved_me'
      when k.reserved_other then 'reserved_other'
      else 'open' end,
    -- Only the giver learns who the listing is reserved for; others just see "Reserved".
    'reserved_with_name', case when k.reserved_other and k.i_give then
      (select accounts.display_name_of(market.receiver(x)) from market.trades x where x.id = (k.l).reserved_trade_id) end,
    'done_outside', (k.l).done_outside,
    'role', case when t.owner_id = p_viewer then 'owner' else 'other' end,
    'i_give', k.i_give,
    'with_name', accounts.display_name_of(k.them),
    'with_left', k.them is null,
    'with_trust', market.trust_json(k.them),
    'with_reply_bucket', market.reply_bucket(k.them),
    'status', case t.status when 'proposed' then 'live' when 'completed' then 'done' else 'ended' end,
    'end_reason', t.end_reason,
    'ended_by_me', t.ended_by is not distinct from p_viewer and t.ended_by is not null,
    'ended_by_them', t.ended_by is not distinct from k.them and t.ended_by is not null,
    'ended_local', case when t.ended_at is not null then to_char(t.ended_at at time zone 'America/Edmonton', 'Dy Mon FMDD, FMHH12:MI AM') end
  ) || jsonb_build_object(
    -- (split in two: jsonb_build_object takes at most 100 arguments)
    'appointment', case when t.appt_proposed_at is null or t.meet_at is null then null else jsonb_build_object(
      'by_me', t.appt_by is not distinct from p_viewer,
      'ok', k.appt_ok,
      'pickup_kind', t.pickup_kind,
      'place', t.place,
      'meet_local', to_char(t.meet_at at time zone 'America/Edmonton', 'Dy Mon FMDD, FMHH12:MI AM'),
      'meet_day', common.calgary_day(t.meet_at),
      'passed', k.meet_passed,
      'expired', not k.appt_ok and k.meet_passed) end,
    'appt_cancelled_by_them', t.appt_cancelled_at is not null and t.appt_cancelled_by is not distinct from k.them and t.appt_proposed_at is null,
    'released_by_them', t.released_at is not null and t.released_by is not distinct from k.them and not k.reserved_me,
    'home_allowed', k.home_ok,
    'meet_allowed', (k.l).kind = 'looking' or (k.l).handover in ('meet', 'either'),
    'pickup_note', case when k.note_visible then t.pickup_note end,
    'address_sent', k.i_give and k.note_visible,
    'address_until_local', case when k.note_visible and t.status = 'proposed' then
      to_char((t.pickup_note_at + interval '48 hours') at time zone 'America/Edmonton', 'Dy Mon FMDD, FMHH12:MI AM') end,
    'can_share_address', k.open_chat and k.i_give and k.reserved_me and k.home_ok and k.them is not null,
    'picked_up', t.picked_up_at is not null,
    'prompt', case
      when not k.open_chat or not k.reserved_me then null
      when k.i_give and t.picked_up_at is not null then 'picked_up'
      -- "Did you sell it to <name>?" a day after reserving; "Not yet" asks again two days later.
      when k.i_give and (k.l).reserved_at < now() - interval '1 day'
           and ((k.l).reserve_checked_at is null or (k.l).reserve_checked_at < now() - interval '2 days') then 'sold_check'
      -- v2.27: the receiver's quiet "Did you get the item?" in the strip, a day after reserving, until they confirm.
      when not k.i_give and t.picked_up_at is null and (k.l).reserved_at < now() - interval '1 day' then 'received_check'
    end,
    'can_propose', k.open_chat and k.reserved_me and (k.l).hidden_at is null and k.them is not null,
    'can_reserve', k.open_chat and k.i_give and (k.l).reserved_trade_id is null and (k.l).hidden_at is null and k.them is not null,
    'can_release', k.open_chat and k.reserved_me,
    'can_complete', k.open_chat and k.i_give and k.them is not null,
    'my_review', case when not k.i_reviewed then null when (k.mine).good then 'good' else 'problem' end,
    'my_note', case when k.i_reviewed then nullif((k.mine).note, '') end,
    'they_reviewed', k.they_reviewed,
    'reviews_revealed', k.revealed,
    'their_review', case when k.revealed and k.they_reviewed then case when (k.theirs).good then 'good' else 'problem' end end,
    -- A 😕 note goes to the operator only, never to the person it is about.
    'their_note', case when k.revealed and k.they_reviewed and (k.theirs).good then nullif((k.theirs).note, '') end,
    'can_review', k.done_me and t.not_me_at is null and not k.i_reviewed and k.them is not null
      and (k.l).done_at > now() - interval '30 days',
    -- v2.28: a done trade stays in Chats until I review it or 7 days after Done.
    'recent_done', k.done_me and (k.l).done_at > now() - interval '7 days',
    'review_until_local', case when k.done_me then to_char(((k.l).done_at + interval '30 days') at time zone 'America/Edmonton', 'Dy Mon FMDD') end,
    'i_reported_no_show', exists (select 1 from market.no_shows n where n.trade_id = t.id and n.reporter_id = p_viewer),
    'can_report_no_show', k.them is not null and (k.reserved_me or t.released_at > now() - interval '30 days')
      and not exists (select 1 from market.no_shows n where n.trade_id = t.id and n.reporter_id = p_viewer),
    'watching', exists (select 1 from market.watchers w where w.listing_id = t.listing_id and w.user_id = p_viewer),
    -- A changed appointment starts from its own time while it is ahead; otherwise the server's suggestion.
    'suggest_day', to_char(case when t.meet_at > now() then t.meet_at at time zone 'America/Edmonton' else market.suggest_meet() end, 'YYYY-MM-DD'),
    'suggest_time', to_char(case when t.meet_at > now() then t.meet_at at time zone 'America/Edmonton' else market.suggest_meet() end, 'HH24:MI'),
    'message_count', (select count(*) from market.messages m where m.trade_id = t.id),
    'last_message', (select m.body from market.messages m where m.trade_id = t.id order by m.created_at desc, m.id desc limit 1),
    'unread', market.trade_unread(t, p_viewer)
  )
  from k
$$;

create or replace function public.market_review(trade_id uuid, good boolean, note text default '')
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := market.require_party();
  t market.trades := market.party(trade_id, uid);
  them uuid := case when t.owner_id = uid then t.other_id else t.owner_id end;
  n text := btrim(coalesce(note, ''));
  l market.listings;
  inserted integer;
begin
  if good is null then raise exception 'say 👍 or 😕' using errcode = '22023'; end if;
  if char_length(n) > 200 then raise exception 'a note is at most 200 characters' using errcode = '22023'; end if;
  select * into l from market.listings q where q.id = t.listing_id;
  if l.done_trade_id is distinct from t.id or t.not_me_at is not null then
    raise exception 'you can review once the trade is done' using errcode = '22023';
  end if;
  if them is null then raise exception 'this neighbour left' using errcode = '22023'; end if;
  if l.done_at < now() - interval '30 days' then raise exception 'the time to review this trade has passed' using errcode = '22023'; end if;
  insert into market.reviews (trade_id, author_id, subject_id, good, note, calgary_day, note_public)
  values (t.id, uid, them, good, n, common.calgary_day(now()), good and n <> '' and not market.looks_private(n))
  on conflict do nothing;
  get diagnostics inserted = row_count;
  if inserted = 0 then raise exception 'you already reviewed this trade' using errcode = '22023'; end if;
  t := market.touch(t.id, uid);
  return market.trade_json(t, uid);
end
$$;

create or replace function public.ops_queue()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform ops.require_operator();
  return jsonb_build_object('posts', talk.moderation_queue(), 'listings', market.moderation_queue(),
                            'comments', talk.comment_queue(), 'entries', social.entry_queue(),
                            'notes', market.note_queue());
end
$$;

create or replace function public.ops_moderate(kind text, item_id uuid, action text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := ops.require_operator();
begin
  if kind not in ('post', 'listing', 'comment', 'entry', 'note') or action not in ('restore', 'remove') then
    raise exception 'unknown moderation action' using errcode = '22023';
  end if;
  case kind
    when 'post' then if action = 'restore' then perform talk.restore_post(item_id); else perform talk.remove_post(item_id); end if;
    when 'listing' then if action = 'restore' then perform market.restore_listing(item_id); else perform market.remove_listing(item_id); end if;
    when 'comment' then if action = 'restore' then perform talk.restore_comment(item_id); else perform talk.remove_comment(item_id); end if;
    when 'note' then if action = 'restore' then perform market.restore_note(item_id); else perform market.remove_note(item_id); end if;
    else if action = 'restore' then perform social.restore_entry(item_id); else perform social.remove_entry(item_id); end if;
  end case;
  perform ops.note(uid, kind || '.' || action, item_id::text, null);
  return public.ops_queue();
end
$$;

revoke all on function market.looks_private(text) from public;
revoke all on function market.note_shown(market.reviews) from public;
revoke all on function market.note_json(market.reviews, uuid) from public;
revoke all on function market.notes_about(uuid, uuid) from public;
revoke all on function market.note_queue() from public;
revoke all on function market.restore_note(uuid) from public;
revoke all on function market.remove_note(uuid) from public;
revoke all on function market.note_author(uuid) from public;
revoke all on function public.market_my_record() from public;
revoke all on function public.market_house_record(uuid) from public;
revoke all on function public.market_report_note(uuid, text) from public;
grant execute on function public.market_my_record() to authenticated;
grant execute on function public.market_house_record(uuid) to anon, authenticated;
grant execute on function public.market_report_note(uuid, text) to authenticated;
